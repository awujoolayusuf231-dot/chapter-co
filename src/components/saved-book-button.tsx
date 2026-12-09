'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSavedBooks } from '@/components/saved-books-provider';

export function SavedBookButton({ bookId, title }: { bookId: string; title: string }) {
  const { userId, savedBookIds, loading, toggleSaved } = useSavedBooks();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const saved = savedBookIds.has(bookId);

  async function onToggleSaved() {
    if (!userId) return;
    setBusy(true);
    setMessage('');
    try {
      await toggleSaved(bookId);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not update your saved books.');
    } finally {
      setBusy(false);
    }
  }

  if (!userId) {
    return (
      <Link
        className="saved-book-button"
        href={`/account?next=${encodeURIComponent(`/books/${bookId}`)}`}
        aria-label={`Sign in to save ${title}`}
      >
        ♡ Save
      </Link>
    );
  }

  return (
    <span className="saved-book-control">
      <button
        type="button"
        className={`saved-book-button${saved ? ' is-saved' : ''}`}
        aria-pressed={saved}
        aria-label={saved ? `Remove ${title} from saved books` : `Save ${title}`}
        disabled={busy || loading}
        onClick={() => void onToggleSaved()}
      >
        {busy ? 'Saving…' : loading ? 'Loading…' : saved ? '♥ Saved' : '♡ Save'}
      </button>
      {message && <span className="saved-book-error" role="alert">{message}</span>}
    </span>
  );
}
