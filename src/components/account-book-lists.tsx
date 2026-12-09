'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { money } from '@/lib/config';

type Book = {
  id: string;
  title: string;
  author_name: string;
  category: string | null;
  price_kobo: number;
  front_cover_path: string | null;
};

type AccountBookRow = {
  id: string;
  book_id: string;
  created_at?: string;
  viewed_at?: string;
};

type ListItem = {
  rowId: string;
  date: string;
  book: Book;
};

export function AccountBookLists({ kind }: { kind: 'saved' | 'recent' }) {
  const client = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [items, setItems] = useState<ListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadItems = useCallback(async (userId: string) => {
    setLoading(true);
    setError('');
    try {
      let rows: AccountBookRow[];
      if (kind === 'saved') {
        const { data, error: rowsError } = await client
          .from('saved_books')
          .select('id,book_id,created_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(100);
        if (rowsError) throw rowsError;
        rows = data || [];
      } else {
        const { data, error: rowsError } = await client
          .from('recently_viewed_books')
          .select('id,book_id,created_at,viewed_at')
          .eq('user_id', userId)
          .order('viewed_at', { ascending: false })
          .limit(100);
        if (rowsError) throw rowsError;
        rows = data || [];
      }
      if (!rows.length) {
        setItems([]);
        return;
      }

      const { data: books, error: booksError } = await client
        .from('books')
        .select('id,title,author_name,category,price_kobo,front_cover_path')
        .in('id', rows.map((row) => row.book_id))
        .eq('status', 'published');
      if (booksError) throw booksError;
      const bookById = new Map((books || []).map((book) => [book.id, book as Book]));
      setItems(rows.flatMap((row) => {
        const book = bookById.get(row.book_id);
        return book ? [{
          rowId: row.id,
          date: kind === 'saved' ? row.created_at || '' : row.viewed_at || '',
          book,
        }] : [];
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load this book list.');
    } finally {
      setLoading(false);
    }
  }, [client, kind]);

  useEffect(() => {
    let active = true;
    const onSession = (nextUser: User | null) => {
      if (!active) return;
      setUser(nextUser);
      if (nextUser) void loadItems(nextUser.id);
      else {
        setItems([]);
        setLoading(false);
      }
    };
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      onSession(session?.user || null);
    });
    void client.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) throw sessionError;
      onSession(data.session?.user || null);
    }).catch((cause: unknown) => {
      if (active) {
        setError(cause instanceof Error ? cause.message : 'Could not check your account.');
        setLoading(false);
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [client, loadItems]);

  async function removeItem(item: ListItem) {
    if (!user) return;
    const table = kind === 'saved' ? 'saved_books' : 'recently_viewed_books';
    const { error: removeError } = await client
      .from(table)
      .delete()
      .eq('id', item.rowId)
      .eq('user_id', user.id);
    if (removeError) {
      setError(removeError.message);
      return;
    }
    setItems((current) => current.filter((entry) => entry.rowId !== item.rowId));
    if (kind === 'saved') window.dispatchEvent(new Event('chapter-co-saved-books-updated'));
  }

  const title = kind === 'saved' ? 'Saved books' : 'Recently viewed';
  return (
    <section className="account-book-list">
      <div className="account-list-heading">
        <div>
          <span className="eyebrow">YOUR READING SPACE</span>
          <h1>{title}</h1>
        </div>
        <Link className="button outline" href="/account">Back to account</Link>
      </div>
      {!user && !loading && (
        <div className="empty-state">Sign in to see your personal book list. <Link href="/account">Sign in ↗</Link></div>
      )}
      {loading && <p className="notice" role="status">Loading your books…</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && user && !error && !items.length && (
        <div className="empty-state">
          {kind === 'saved'
            ? <>You have not saved any books yet. <Link href="/marketplace">Explore the marketplace ↗</Link></>
            : <>Published books you open while signed in will appear here. <Link href="/marketplace">Find a book ↗</Link></>}
        </div>
      )}
      {!!items.length && (
        <div className="book-grid">
          {items.map((item) => (
            <article className="book-card account-list-card" key={item.rowId}>
              <Link className="book-cover" href={`/books/${item.book.id}`}>
                {item.book.front_cover_path
                  ? <img src={coverUrl(item.book.front_cover_path)} alt={`Cover of ${item.book.title}`} />
                  : <div className="cover-placeholder cover-0"><small>CHAPTER &amp; CO.</small><strong>{item.book.title}</strong><span>{item.book.author_name}</span></div>}
              </Link>
              <div className="book-meta">
                <small>{item.book.category?.toUpperCase() || 'CURATED READ'}</small>
                <h2><Link href={`/books/${item.book.id}`}>{item.book.title}</Link></h2>
                <p>by {item.book.author_name}</p>
                <div className="price-row"><strong>{money(item.book.price_kobo)}</strong></div>
                {item.date && <time dateTime={item.date}>{kind === 'saved' ? 'Saved' : 'Viewed'} {new Date(item.date).toLocaleDateString('en-NG')}</time>}
                <button className="button outline" type="button" onClick={() => void removeItem(item)}>Remove</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function coverUrl(path: string) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://kbzsucjbzahmzjuhusgy.supabase.co';
  return `${base}/storage/v1/object/public/book-covers/${path.split('/').map(encodeURIComponent).join('/')}`;
}
