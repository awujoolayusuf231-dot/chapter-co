'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useOneSignal } from '@/components/onesignal-provider';

export type AppNotification = {
  id: string;
  user_id: string;
  event_type: string;
  title: string;
  body: string;
  action_url: string | null;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

type NotificationSnapshot = {
  userId: string | null;
  items: AppNotification[];
  unreadCount: number;
  loading: boolean;
  error: string;
};

type NotificationToast = {
  userId: string;
  notification: AppNotification;
};

type InAppNotificationsValue = {
  userId: string | null;
  notifications: AppNotification[];
  unreadCount: number;
  loading: boolean;
  error: string;
  toast: NotificationToast | null;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
  dismissToast(): void;
};

const InAppNotificationsContext = createContext<InAppNotificationsValue | null>(null);
const notificationFields = 'id,user_id,event_type,title,body,action_url,data,read_at,created_at';

function mergeNotifications(...groups: AppNotification[][]) {
  const unique = new Map<string, AppNotification>();
  for (const notification of groups.flat()) unique.set(notification.id, notification);
  return [...unique.values()].sort(
    (first, second) => Date.parse(second.created_at) - Date.parse(first.created_at),
  );
}

export function useInAppNotifications() {
  const context = useContext(InAppNotificationsContext);
  if (!context) {
    throw new Error('useInAppNotifications must be used within InAppNotificationsProvider.');
  }
  return context;
}

export function InAppNotificationsProvider({ children }: { children: ReactNode }) {
  const client = useMemo(() => createClient(), []);
  const { user } = useOneSignal();
  const [snapshot, setSnapshot] = useState<NotificationSnapshot>({
    userId: null,
    items: [],
    unreadCount: 0,
    loading: false,
    error: '',
  });
  const [toast, setToast] = useState<NotificationToast | null>(null);
  const seenIds = useRef(new Set<string>());
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;

    let active = true;
    seenIds.current.clear();

    const loadNotifications = async () => {
      const [listResult, unreadResult] = await Promise.all([
        client
          .from('notifications')
          .select(notificationFields)
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(50),
        client
          .from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)
          .is('read_at', null),
      ]);

      if (!active) return;
      if (listResult.error || unreadResult.error) {
        console.error(
          'Could not load in-app notifications:',
          listResult.error?.message || unreadResult.error?.message,
        );
        setSnapshot((current) => ({
          userId,
          items: current.userId === userId ? current.items : [],
          unreadCount: current.userId === userId ? current.unreadCount : 0,
          loading: false,
          error: 'Notifications could not be loaded. Please try again.',
        }));
        return;
      }

      const loaded = (listResult.data || []) as AppNotification[];
      for (const notification of loaded) seenIds.current.add(notification.id);
      setSnapshot((current) => ({
        userId,
        items: mergeNotifications(current.userId === userId ? current.items : [], loaded),
        unreadCount: unreadResult.count ?? 0,
        loading: false,
        error: '',
      }));
    };

    const refreshUnreadCount = async () => {
      const { count, error } = await client
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .is('read_at', null);

      if (!active) return;
      if (error) {
        console.error('Could not refresh unread notification count:', error.message);
        return;
      }

      setSnapshot((current) => current.userId !== userId
        ? current
        : { ...current, unreadCount: count ?? 0 });
    };

    const channel = client
      .channel(`notifications:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const notification = payload.new as AppNotification;
          if (!active || notification.user_id !== userId) return;

          const isNew = !seenIds.current.has(notification.id);
          seenIds.current.add(notification.id);
          setSnapshot((current) => ({
            userId,
            items: mergeNotifications(
              current.userId === userId ? current.items : [],
              [notification],
            ).slice(0, 50),
            unreadCount: (current.userId === userId ? current.unreadCount : 0)
              + (isNew && !notification.read_at ? 1 : 0),
            loading: false,
            error: current.userId === userId ? current.error : '',
          }));

          if (!isNew) return;
          if (toastTimer.current) clearTimeout(toastTimer.current);
          setToast({ userId, notification });
          toastTimer.current = setTimeout(() => {
            setToast((current) =>
              current?.notification.id === notification.id ? null : current,
            );
          }, 6500);
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const notification = payload.new as AppNotification;
          if (!active || notification.user_id !== userId) return;

          setSnapshot((current) => current.userId !== userId
            ? current
            : {
                ...current,
                items: current.items.map((item) =>
                  item.id === notification.id ? notification : item,
                ),
              });

          if (countRefreshTimer.current) clearTimeout(countRefreshTimer.current);
          countRefreshTimer.current = setTimeout(() => {
            void refreshUnreadCount();
          }, 250);
        },
      )
      .subscribe((status, error) => {
        if (status === 'SUBSCRIBED') {
          void loadNotifications();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error('In-app notification realtime subscription failed:', error);
          if (active) {
            setSnapshot((current) => ({
              userId,
              items: current.userId === userId ? current.items : [],
              unreadCount: current.userId === userId ? current.unreadCount : 0,
              loading: false,
              error: 'Live notification updates are temporarily unavailable.',
            }));
          }
        }
      });

    return () => {
      active = false;
      if (countRefreshTimer.current) clearTimeout(countRefreshTimer.current);
      void client.removeChannel(channel);
    };
  }, [client, user?.id]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const markRead = useCallback(async (id: string) => {
    if (!user) throw new Error('Sign in to update notifications.');
    const readAt = new Date().toISOString();
    const { error } = await client
      .from('notifications')
      .update({ read_at: readAt })
      .eq('id', id)
      .eq('user_id', user.id)
      .is('read_at', null);

    if (error) {
      console.error('Could not mark notification as read:', error.message);
      throw new Error('This notification could not be marked as read. Please try again.');
    }

    setSnapshot((current) => current.userId !== user.id
      ? current
      : {
          ...current,
        unreadCount: Math.max(
          0,
          current.unreadCount - (current.items.some((notification) => notification.id === id && !notification.read_at) ? 1 : 0),
        ),
          items: current.items.map((notification) =>
            notification.id === id ? { ...notification, read_at: readAt } : notification,
          ),
        });
  }, [client, user]);

  const markAllRead = useCallback(async () => {
    if (!user) throw new Error('Sign in to update notifications.');
    const readAt = new Date().toISOString();
    const { error } = await client
      .from('notifications')
      .update({ read_at: readAt })
      .eq('user_id', user.id)
      .is('read_at', null);

    if (error) {
      console.error('Could not mark all notifications as read:', error.message);
      throw new Error('Notifications could not be marked as read. Please try again.');
    }

    setSnapshot((current) => current.userId !== user.id
      ? current
      : {
          ...current,
          unreadCount: 0,
          items: current.items.map((notification) => ({
            ...notification,
            read_at: notification.read_at || readAt,
          })),
        });
  }, [client, user]);

  const dismissToast = useCallback(() => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = null;
    setToast(null);
  }, []);

  const value = useMemo<InAppNotificationsValue>(() => {
    const notifications = snapshot.userId === user?.id ? snapshot.items : [];
    return {
      userId: user?.id || null,
      notifications,
      unreadCount: snapshot.userId === user?.id ? snapshot.unreadCount : 0,
      loading: Boolean(user && snapshot.userId !== user.id) || snapshot.loading,
      error: snapshot.userId === user?.id ? snapshot.error : '',
      toast: toast?.userId === user?.id ? toast : null,
      markRead,
      markAllRead,
      dismissToast,
    };
  }, [dismissToast, markAllRead, markRead, snapshot, toast, user]);

  return (
    <InAppNotificationsContext.Provider value={value}>
      {children}
    </InAppNotificationsContext.Provider>
  );
}
