import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { money } from '@/lib/config';

type Book = {
  id: string; title: string; author_name: string; category: string;
  description: string; price_kobo: number; format: string;
  front_cover_path: string | null; status: string;
};

async function getBook(id: string): Promise<Book | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('books')
    .select('id,title,author_name,category,description,price_kobo,format,front_cover_path,status')
    .eq('id', id)
    .eq('status', 'published')
    .maybeSingle();
  if (error || !data) return null;
  return data as Book;
}

function siteUrl() { return (process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://chapterandco.vercel.app')).replace(/\/$/, ''); }
function coverUrl(path: string | null) {
  if (!path) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://kbzsucjbzahmzjuhusgy.supabase.co';
  return `${base}/storage/v1/object/public/book-covers/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const book = await getBook(id);
  if (!book) return { title: 'Book not found | Chapter & Co.' };
  const description = (book.description || `Discover ${book.title} by ${book.author_name} at Chapter & Co.`).slice(0, 160);
  const image = coverUrl(book.front_cover_path);
  return {
    title: `${book.title} by ${book.author_name} | Chapter & Co.`,
    description,
    openGraph: { title: book.title, description, type: 'book', siteName: 'Chapter & Co.', ...(image ? { images: [{ url: image, alt: `Cover of ${book.title}` }] } : {}) },
    twitter: { card: 'summary_large_image', title: book.title, description, ...(image ? { images: [image] } : {}) }
  };
}

export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const book = await getBook(id);
  if (!book) notFound();
  const image = coverUrl(book.front_cover_path);
  return <main className="product-page">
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
        <Link className="button dark product-buy" href={`/checkout?book=${book.id}`}>Buy this book securely ↗</Link>
        <p className="small-note">Secure checkout with Paystack. You can purchase without creating an account.</p>
        <div className="product-share">
          <strong>Share this book</strong>
          <p>Send this page to readers or use its link in your social posts and ads.</p>
          <div className="button-row">
            <a className="button outline" href={`https://wa.me/?text=${encodeURIComponent(`${book.title} by ${book.author_name} — ${siteUrl()}/books/${book.id}`)}`} target="_blank" rel="noreferrer">Share on WhatsApp ↗</a>
            <a className="button outline" href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(`${siteUrl()}/books/${book.id}`)}`} target="_blank" rel="noreferrer">Share on Facebook ↗</a>
          </div>
        </div>
      </section>
    </div>
  </main>;
}
