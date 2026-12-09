'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useInAppNotifications } from '@/components/in-app-notifications';
import type { AppNotification } from '@/components/in-app-notifications';

function notificationIcon(eventType: string) {
  const type = eventType.toLowerCase();
  if (type.includes('purchase') || type.includes('sale')) return '✓';
  if (type.includes('subscription')) return '◈';
  if (type.includes('review')) return '★';
  if (type.includes('payout')) return '₦';
  if (type.includes('application') || type.includes('book')) return '✦';
  return '•';
}

function displayTime(value: string) {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) return '';
  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(timestamp);
}

export function NotificationsBell() {
  const router = useRouter();
  const {
    userId,
    notifications,
    unreadCount,
    loading,
    error,
    toast,
    markRead,
    markAllRead,
    dismissToast,
  } = useInAppNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const [actionError, setActionError] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const controlRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const closeNotifications = () => setIsOpen(false);
    const onOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !controlRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeNotifications();
    };

    document.addEventListener('pointerdown', onOutsidePointer);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('chapter-co-close-notifications', closeNotifications);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointer);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('chapter-co-close-notifications', closeNotifications);
    };
  }, []);

  if (!userId) return null;

  function toggleNotifications() {
    const nextOpen = !isOpen;
    if (nextOpen) window.dispatchEvent(new Event('chapter-co-close-header-dropdowns'));
    setIsOpen(nextOpen);
  }

  async function navigateToNotification(notification: AppNotification) {
    setActionError('');
    try {
      if (!notification.read_at) await markRead(notification.id);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not update this notification.');
      return;
    }

    const isReviewNotification = notification.event_type.toLowerCase().includes('review');
    const actionUrl = isReviewNotification ? '/account?tab=reviews' : notification.action_url;
    if (actionUrl) {
      let destination: URL;
      try {
        destination = new URL(actionUrl, window.location.origin);
      } catch {
        setActionError('This notification has an invalid destination.');
        return;
      }

      if (destination.protocol !== 'http:' && destination.protocol !== 'https:') {
        setActionError('This notification has an invalid destination.');
        return;
      }

      if (destination.origin === window.location.origin) {
        router.push(`${destination.pathname}${destination.search}${destination.hash}`);
      } else {
        window.location.assign(destination.href);
      }
    }

    setIsOpen(false);
    dismissToast();
  }

  async function markEverythingRead() {
    setActionError('');
    setMarkingAll(true);
    try {
      await markAllRead();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not update notifications.');
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="notification-control" ref={controlRef}>
      <button
        type="button"
        className="notification-bell"
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={isOpen}
        aria-controls="notification-panel"
        onClick={toggleNotifications}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>
        {unreadCount > 0 && (
          <span className="notification-count" aria-hidden="true">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <section className="notification-panel" id="notification-panel" aria-label="Notification history">
          <header className="notification-panel-heading">
            <div>
              <span className="eyebrow">YOUR UPDATES</span>
              <h2>Notifications</h2>
            </div>
            <button
              type="button"
              className="notification-mark-all"
              disabled={!unreadCount || markingAll}
              onClick={markEverythingRead}
            >
              {markingAll ? 'Saving…' : 'Mark all read'}
            </button>
          </header>
          {actionError && <p className="form-error notification-error" role="alert">{actionError}</p>}
          {error && <p className="form-error notification-error" role="alert">{error}</p>}
          {loading && notifications.length === 0 ? (
            <p className="notification-empty">Loading your notifications…</p>
          ) : notifications.length === 0 ? (
            <p className="notification-empty">You’re all caught up. New account updates will appear here.</p>
          ) : (
            <ul className="notification-list">
              {notifications.map((notification) => (
                <li key={notification.id}>
                  <button
                    type="button"
                    className={`notification-item${notification.read_at ? '' : ' is-unread'}`}
                    onClick={() => void navigateToNotification(notification)}
                  >
                    <span className="notification-icon" aria-hidden="true">
                      {notificationIcon(notification.event_type)}
                    </span>
                    <span className="notification-copy">
                      <strong>{notification.title}</strong>
                      <span>{notification.body}</span>
                      <time dateTime={notification.created_at}>{displayTime(notification.created_at)}</time>
                    </span>
                    {!notification.read_at && <span className="notification-unread-dot" aria-label="Unread" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {toast?.userId === userId && (
        <div className="notification-toast" role="status">
          <button
            type="button"
            className="notification-toast-content"
            onClick={() => void navigateToNotification(toast.notification)}
          >
            <span className="notification-icon" aria-hidden="true">
              {notificationIcon(toast.notification.event_type)}
            </span>
            <span>
              <strong>{toast.notification.title}</strong>
              <small>{toast.notification.body}</small>
            </span>
          </button>
          <button
            type="button"
            className="notification-toast-dismiss"
            aria-label="Dismiss notification"
            onClick={dismissToast}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
