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
import Script from 'next/script';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

type OneSignalInstance = {
  init(options: {
    appId: string;
    safari_web_id?: string;
    serviceWorkerPath: string;
    serviceWorkerParam: { scope: string };
  }): Promise<void>;
  login(externalId: string): Promise<void>;
  logout(): Promise<void>;
  Notifications: {
    requestPermission(): Promise<void>;
  };
  User: {
    PushSubscription: {
      optedIn: boolean;
      optIn(): Promise<void>;
      optOut(): Promise<void>;
    };
  };
};

type OneSignalDeferredCallback = (instance: OneSignalInstance) => void | Promise<void>;

declare global {
  interface Window {
    OneSignalDeferred?: OneSignalDeferredCallback[];
  }
}

type PushPermission = NotificationPermission | 'unknown' | 'unsupported';

type OneSignalContextValue = {
  user: User | null;
  sdkReady: boolean;
  sdkError: string;
  associationError: string;
  permission: PushPermission;
  subscribed: boolean;
  enablePush(): Promise<void>;
  disablePush(): Promise<void>;
  refreshPushStatus(): void;
};

const OneSignalContext = createContext<OneSignalContextValue | null>(null);
const appId = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID?.trim();
const safariWebId = process.env.NEXT_PUBLIC_ONESIGNAL_SAFARI_WEB_ID?.trim();
let oneSignalInitPromise: Promise<OneSignalInstance> | null = null;

function initializeOneSignal(): Promise<OneSignalInstance> {
  if (oneSignalInitPromise) return oneSignalInitPromise;
  if (!appId) return Promise.reject(new Error('NEXT_PUBLIC_ONESIGNAL_APP_ID is missing.'));

  oneSignalInitPromise = new Promise<OneSignalInstance>((resolve, reject) => {
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (instance) => {
      try {
        await instance.init({
          appId,
          ...(safariWebId ? { safari_web_id: safariWebId } : {}),
          serviceWorkerPath: 'push/onesignal/OneSignalSDKWorker.js',
          serviceWorkerParam: { scope: '/push/onesignal/' },
        });
        resolve(instance);
      } catch (error) {
        oneSignalInitPromise = null;
        reject(error);
      }
    });
  });

  return oneSignalInitPromise;
}

export function useOneSignal() {
  const context = useContext(OneSignalContext);
  if (!context) throw new Error('useOneSignal must be used within OneSignalProvider.');
  return context;
}

export function OneSignalProvider({ children }: { children: ReactNode }) {
  const client = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [sdk, setSdk] = useState<OneSignalInstance | null>(null);
  const [sdkError, setSdkError] = useState(
    appId ? '' : 'Push notifications are not configured. Add NEXT_PUBLIC_ONESIGNAL_APP_ID.',
  );
  const [associationError, setAssociationError] = useState('');
  const [permission, setPermission] = useState<PushPermission>('unknown');
  const [subscribed, setSubscribed] = useState(false);
  const associatedUserId = useRef<string | null>(null);
  const desiredUserId = useRef<string | null>(null);
  const associationQueue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    const { data: authListener } = client.auth.onAuthStateChange((_event, session) => {
      if (active) setUser(session?.user || null);
    });

    client.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      if (active) setUser(data.session?.user || null);
    }).catch((error: unknown) => {
      console.error('Could not restore the notification account session:', error);
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [client]);

  const handleScriptReady = useCallback(() => {
    if (!appId) {
      setSdkError('Push notifications are not configured. Add NEXT_PUBLIC_ONESIGNAL_APP_ID.');
      return;
    }

    setPermission(
      typeof window === 'undefined' || !('Notification' in window)
        ? 'unsupported'
        : Notification.permission,
    );

    initializeOneSignal()
      .then((instance) => {
        setSdk(() => instance);
        setSdkError('');
        setPermission(
          typeof window === 'undefined' || !('Notification' in window)
            ? 'unsupported'
            : Notification.permission,
        );
        setSubscribed(Boolean(instance.User.PushSubscription.optedIn));
      })
      .catch((error: unknown) => {
        console.error('OneSignal initialization failed:', error);
        setPermission(
          typeof window === 'undefined' || !('Notification' in window)
            ? 'unsupported'
            : Notification.permission,
        );
        setSubscribed(false);
        setSdkError('Push notifications could not be initialized. Please try again later.');
      });
  }, []);

  const refreshPushStatus = useCallback(() => {
    setPermission(
      typeof window === 'undefined' || !('Notification' in window)
        ? 'unsupported'
        : Notification.permission,
    );
    setSubscribed(Boolean(sdk?.User.PushSubscription.optedIn));
  }, [sdk]);

  useEffect(() => {
    if (!sdk) return;
    window.addEventListener('focus', refreshPushStatus);
    return () => window.removeEventListener('focus', refreshPushStatus);
  }, [refreshPushStatus, sdk]);

  useEffect(() => {
    if (!sdk) return;
    desiredUserId.current = user?.id || null;

    associationQueue.current = associationQueue.current
      .catch(() => undefined)
      .then(async () => {
        const nextUserId = desiredUserId.current;
        if (nextUserId === associatedUserId.current) return;

        if (associatedUserId.current) await sdk.logout();
        if (nextUserId) await sdk.login(nextUserId);

        associatedUserId.current = nextUserId;
        setAssociationError('');
      })
      .catch((error: unknown) => {
        console.error('OneSignal account association failed:', error);
        setAssociationError('Push notifications could not be linked to this account.');
      });
  }, [sdk, user?.id]);

  const enablePush = useCallback(async () => {
    if (!sdk) throw new Error(sdkError || 'Push notifications are still loading.');
    if (!user) throw new Error('Sign in before enabling push notifications.');
    if (permission === 'unsupported') throw new Error('This browser does not support web push notifications.');

    await associationQueue.current;
    await sdk.Notifications.requestPermission();
    refreshPushStatus();

    if (Notification.permission !== 'granted') {
      throw new Error('Notification permission was not granted. You can change this in your browser settings.');
    }

    await sdk.User.PushSubscription.optIn();
    refreshPushStatus();
  }, [permission, refreshPushStatus, sdk, sdkError, user]);

  const disablePush = useCallback(async () => {
    if (!sdk) throw new Error(sdkError || 'Push notifications are still loading.');
    await sdk.User.PushSubscription.optOut();
    refreshPushStatus();
  }, [refreshPushStatus, sdk, sdkError]);

  const value: OneSignalContextValue = {
    user,
    sdkReady: Boolean(sdk),
    sdkError,
    associationError,
    permission,
    subscribed,
    enablePush,
    disablePush,
    refreshPushStatus,
  };

  return (
    <OneSignalContext.Provider value={value}>
      {appId && (
        <Script
          src="https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js"
          strategy="afterInteractive"
          onReady={handleScriptReady}
          onError={() => setSdkError('OneSignal could not be loaded. Check your connection and try again.')}
        />
      )}
      {children}
    </OneSignalContext.Provider>
  );
}
