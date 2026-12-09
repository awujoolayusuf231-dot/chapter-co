'use client';

import { useState } from 'react';

type Props = {
  title: string;
  authorName: string;
  canonicalUrl: string;
};

export function BookShareActions({ title, authorName, canonicalUrl }: Props) {
  const [message, setMessage] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const url = canonicalUrl;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setFallbackUrl('');
      setMessage('Book link copied.');
    } catch {
      setFallbackUrl(url);
      setMessage('Copy the link below to share this book.');
    }
  }

  async function shareBook() {
    if (!navigator.share) {
      await copyLink();
      return;
    }
    try {
      await navigator.share({ title, text: `Read ${title} by ${authorName}`, url });
      setMessage('Share sheet opened.');
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      await copyLink();
    }
  }

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${title} by ${authorName} — ${url}`)}`;
  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;

  return (
    <div className="product-share">
      <strong>Share this book</strong>
      <p>Send this page to readers or use its link in your social posts and ads.</p>
      <div className="button-row">
        <button className="button outline" type="button" onClick={shareBook}>Share book ↗</button>
        <button className="button outline" type="button" onClick={copyLink}>Copy link</button>
        <a className="button outline" href={whatsappUrl} target="_blank" rel="noreferrer">WhatsApp ↗</a>
        <a className="button outline" href={facebookUrl} target="_blank" rel="noreferrer">Facebook ↗</a>
      </div>
      {message && <p className="small-note" role="status">{message}</p>}
      {fallbackUrl && (
        <label className="share-fallback">
          Public book link
          <input
            type="url"
            readOnly
            value={fallbackUrl}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}
    </div>
  );
}
