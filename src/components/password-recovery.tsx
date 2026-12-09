'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';

export function PasswordRecovery() {
  const client = useMemo(() => createClient(), []);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const mode = useSyncExternalStore(
    () => () => undefined,
    () => {
      const url = new URL(window.location.href);
      return url.searchParams.get('mode') === 'update' || url.searchParams.has('code') ? 'update' : 'request';
    },
    () => 'request',
  );
  const [showPassword, setShowPassword] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    const exchange = code ? client.auth.exchangeCodeForSession(code) : Promise.resolve({ error: null });
    void exchange.then(({ error: exchangeError }) => {
      if (exchangeError) throw exchangeError;
      if (code) {
        url.searchParams.delete('code');
        window.history.replaceState({}, '', url.toString());
      }
    }).catch((cause: unknown) => {
      if (!active) return;
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'The password reset link is invalid or expired.');
    }).finally(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, [client]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(false);
    setMessage('');
    try {
      if (mode === 'request') {
        const { error: resetError } = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/account/reset-password?mode=update`,
        });
        if (resetError) throw resetError;
        setMessage('If an account uses that address, a password reset link is on its way.');
      } else {
        if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
        if (password !== confirmPassword) throw new Error('The passwords do not match.');
        const { error: updateError } = await client.auth.updateUser({ password });
        if (updateError) throw updateError;
        setPassword('');
        setConfirmPassword('');
        setMessage('Your password has been updated. You can now sign in with it.');
      }
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not update your password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="portal narrow">
      <section className="portal-card">
        <span className="eyebrow">ACCOUNT ACCESS</span>
        <h1>{mode === 'request' ? 'Reset your password.' : 'Choose a new password.'}</h1>
        <p>{mode === 'request'
          ? 'Enter the email address on your Chapter & Co. account and we will send a secure reset link.'
          : 'Choose a new password for your Chapter & Co. account.'}</p>
        {!ready && <p role="status">Checking your reset link…</p>}
        {ready && (
          <form className="form-grid" onSubmit={submit}>
            {mode === 'request' ? (
              <label className="wide">
                Email address
                <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
              </label>
            ) : (
              <>
                <label className="wide">
                  New password
                  <span className="password-input-wrap">
                    <input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required />
                    <button type="button" className="password-visibility" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</button>
                  </span>
                </label>
                <label className="wide">
                  Confirm new password
                  <input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} required />
                </label>
              </>
            )}
            <button type="submit" className="button dark wide" disabled={busy || !ready}>
              {busy ? 'Please wait…' : mode === 'request' ? 'Send reset link' : 'Update password'}
            </button>
          </form>
        )}
        {message && <p className={error ? 'form-error' : 'notice'} role={error ? 'alert' : 'status'}>{message}</p>}
        <p className="small-note"><Link href="/account">Return to sign in ↗</Link></p>
      </section>
    </div>
  );
}
