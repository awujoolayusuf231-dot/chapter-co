'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/config';

type Profile = {
  display_name: string | null;
  avatar_path: string | null;
};

function avatarUrl(client: ReturnType<typeof createClient>, path: string | null) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return client.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}

function getOwnAvatarObjectPath(path: string | null, userId: string) {
  if (!path) return null;
  const marker = '/storage/v1/object/public/avatars/';
  let objectPath = path;
  if (path.includes(marker)) {
    try {
      objectPath = path.slice(path.indexOf(marker) + marker.length)
        .split('/')
        .map(decodeURIComponent)
        .join('/');
    } catch {
      return null;
    }
  }
  if (!objectPath.startsWith(`${userId}/`) || objectPath.split('/').some((part) => part === '..')) {
    return null;
  }
  return objectPath;
}

function uploadAvatarWithProgress(
  path: string,
  file: File,
  accessToken: string,
  onProgress: (progress: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    request.open(
      'POST',
      `${SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/avatars/${encodedPath}`,
    );
    request.setRequestHeader('apikey', SUPABASE_PUBLISHABLE_KEY);
    request.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    request.setRequestHeader('Cache-Control', 'max-age=3600');
    request.setRequestHeader('Content-Type', file.type);
    request.setRequestHeader('x-upsert', 'false');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(100);
        resolve();
        return;
      }
      let reason = `Upload failed (HTTP ${request.status}).`;
      try {
        const response = JSON.parse(request.responseText);
        reason = response.message || response.error || reason;
      } catch {
        if (request.responseText) reason = request.responseText;
      }
      reject(new Error(reason));
    };
    request.onerror = () => reject(new Error('Network error while uploading your avatar.'));
    request.onabort = () => reject(new Error('Avatar upload was cancelled.'));
    request.send(file);
  });
}

