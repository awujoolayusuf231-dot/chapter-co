'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

const recentWrites = new Map<string, number>();

export function BookReadingTracker({ bookId }: { bookId: string }) {
  const client = useMemo(() => createClient(), []);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id || null);
    });
    void client.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      setUserId(data.session?.user?.id || null);
    }).catch((error: unknown) => {
      console.error('Could not check recent-book tracking session:', error);
    });
    return () => listener.subscription.unsubscribe();
  }, [client]);

  useEffect(() => {
    if (!userId) return;
    const key = `${userId}:${bookId}`;
    const now = Date.now();
    if (now - (recentWrites.get(key) || 0) < 5000) return;
    recentWrites.set(key, now);

    void (async () => {
      try {
        const { data, error } = await client
          .from('recently_viewed_books')
          .select('id')
          .eq('user_id', userId)
          .eq('book_id', bookId)
          .order('viewed_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        if (data) {
          const { error: updateError } = await client
            .from('recently_viewed_books')
            .update({ viewed_at: new Date().toISOString() })
            .eq('id', data.id)
            .eq('user_id', userId);
          if (updateError) throw updateError;
        } else {
          const { error: insertError } = await client
            .from('recently_viewed_books')
            .insert({ user_id: userId, book_id: bookId, viewed_at: new Date().toISOString() });
          if (insertError) throw insertError;
        }
      } catch (error) {
        recentWrites.delete(key);
        console.error('Could not record this recently viewed book:', error);
      }
    })();
  }, [bookId, client, userId]);

  return null;
}
