'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';

type SavedBooksContextValue = {
  userId: string | null;
  savedBookIds: ReadonlySet<string>;
  loading: boolean;
  toggleSaved(bookId: string): Promise<void>;
};

const SavedBooksContext = createContext<SavedBooksContextValue | null>(null);
const PAGE_SIZE = 500;

export function useSavedBooks() {
  const context = useContext(SavedBooksContext);
  if (!context) throw new Error('useSavedBooks must be used within SavedBooksProvider.');
  return context;
}

export function SavedBooksProvider({ children }: { children: ReactNode }) {
  const client = useMemo(() => createClient(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [savedBookIds, setSavedBookIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const activeRequest = useRef(0);

  const loadSavedBooks = useCallback(async (id: string) => {
    const bookIds: string[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await client
        .from('saved_books')
        .select('book_id')
        .eq('user_id', id)
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      const page = data || [];
      bookIds.push(...page.map((row) => row.book_id));
      if (page.length < PAGE_SIZE) break;
    }
    return bookIds;
  }, [client]);

  useEffect(() => {
    let active = true;
    const syncUser = async (id: string | null) => {
      const requestId = ++activeRequest.current;
      setUserId(id);
      setSavedBookIds(new Set());
      if (!id) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const bookIds = await loadSavedBooks(id);
        if (active && requestId === activeRequest.current) setSavedBookIds(new Set(bookIds));
      } catch (error) {
        if (active && requestId === activeRequest.current) {
          console.error('Could not load saved books:', error);
        }
      } finally {
        if (active && requestId === activeRequest.current) setLoading(false);
      }
    };

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      void syncUser(session?.user?.id || null);
    });
    void client.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      return syncUser(data.session?.user?.id || null);
    }).catch((error: unknown) => {
      if (active) {
        console.error('Could not restore saved-books session:', error);
        setLoading(false);
      }
    });

    const refresh = () => {
      if (!userId) return;
      const requestId = ++activeRequest.current;
      void loadSavedBooks(userId).then((bookIds) => {
        if (active && requestId === activeRequest.current) setSavedBookIds(new Set(bookIds));
      }).catch((error: unknown) => {
        if (active && requestId === activeRequest.current) console.error('Could not refresh saved books:', error);
      });
    };
    window.addEventListener('chapter-co-saved-books-updated', refresh);
    return () => {
      active = false;
      listener.subscription.unsubscribe();
      window.removeEventListener('chapter-co-saved-books-updated', refresh);
    };
  }, [client, loadSavedBooks, userId]);

  const toggleSaved = useCallback(async (bookId: string) => {
    if (!userId) throw new Error('Sign in before saving a book.');
    const isSaved = savedBookIds.has(bookId);
    if (isSaved) {
      const { error } = await client
        .from('saved_books')
        .delete()
        .eq('user_id', userId)
        .eq('book_id', bookId);
      if (error) throw error;
      setSavedBookIds((current) => {
        const next = new Set(current);
        next.delete(bookId);
        return next;
      });
      return;
    }

    const { error } = await client
      .from('saved_books')
      .insert({ user_id: userId, book_id: bookId });
    if (error) {
      const { data: existing, error: lookupError } = await client
        .from('saved_books')
        .select('id')
        .eq('user_id', userId)
        .eq('book_id', bookId)
        .limit(1)
        .maybeSingle();
      if (lookupError || !existing) throw error;
    }
    setSavedBookIds((current) => new Set(current).add(bookId));
  }, [client, savedBookIds, userId]);

  const value = useMemo(() => ({
    userId,
    savedBookIds,
    loading,
    toggleSaved,
  }), [loading, savedBookIds, toggleSaved, userId]);

  return <SavedBooksContext.Provider value={value}>{children}</SavedBooksContext.Provider>;
}