export function AccountProfileSettings() {
  const client = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile>({ display_name: '', avatar_path: null });
  const [displayName, setDisplayName] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const selectedPreview = useMemo(
    () => avatarFile ? URL.createObjectURL(avatarFile) : '',
    [avatarFile],
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!selectedPreview) return;
    return () => URL.revokeObjectURL(selectedPreview);
  }, [selectedPreview]);

  useEffect(() => {
    let active = true;
    const loadProfile = async (id: string) => {
      const { data, error: profileError } = await client
        .from('profiles')
        .select('display_name,avatar_path')
        .eq('id', id)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!active) return;
      const next = {
        display_name: data?.display_name || '',
        avatar_path: data?.avatar_path || null,
      };
      setProfile(next);
      setDisplayName(next.display_name || '');
    };

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      const nextUser = session?.user || null;
      setUser(nextUser);
      if (nextUser) {
        setLoading(true);
        void loadProfile(nextUser.id).catch((cause: unknown) => {
          if (active) {
            setError(true);
            setMessage(cause instanceof Error ? cause.message : 'Could not load your profile.');
          }
        }).finally(() => {
          if (active) setLoading(false);
        });
      } else {
        setProfile({ display_name: '', avatar_path: null });
        setDisplayName('');
        setLoading(false);
      }
    });

    void client.auth.getSession().then(async ({ data, error: sessionError }) => {
      if (sessionError) throw sessionError;
      const nextUser = data.session?.user || null;
      if (!active) return;
      setUser(nextUser);
      if (nextUser) await loadProfile(nextUser.id);
    }).catch((cause: unknown) => {
      if (!active) return;
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not check your account.');
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [client]);

  function chooseAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    setMessage('');
    setError(false);
    if (!file) {
      setAvatarFile(null);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      event.target.value = '';
      setAvatarFile(null);
      setError(true);
      setMessage('Choose a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      event.target.value = '';
      setAvatarFile(null);
      setError(true);
      setMessage('Profile images must be 5 MB or smaller.');
      return;
    }
    setAvatarFile(file);
  }

  function clearSelectedAvatar() {
    setAvatarFile(null);
    if (fileInput.current) fileInput.current.value = '';
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const name = displayName.trim();
    if (name.length > 80) {
      setError(true);
      setMessage('Display names must be 80 characters or fewer.');
      return;
    }

    const savedDisplayName = name || profile.display_name;
    setSaving(true);
    setUploadProgress(avatarFile ? 0 : null);
    setError(false);
    setMessage('');
    try {
      let avatarPath = profile.avatar_path;
      let uploadedPath: string | null = null;
      if (avatarFile) {
        const extension = avatarFile.type === 'image/png' ? 'png' : avatarFile.type === 'image/webp' ? 'webp' : 'jpg';
        uploadedPath = `${user.id}/${crypto.randomUUID()}.${extension}`;
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;
        if (!sessionData.session?.access_token || sessionData.session.user.id !== user.id) {
          throw new Error('Your sign-in session expired. Sign in again before uploading.');
        }
        await uploadAvatarWithProgress(
          uploadedPath,
          avatarFile,
          sessionData.session.access_token,
          setUploadProgress,
        );
        avatarPath = uploadedPath;
      }

      const { error: updateError } = await client
        .from('profiles')
        .update({ display_name: savedDisplayName, avatar_path: avatarPath })
        .eq('id', user.id);
      if (updateError) {
        if (uploadedPath) {
          const { error: cleanupError } = await client.storage.from('avatars').remove([uploadedPath]);
          if (cleanupError) console.error('Could not clean up an unlinked avatar upload:', cleanupError);
        }
        throw updateError;
      }

      setProfile({ display_name: savedDisplayName, avatar_path: avatarPath });
      setDisplayName(savedDisplayName || '');
      clearSelectedAvatar();
      window.dispatchEvent(new Event('chapter-co-profile-updated'));
      let cleanupWarning = '';
      if (uploadedPath && profile.avatar_path) {
        const previousPath = getOwnAvatarObjectPath(profile.avatar_path, user.id);
        if (previousPath && previousPath !== uploadedPath) {
          const { error: cleanupError } = await client.storage.from('avatars').remove([previousPath]);
          if (cleanupError) {
            console.error('Could not remove the replaced avatar object:', cleanupError);
            cleanupWarning = ' The previous image could not be removed from Storage.';
            setError(true);
          }
        }
      }
      setMessage(`Your profile has been updated.${cleanupWarning}`);
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
      setUploadProgress(null);
    }
  }

  async function removeAvatar() {
    if (!user || !profile.avatar_path || saving) return;
    if (!window.confirm('Remove your profile image?')) return;
    setSaving(true);
    setError(false);
    setMessage('');
    try {
      const { error: updateError } = await client
        .from('profiles')
        .update({ avatar_path: null })
        .eq('id', user.id);
      if (updateError) throw updateError;

      const previousPath = getOwnAvatarObjectPath(profile.avatar_path, user.id);
      setProfile((current) => ({ ...current, avatar_path: null }));
      window.dispatchEvent(new Event('chapter-co-profile-updated'));

      if (previousPath) {
        const { error: removeError } = await client.storage.from('avatars').remove([previousPath]);
        if (removeError) {
          console.error('Avatar removed from profile but Storage cleanup failed:', removeError);
          setError(true);
          setMessage('Your profile image was removed, but the Storage file could not be deleted.');
          return;
        }
      }
      setMessage('Your profile image has been removed.');
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not remove your profile image.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <section className="portal-card" id="profile"><p>Loading your profile…</p></section>;
  }
  if (!user) {
    return (
      <section className="portal-card" id="profile">
        <h2>Your profile</h2>
        <p>Sign in to manage your profile and saved books.</p>
        <Link className="button outline" href="/account">Sign in ↗</Link>
      </section>
    );
  }

  const image = selectedPreview || avatarUrl(client, profile.avatar_path);
  return (
    <section className="portal-card account-profile" id="profile">
      <span className="eyebrow">YOUR ACCOUNT</span>
      <h2>Profile settings</h2>
      <div className="account-shortcuts">
        <Link href="/account/saved">Saved books</Link>
        <Link href="/account/recent">Recently viewed</Link>
      </div>
      <form className="form-grid" onSubmit={saveProfile}>
        <div className="profile-avatar-preview">
          {image ? (
            <img src={image} alt="" />
          ) : (
            <span aria-hidden="true">{(displayName || user.email || 'R').slice(0, 1).toUpperCase()}</span>
          )}
        </div>
        <div className="profile-avatar-actions">
          {avatarFile && (
            <button type="button" className="button outline" disabled={saving} onClick={clearSelectedAvatar}>
              Clear selected image
            </button>
          )}
          {!avatarFile && profile.avatar_path && (
            <button type="button" className="button outline" disabled={saving} onClick={() => void removeAvatar()}>
              Remove avatar
            </button>
          )}
        </div>
        <label>
          Display name (optional)
          <input
            value={displayName}
            maxLength={80}
            autoComplete="nickname"
            onChange={(event) => setDisplayName(event.target.value)}
          />
        </label>
        <label className="wide">
          Profile image (optional, JPG/PNG/WebP, max 5 MB)
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={saving}
            onChange={chooseAvatar}
          />
        </label>
        {uploadProgress !== null && (
          <div className="avatar-upload-progress wide" role="status" aria-live="polite">
            <div className="avatar-upload-progress-label">
              <span>Uploading avatar</span><strong>{uploadProgress}%</strong>
            </div>
            <progress max={100} value={uploadProgress} aria-label="Avatar upload progress" />
          </div>
        )}
        <button className="button dark wide" type="submit" disabled={saving}>
          {saving ? (avatarFile ? `Uploading avatar${uploadProgress === null ? '' : ` · ${uploadProgress}%`}…` : 'Saving profile…') : 'Save profile'}
        </button>
      </form>
      {message && <p className={error ? 'form-error' : 'notice'} role={error ? 'alert' : 'status'}>{message}</p>}
      <p className="small-note">Signed in as {user.email}. Password recovery is available from the sign-in form.</p>
    </section>
  );
}
