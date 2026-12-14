'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { NotificationsBell } from '@/components/notifications-bell';
import { useShoppingCart } from '@/components/shopping-cart-provider';

type HeaderProfile = {
  display_name: string | null;
  avatar_path: string | null;
};

function getAvatarUrl(client: ReturnType<typeof createClient>, path: string | null) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return client.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}

export function SiteHeader() {
  const client = useMemo(() => createClient(), []);
  const { items } = useShoppingCart();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<HeaderProfile>({ display_name: null, avatar_path: null });
  const [accountError, setAccountError] = useState('');
  const currentUser = useRef<User | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const closeMenu = () => setMenuOpen(false);

  useEffect(() => {
    const closeNavigation = () => {
      setMenuOpen(false);
      setAccountOpen(false);
    };
    const onOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!navRef.current?.contains(event.target) && !menuToggleRef.current?.contains(event.target)) {
        setMenuOpen(false);
      }
      if (!accountRef.current?.contains(event.target)) setAccountOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeNavigation();
    };

    document.addEventListener('pointerdown', onOutsidePointer);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('chapter-co-close-header-dropdowns', closeNavigation);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointer);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('chapter-co-close-header-dropdowns', closeNavigation);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadProfile = async (id: string) => {
      const { data, error } = await client
        .from('profiles')
        .select('display_name,avatar_path')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      if (active) setProfile({
        display_name: data?.display_name || null,
        avatar_path: data?.avatar_path || null,
      });
    };
    const applySession = (nextUser: User | null) => {
      currentUser.current = nextUser;
      setUser(nextUser);
      setAccountOpen(false);
      setAccountError('');
      if (nextUser) {
        void loadProfile(nextUser.id).catch((cause: unknown) => {
          if (active) {
            console.error('Could not load the account menu profile:', cause);
            setAccountError('Profile details could not be loaded.');
          }
        });
      } else {
        setProfile({ display_name: null, avatar_path: null });
      }
    };
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      applySession(session?.user || null);
    });
    void client.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      if (active) applySession(data.session?.user || null);
    }).catch((cause: unknown) => {
      if (active) {
        console.error('Could not restore the account menu session:', cause);
        setAccountError('Account status could not be checked.');
      }
    });
    const refreshProfile = () => {
      const activeUser = currentUser.current;
      if (activeUser) void loadProfile(activeUser.id).catch((cause: unknown) => {
        console.error('Could not refresh the account menu profile:', cause);
        setAccountError('Profile details could not be refreshed.');
      });
    };
    window.addEventListener('chapter-co-profile-updated', refreshProfile);
    return () => {
      active = false;
      listener.subscription.unsubscribe();
      window.removeEventListener('chapter-co-profile-updated', refreshProfile);
    };
  }, [client]);

  async function signOut() {
    const { error } = await client.auth.signOut();
    if (error) setAccountError(error.message);
  }

  const avatar = getAvatarUrl(client, profile.avatar_path);
  const label = profile.display_name || user?.email || 'Account';

  return (
    <>
      <div className="announcement">
        <div className="announcement-track">
          <span>
            A good book can change the direction of your day. <Link href="/marketplace">Find your next read ↗</Link>
            <b aria-hidden="true"> ✳ </b>
          </span>
          <span aria-hidden="true">
            A good book can change the direction of your day. <Link href="/marketplace" tabIndex={-1}>Find your next read ↗</Link>
            <b> ✳ </b>
          </span>
        </div>
      </div>
      <header className="header">
        <Link className="brand" href="/" onClick={closeMenu}>
          <span className="brand-mark">c.</span>
          <span>chapter<span className="brand-light"> &amp; co.</span></span>
        </Link>
        <nav
          ref={navRef}
          id="main-navigation"
          className={`site-nav${menuOpen ? ' is-open' : ''}`}
          aria-label="Main navigation"
        >
          {user && (
            <div className="mobile-account-profile">
              <span className="mobile-account-avatar">
                {avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">{label.slice(0, 1).toUpperCase()}</span>}
              </span>
              <span className="mobile-account-identity">
                <strong>{label}</strong>
                {user.email && <small>{user.email}</small>}
              </span>
              <Link href="/account#profile" onClick={closeMenu}>Profile</Link>
            </div>
          )}
          <Link href="/marketplace" onClick={closeMenu}>Discover</Link>
          <Link href="/#categories" onClick={closeMenu}>Categories</Link>
          <Link href="/sell" onClick={closeMenu}>Sell your books</Link>
          <a href="https://support.chapternco.online" onClick={closeMenu}>Contact Support</a>
          <Link className="mobile-account-link" href="/cart" onClick={closeMenu}>
            Cart{items.length ? ` (${items.length})` : ''}
          </Link>
          <Link className="mobile-account-link" href="/account" onClick={closeMenu}>Your library / Sign in</Link>
          {user && (
            <>
              <Link className="mobile-account-link" href="/account/saved" onClick={closeMenu}>Saved books</Link>
              <Link className="mobile-account-link" href="/account/recent" onClick={closeMenu}>Recently viewed</Link>
            </>
          )}
        </nav>
        <div className="header-actions">
          <Link className="header-cart-link" href="/cart" aria-label={`Shopping cart, ${items.length} books`}>
            Cart{items.length ? <span>{items.length}</span> : null}
          </Link>
          <NotificationsBell />
          {user ? (
            <div className="header-account" ref={accountRef}>
              <button
                type="button"
                className="header-account-toggle"
                aria-expanded={accountOpen}
                aria-haspopup="menu"
                onClick={() => {
                  window.dispatchEvent(new Event('chapter-co-close-notifications'));
                  setMenuOpen(false);
                  setAccountOpen((open) => !open);
                }}
              >
                {avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">{label.slice(0, 1).toUpperCase()}</span>}
                <span className="header-account-label">Account</span>
                <span aria-hidden="true">⌄</span>
              </button>
              {accountOpen && (
                <div className="header-account-menu" role="menu" aria-label="Account navigation">
                  <strong>{label}</strong>
                  {user.email && <small>{user.email}</small>}
                  <Link role="menuitem" href="/account" onClick={() => setAccountOpen(false)}>Your library</Link>
                  <Link role="menuitem" href="/account#profile" onClick={() => setAccountOpen(false)}>Profile settings</Link>
                  <Link role="menuitem" href="/account/saved" onClick={() => setAccountOpen(false)}>Saved books</Link>
                  <Link role="menuitem" href="/account/recent" onClick={() => setAccountOpen(false)}>Recently viewed</Link>
                  <button type="button" role="menuitem" onClick={() => void signOut()}>Sign out</button>
                  {accountError && <span className="header-account-error" role="alert">{accountError}</span>}
                </div>
              )}
              <Link
                className="header-account-mobile-link"
                href="/account#profile"
                aria-label="Go to profile settings"
                onClick={closeMenu}
              >
                {avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">{label.slice(0, 1).toUpperCase()}</span>}
              </Link>
            </div>
          ) : (
            <Link className="bag" href="/account">Sign in ↗</Link>
          )}
          <button
            ref={menuToggleRef}
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="main-navigation"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => {
              const nextOpen = !menuOpen;
              if (nextOpen) {
                window.dispatchEvent(new Event('chapter-co-close-notifications'));
                setAccountOpen(false);
              }
              setMenuOpen(nextOpen);
            }}
          >
            <span>{menuOpen ? 'Close' : 'Menu'}</span>
            <span aria-hidden="true">{menuOpen ? '×' : '☰'}</span>
          </button>
        </div>
      </header>
    </>
  );
}
