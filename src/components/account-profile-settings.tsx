'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

type Profile = {
  display_name: string | null;
  avatar_path: string | null;
};

function avatarUrl(client: ReturnType<typeof createClient>, path: string | null) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return client.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}

export function AccountProfileSettings() {
  const client = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile>({ display_name: '', avatar_path: null });
  const [displayName, setDisplayName] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);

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
      setLoading(false);
      if (nextUser) {
        void loadProfile(nextUser.id).catch((cause: unknown) => {
          if (!active) return;
          setError(true);
          setMessage(cause instanceof Error ? cause.message : 'Could not load your profile.');
        });
      } else {
        setProfile({ display_name: '', avatar_path: null });
        setDisplayName('');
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

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const name = displayName.trim();
    if (!name || name.length > 80) {
      setError(true);
      setMessage('Enter a display name between 1 and 80 characters.');
      return;
    }

    setSaving(true);
    setError(false);
    setMessage('');
    try {
      let avatarPath = profile.avatar_path;
      if (avatarFile) {
        const extension = avatarFile.type === 'image/png' ? 'png' : avatarFile.type === 'image/webp' ? 'webp' : 'jpg';
        avatarPath = `${user.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await client.storage
          .from('avatars')
          .upload(avatarPath, avatarFile, {
            cacheControl: '3600',
            contentType: avatarFile.type,
            upsert: false,
          });
        if (uploadError) {
          throw new Error(`Could not upload your profile image. Check that the public avatars bucket and its user-folder upload policy are configured. ${uploadError.message}`);
        }
      }

      const { error: updateError } = await client
        .from('profiles')
        .update({ display_name: name, avatar_path: avatarPath })
        .eq('id', user.id);
      if (updateError) throw updateError;

      setProfile({ display_name: name, avatar_path: avatarPath });
      setAvatarFile(null);
      setMessage('Your profile has been updated.');
      window.dispatchEvent(new Event('chapter-co-profile-updated'));
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not save your profile.');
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

  const image = avatarUrl(client, profile.avatar_path);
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
        <label>
          Display name
          <input
            value={displayName}
            maxLength={80}
            autoComplete="nickname"
            onChange={(event) => setDisplayName(event.target.value)}
            required
          />
        </label>
        <label className="wide">
          Profile image (optional, JPG/PNG/WebP, max 5 MB)
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseAvatar} />
        </label>
        <button className="button dark wide" type="submit" disabled={saving}>
          {saving ? 'Saving profile…' : 'Save profile'}
        </button>
      </form>
      {message && <p className={error ? 'form-error' : 'notice'} role={error ? 'alert' : 'status'}>{message}</p>}
      <p className="small-note">Signed in as {user.email}. Password recovery is available from the sign-in form.</p>
    </section>
  );
}
