'use client';

import { useState } from 'react';
import Link from 'next/link';

export function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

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
          id="main-navigation"
          className={`site-nav${menuOpen ? ' is-open' : ''}`}
          aria-label="Main navigation"
        >
          <Link href="/marketplace" onClick={closeMenu}>Discover</Link>
          <Link href="/#categories" onClick={closeMenu}>Categories</Link>
          <Link href="/sell" onClick={closeMenu}>Sell your books</Link>
          <Link className="mobile-account-link" href="/account" onClick={closeMenu}>Your library / Sign in</Link>
        </nav>
        <div className="header-actions">
          <Link href="/account">Your library</Link>
          <Link className="bag" href="/account">Sign in ↗</Link>
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="main-navigation"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span>{menuOpen ? 'Close' : 'Menu'}</span>
            <span aria-hidden="true">{menuOpen ? '×' : '☰'}</span>
          </button>
        </div>
      </header>
    </>
  );
}
