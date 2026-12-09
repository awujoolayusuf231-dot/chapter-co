'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { money } from '@/lib/config';
import { SavedBookButton } from '@/components/saved-book-button';

type Book = {
  id: string;
  title: string;
  author_name: string;
  category: string | null;
  description: string | null;
  price_kobo: number;
  front_cover_path: string | null;
  badge: string | null;
  published_at: string | null;
  created_at: string;
};

type SortOption = 'newest' | 'title' | 'price-low' | 'price-high';
const PAGE_SIZE = 500;

export function Marketplace({ initialCategory }: { initialCategory?: string }) {
  const [books, setBooks] = useState<Book[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(initialCategory || 'All Categories');
  const [sort, setSort] = useState<SortOption>('newest');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadBooks() {
      setLoading(true);
      setError('');
      try {
        const client = createClient();
        const allBooks: Book[] = [];
        for (let from = 0; ; from += PAGE_SIZE) {
          const { data, error: queryError } = await client
            .from('books')
            .select('id,title,author_name,category,description,price_kobo,front_cover_path,badge,published_at,created_at')
            .eq('status', 'published')
            .order('published_at', { ascending: false, nullsFirst: false })
            .range(from, from + PAGE_SIZE - 1);
          if (queryError) throw queryError;
          const page = (data || []) as Book[];
          allBooks.push(...page);
          if (page.length < PAGE_SIZE) break;
        }
        if (active) setBooks(allBooks);
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Could not load published books.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadBooks();
    return () => {
      active = false;
    };
  }, [reload]);

  const categories = useMemo(
    () => [...new Set(books.map((book) => book.category?.trim()).filter((value): value is string => !!value))]
      .sort((a, b) => a.localeCompare(b)),
    [books],
  );
  const shown = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    const filtered = books.filter((book) => {
      const matchesCategory = category === 'All Categories' || book.category === category;
      const matchesSearch =
        !term ||
        [book.title, book.author_name, book.description || '']
          .some((value) => value.toLocaleLowerCase().includes(term));
      return matchesCategory && matchesSearch;
    });

    return filtered.sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title);
      if (sort === 'price-low') return a.price_kobo - b.price_kobo;
      if (sort === 'price-high') return b.price_kobo - a.price_kobo;
      return new Date(b.published_at || b.created_at).getTime() -
        new Date(a.published_at || a.created_at).getTime();
    });
  }, [books, category, query, sort]);

  function clearFilters() {
    setQuery('');
    setCategory('All Categories');
    setSort('newest');
  }

  return (
    <section className="marketplace-page">
      <header className="marketplace-heading">
        <span className="eyebrow">INDEPENDENT VOICES. FRESH PERSPECTIVES.</span>
        <h1>Find your next chapter.</h1>
        <p>Search every published title from Chapter &amp; Co. authors.</p>
      </header>

      <div className="marketplace-controls" role="search">
        <label className="marketplace-search">
          Search books
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Title, author or description"
            aria-label="Search by book title, author or description"
          />
        </label>
        <label>
          Category
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option>All Categories</option>
            {categories.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label>
          Sort by
          <select value={sort} onChange={(event) => setSort(event.target.value as SortOption)}>
            <option value="newest">Newest</option>
            <option value="title">Title A–Z</option>
            <option value="price-low">Price: low to high</option>
            <option value="price-high">Price: high to low</option>
          </select>
        </label>
        <button type="button" className="button outline clear-filters" onClick={clearFilters}>
          Clear filters
        </button>
      </div>

      <p className="marketplace-count" aria-live="polite">
        {loading ? 'Loading published books…' : `${shown.length} ${shown.length === 1 ? 'book' : 'books'}`}
      </p>

      {loading && <div className="empty-state" role="status">Loading the marketplace…</div>}
      {!loading && error && (
        <div className="form-error marketplace-error" role="alert">
          <p>{error}</p>
          <button type="button" className="button outline" onClick={() => setReload((value) => value + 1)}>
            Try again
          </button>
        </div>
      )}
      {!loading && !error && !shown.length && (
        <div className="empty-state">
          {books.length
            ? 'No published titles match these filters. Try clearing them.'
            : 'No books are published yet. Please check back soon.'}
        </div>
      )}
      {!loading && !error && shown.length > 0 && (
        <div className="book-grid">
          {shown.map((book, index) => (
            <article className="book-card" key={book.id}>
              <Link className="book-cover" href={`/books/${book.id}`} aria-label={`View ${book.title}`}>
                {book.badge && <span className="book-badge">{book.badge}</span>}
                {book.front_cover_path
                  ? <img src={coverUrl(book.front_cover_path)} alt={`Cover of ${book.title}`} />
                  : <div className={`cover-placeholder cover-${index % 4}`}>
                      <small>CHAPTER &amp; CO.</small>
                      <strong>{book.title}</strong>
                      <span>{book.author_name}</span>
                    </div>}
              </Link>
              <div className="book-meta">
                <small>{book.category?.toUpperCase() || 'CURATED READ'}</small>
                <h2><Link href={`/books/${book.id}`}>{book.title}</Link></h2>
                <p>by {book.author_name}</p>
                <div className="price-row">
                  <strong>{money(book.price_kobo)}</strong>
                  <Link className="add-btn" href={`/books/${book.id}`} aria-label={`View ${book.title}`}>+</Link>
                </div>
                <div className="book-save-row"><SavedBookButton bookId={book.id} title={book.title} /></div>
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
