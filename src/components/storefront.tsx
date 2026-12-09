'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { money } from '@/lib/config';
import { SavedBookButton } from '@/components/saved-book-button';
import { RevealOnScroll } from '@/components/reveal-on-scroll';

type Book = {
  id: string;
  title: string;
  author_name: string;
  category: string;
  price_kobo: number;
  front_cover_path: string | null;
  badge?: string | null;
};

export function Storefront() {
  const [books, setBooks] = useState<Book[]>([]);
  const [filter, setFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { data, error: queryError } = await createClient()
          .from('books')
          .select('id,title,author_name,category,price_kobo,front_cover_path,badge')
          .eq('status', 'published')
          .order('published_at', { ascending: false })
          .limit(24);
        if (queryError) throw queryError;
        if (live) setBooks((data || []) as Book[]);
      } catch (cause) {
        if (live) {
          setError(cause instanceof Error ? cause.message : 'Could not load published books.');
        }
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  const shown = useMemo(
    () =>
      books.filter(
        (book) =>
          (filter === 'All' ||
            (filter === 'Bestsellers' &&
              ['BESTSELLER', 'POPULAR'].includes((book.badge || '').toUpperCase())) ||
            (filter === 'New in' && (book.badge || '').toUpperCase() === 'NEW IN')),
      ),
    [books, filter],
  );

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow"><i /> THE HOME OF PERSONAL GROWTH</span>
          <h1>Become who<br />you’re <em>meant to be.</em></h1>
          <p>Thoughtful books for clearer minds, braver choices and a life that feels more like yours.</p>
          <div className="hero-actions">
            <Link className="button dark" href="/marketplace">Explore the collection ↗</Link>
            <a className="text-link" href="#categories">Browse categories</a>
          </div>
          <div className="hero-proof">
            <span className="proof-mark">✳</span>
            <span><b>Good ideas, shared.</b><br />Independent voices. Fresh perspectives.</span>
          </div>
        </div>
        <div className="hero-art">
          <div className="sun-disc" />
          <div className="art-label top-label">READ. REFLECT. REPEAT.</div>
          <div className="book-stack">
            <div className="hero-book back-book"><small>THE COURAGE</small><b>TO<br />BEGIN</b><span>A FIELD GUIDE</span></div>
            <div className="hero-book middle-book"><small>MAKE SPACE</small><b>FOR WHAT<br />MATTERS</b><span>CHAPTER &amp; CO.</span></div>
            <div className="hero-book front-book"><small>THE DAILY PRACTICE</small><b>Small<br />Steps,<br /><em>Big Change.</em></b><span>CHAPTER &amp; CO.</span></div>
          </div>
          <div className="art-label bottom-label">YOUR NEXT CHAPTER STARTS HERE ↗</div>
          <div className="art-spark">✳</div>
        </div>
      </section>
      <div className="trust-strip">
        <span>CURATED FOR REAL LIFE</span><b>✳</b><span>INDEPENDENT AUTHORS</span><b>✳</b>
        <span>INSTANT DIGITAL DELIVERY</span><b>✳</b><span>IDEAS THAT STAY WITH YOU</span>
      </div>

      <section className="section" id="categories">
        <div className="section-heading">
          <div><span className="eyebrow">A PLACE TO START</span><h2>What are you growing?</h2></div>
          <Link className="text-link" href="/marketplace">Explore all books ↗</Link>
        </div>
        <div className="category-grid">
          {[
            { name: 'Mindset', n: '01 / MINDSET', title: 'Think differently.', icon: '◉', cls: 'cat-mind' },
            { name: 'Career', n: '02 / WORK & PURPOSE', title: 'Do meaningful work.', icon: '↗', cls: 'cat-work' },
            { name: 'Personal Growth', n: '03 / PERSONAL GROWTH', title: 'Live with intention.', icon: '✳', cls: 'cat-life' },
            { name: 'Money', n: '04 / MONEY', title: 'Build a healthier future.', icon: '⌁', cls: 'cat-money' },
          ].map((item, index) => (
            <RevealOnScroll key={item.name} delayMs={index * 70}>
              <Link
                className={`category-card ${item.cls}`}
                href={`/marketplace?category=${encodeURIComponent(item.name)}`}
              >
                <span className="category-icon">{item.icon}</span>
                <span><small>{item.n}</small><strong>{item.title}</strong></span>
                <b>↗</b>
              </Link>
            </RevealOnScroll>
          ))}
        </div>
      </section>

      <section className="section collection" id="collection">
        <div className="section-heading collection-heading">
          <div>
            <span className="eyebrow">THE GOOD STUFF</span>
            <h2>Books worth your time.</h2>
            <p className="section-subtitle">Handpicked reads for your next big or small breakthrough.</p>
          </div>
          <div className="filters" aria-label="Filter featured books">
            {['All', 'Bestsellers', 'New in'].map((item) => (
              <button
                type="button"
                key={item}
                className={filter === item ? 'selected' : ''}
                aria-pressed={filter === item}
                onClick={() => setFilter(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        {loading && <p className="loading" role="status">Finding your next good read…</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {!loading && !error && (
          <>
            <div className="book-grid">
              {shown.map((book, index) => (
                <article className="book-card" key={book.id}>
                  <Link className="book-cover" href={`/books/${book.id}`} aria-label={`View ${book.title}`}>
                    {book.badge && <span className="book-badge">{book.badge}</span>}
                    {book.front_cover_path
                      ? <img src={createCoverUrl(book.front_cover_path)} alt={`Cover of ${book.title}`} />
                      : <div className={`cover-placeholder cover-${index % 4}`}>
                          <small>CHAPTER &amp; CO. / {String(index + 1).padStart(2, '0')}</small>
                          <strong>{book.title}</strong>
                          <span>{book.author_name}</span>
                        </div>}
                  </Link>
                  <div className="book-meta">
                    <small>{book.category?.toUpperCase() || 'CURATED READ'}</small>
                    <h3><Link href={`/books/${book.id}`}>{book.title}</Link></h3>
                    <p>by {book.author_name || 'Independent author'}</p>
                    <div className="price-row">
                      <strong>{money(book.price_kobo)}</strong>
                      <Link className="add-btn" href={`/books/${book.id}`} aria-label={`View ${book.title}`}>+</Link>
                    </div>
                    <div className="book-save-row"><SavedBookButton bookId={book.id} title={book.title} /></div>
                  </div>
                </article>
              ))}
            </div>
            {!shown.length && <p className="empty-state">No titles in this shelf just yet.</p>}
          </>
        )}
        <div className="center">
          <Link className="button outline" href="/marketplace">Browse the full marketplace ↗</Link>
        </div>
      </section>

      <section className="editorial">
        <RevealOnScroll className="editorial-art"><div className="editorial-book">THE<br />ART OF<br /><em>STARTING</em><small>A PRACTICAL GUIDE TO BEGINNING AGAIN</small></div></RevealOnScroll>
        <div className="editorial-copy">
          <span className="eyebrow">A NOTE TO YOUR FUTURE SELF</span>
          <h2>You don’t need<br />a new life. Just<br /><em>a new page.</em></h2>
          <p>The right words, at the right time, can help you see a familiar problem in a completely new way.</p>
          <Link className="button light" href="/marketplace">Find that book ↗</Link>
        </div>
      </section>
      <section className="seller-cta">
        <div>
          <span className="eyebrow">FOR AUTHORS &amp; PUBLISHERS</span>
          <h2>Your ideas deserve<br />a bigger bookshelf.</h2>
          <p>Bring your book to a community of curious readers. Set up your author shelf, upload your work and grow your audience.</p>
          <Link className="button dark" href="/sell">Start selling your books ↗</Link>
        </div>
        <div className="seller-stat">
          <b>YOUR BOOK.</b><b>YOUR VOICE.</b><b className="faded">MORE READERS.</b>
          <span>Independent publishing, made simple.</span>
        </div>
      </section>
    </>
  );
}

function createCoverUrl(path: string) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://kbzsucjbzahmzjuhusgy.supabase.co';
  return `${base}/storage/v1/object/public/book-covers/${path.split('/').map(encodeURIComponent).join('/')}`;
}
