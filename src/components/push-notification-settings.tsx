'use client';

import { useState } from 'react';
import { useOneSignal } from '@/components/onesignal-provider';

export function PushNotificationSettings() {
  const {
    user,
    sdkReady,
    sdkError,
    associationError,
    permission,
    subscribed,
    enablePush,
    disablePush,
    refreshPushStatus,
  } = useOneSignal();
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  async function updateSubscription(action: 'enable' | 'disable') {
    setBusy(true);
    setMessage('');
    setIsError(false);
    try {
      if (action === 'enable') {
        await enablePush();
        setMessage('Push notifications are enabled on this device.');
      } else {
        await disablePush();
        setMessage('Push notifications are disabled on this device.');
      }
      refreshPushStatus();
    } catch (error) {
      setIsError(true);
      setMessage(error instanceof Error ? error.message : 'Could not update notification settings.');
    } finally {
      setBusy(false);
    }
  }

  const permissionLabel = {
    granted: 'Allowed',
    denied: 'Blocked in browser settings',
    default: 'Not requested',
    unknown: 'Checking…',
    unsupported: 'Not supported by this browser',
  }[permission];

  return (
    <div className="portal narrow">
      <section className="portal-card push-settings" aria-labelledby="push-settings-heading">
        <span className="eyebrow">YOUR PREFERENCES</span>
        <h2 id="push-settings-heading">Push notifications</h2>
        <p>Get important account and marketplace updates on this device. You can change this preference any time.</p>
        <p className="push-status">
          Browser permission: <strong>{permissionLabel}</strong>
          <span aria-hidden="true"> · </span>
          Device subscription: <strong>{subscribed ? 'On' : 'Off'}</strong>
        </p>
        {sdkError && <p className="form-error" role="alert">{sdkError}</p>}
        {associationError && <p className="form-error" role="alert">{associationError}</p>}
        <div className="button-row">
          {subscribed ? (
            <button
              type="button"
              className="button outline"
              disabled={busy || !sdkReady}
              onClick={() => updateSubscription('disable')}
            >
              {busy ? 'Updating…' : 'Turn off notifications'}
            </button>
          ) : (
            <button
              type="button"
              className="button dark"
              disabled={busy || !sdkReady || permission === 'unsupported' || permission === 'denied'}
              onClick={() => updateSubscription('enable')}
            >
              {busy ? 'Enabling…' : 'Enable notifications'}
            </button>
          )}
        </div>
        {message && <p className={isError ? 'form-error' : 'notice'} role="status">{message}</p>}
        {permission === 'denied' && (
          <p className="small-note">Allow notifications for this site in your browser settings, then refresh this page.</p>
        )}
        {!sdkReady && !sdkError && <p className="small-note">Connecting to the notification service…</p>}
      </section>
    </div>
  );
}
