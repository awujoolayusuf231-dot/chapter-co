'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

export function BookOwnership({ bookId }: { bookId: string }) {
  const client = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [ownsBook, setOwnsBook] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const checkOwnership = async (nextUser: User | null) => {
      if (!active) return;
      setUser(nextUser);
      setChecking(Boolean(nextUser));
      setOwnsBook(false);
      setError('');
      if (!nextUser) return;

      const { data, error: purchaseError } = await client
        .from('purchases')
        .select('id')
        .eq('buyer_id', nextUser.id)
        .eq('book_id', bookId)
        .eq('status', 'paid')
        .limit(1)
        .maybeSingle();
      if (!active) return;
      if (purchaseError) setError(purchaseError.message);
      else setOwnsBook(Boolean(data));
      setChecking(false);
    };

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      void checkOwnership(session?.user || null);
    });
    void client.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) throw sessionError;
      return checkOwnership(data.session?.user || null);
    }).catch((cause: unknown) => {
      if (!active) return;
      setError(cause instanceof Error ? cause.message : 'Could not check your library.');
      setChecking(false);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [bookId, client]);

  if (checking) return <span className="small-note" role="status">Checking your library…</span>;
  if (ownsBook) {
    return <Link className="button dark product-buy" href="/account">Already yours — open your library ↗</Link>;
  }
  return (
    <>
      <Link className="button dark product-buy" href={`/checkout?book=${encodeURIComponent(bookId)}`}>
        Buy this book securely ↗
      </Link>
      {error && <p className="small-note" role="status">Your library could not be checked. Purchases remain available from the account page.</p>}
      {!user && <span className="sr-only">Sign in to see your purchased books.</span>}
    </>
  );
}
