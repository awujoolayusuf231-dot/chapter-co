import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { money } from '@/lib/config';
import { BookShareActions } from '@/components/book-share-actions';
import { BookOwnership } from '@/components/book-ownership';
import { BookReadingTracker } from '@/components/book-reading-tracker';
import { BookReviews } from '@/components/book-reviews';
import { SavedBookButton } from '@/components/saved-book-button';
import { AddToCartButton } from '@/components/add-to-cart-button';
import { MetaPixelViewContent } from '@/components/meta-pixel-view-content';
import {
  absoluteSiteUrl,
  bookSocialDescription,
  getPublishedBook,
  publicCoverUrl,
} from '@/lib/social-metadata';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const book = await getPublishedBook(id);
  if (!book) return { title: 'Book not found', description: 'This Chapter & Co. book is unavailable.' };

  const description = bookSocialDescription(book);
  const canonicalUrl = absoluteSiteUrl(`/books/${encodeURIComponent(book.id)}`);
  const socialImageUrl = absoluteSiteUrl(`/api/social/books/${encodeURIComponent(book.id)}`);

  return {
    title: book.title,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: book.title,
      description,
      siteName: 'Chapter & Co.',
      type: 'book',
      url: canonicalUrl,
      authors: [book.author_name],
      images: [{
        url: socialImageUrl,
        width: 1200,
        height: 630,
        alt: `Cover of ${book.title} by ${book.author_name}`,
      }],
    },
    twitter: {
      card: 'summary_large_image',
      title: book.title,
      description,
      images: [socialImageUrl],
    },
  };
}

export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const book = await getPublishedBook(id);
  if (!book) notFound();
  const image = publicCoverUrl(book.front_cover_path);
  const canonicalUrl = absoluteSiteUrl(`/books/${encodeURIComponent(book.id)}`);

  return <main className="product-page">
    <MetaPixelViewContent bookId={book.id} title={book.title} priceKobo={book.price_kobo} />
    <BookReadingTracker bookId={book.id} />
    <div className="product-breadcrumb"><Link href="/">Home</Link> / <span>{book.category || 'Books'}</span> / {book.title}</div>
    <div className="product-layout">
      <div className="product-image">
        {image ? <img src={image} alt={`Cover of ${book.title}`} /> : <div className="cover-placeholder cover-0"><small>CHAPTER & CO.</small><strong>{book.title}</strong><span>{book.author_name}</span></div>}
      </div>
      <section className="product-info">
        <span className="eyebrow">{book.category || 'INDEPENDENT AUTHOR'}</span>
        <h1>{book.title}</h1>
        <p className="product-author">By {book.author_name}</p>
        <p className="product-price">{money(book.price_kobo)}</p>
        <p className="product-format">{String(book.format || 'ebook').toUpperCase()} · DIGITAL BOOK</p>
        <div className="product-description">{book.description}</div>
        <div className="product-actions">
          <BookOwnership bookId={book.id} />
          <AddToCartButton
            book={{
              id: book.id,
              title: book.title,
              authorName: book.author_name,
              priceKobo: book.price_kobo,
              sellerId: book.seller_id,
            }}
          />
          <SavedBookButton bookId={book.id} title={book.title} />
        </div>
        <p className="small-note">Secure checkout with Paystack. You can purchase without creating an account.</p>
        <BookShareActions
          title={book.title}
          authorName={book.author_name}
          canonicalUrl={canonicalUrl}
        />
      </section>
    </div>
    <BookReviews bookId={book.id} sellerId={book.seller_id} />
    <p className="book-author-reviews-link">
      <Link href={`/profiles/${encodeURIComponent(book.seller_id)}`}>
        See approved reviews for {book.author_name}
      </Link>
    </p>
  </main>;
}
