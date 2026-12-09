import { cache } from 'react';
import { createClient } from '@supabase/supabase-js';
import { ImageResponse } from 'next/og';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/config';

export type PublishedBook = {
  id: string;
  seller_id: string;
  title: string;
  author_name: string;
  category: string | null;
  description: string | null;
  price_kobo: number;
  format: string | null;
  front_cover_path: string | null;
};

export const SITE_ORIGIN = (
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://chapternco.vercel.app'
).replace(/\/+$/, '');

const publicSupabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

export const getPublishedBook = cache(async (id: string): Promise<PublishedBook | null> => {
  const { data, error } = await publicSupabase
    .from('books')
    .select('id,seller_id,title,author_name,category,description,price_kobo,format,front_cover_path')
    .eq('id', id)
    .eq('status', 'published')
    .maybeSingle();

  if (error) {
    console.error('Could not load published book for social metadata:', error.message);
    throw error;
  }

  return data as PublishedBook | null;
});

export function absoluteSiteUrl(path: string) {
  return new URL(path, `${SITE_ORIGIN}/`).toString();
}

export function publicCoverUrl(path: string | null) {
  if (!path) return null;
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `${SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/book-covers/${encodedPath}`;
}

export function bookSocialDescription(book: Pick<PublishedBook, 'title' | 'author_name' | 'description'>) {
  const text = (book.description || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const description = text || `Discover ${book.title} by ${book.author_name} at Chapter & Co.`;
  return description.length > 180 ? `${description.slice(0, 177).trimEnd()}…` : description;
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  const chunkSize = 0x8000;

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }

  return btoa(binary);
}

async function loadCoverData(path: string | null, bookId?: string) {
  const url = publicCoverUrl(path);
  if (!url) return null;

  try {
    const response = await fetch(url, { cache: 'no-store' });
    const contentType = response.headers.get('content-type')?.split(';')[0].toLowerCase();
    if (
      !response.ok ||
      !contentType ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(contentType)
    ) {
      console.error(
        `Book cover unavailable for social image${bookId ? ` (${bookId})` : ''}: HTTP ${response.status}`,
      );
      return null;
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 10 * 1024 * 1024) {
      console.error(`Book cover exceeds the social image size limit${bookId ? ` (${bookId})` : ''}.`);
      return null;
    }

    return `data:${contentType};base64,${bytesToBase64(bytes)}`;
  } catch (error) {
    console.error(`Could not fetch book cover for social image${bookId ? ` (${bookId})` : ''}:`, error);
    return null;
  }
}

export async function createSocialImage(book?: PublishedBook | null) {
  const cover = book ? await loadCoverData(book.front_cover_path, book.id) : null;
  const title = book?.title || 'Books for becoming';
  const author = book?.author_name || 'Thoughtful digital books';
  const description = book ? bookSocialDescription(book) : 'Thoughtful digital books for clearer minds, braver choices and a life that feels more like yours.';
  const titleSize = title.length > 34 ? 38 : title.length > 23 ? 46 : 56;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          padding: 38,
          backgroundColor: '#fffafa',
          color: '#242424',
          fontFamily: 'Arial, sans-serif',
        }}
      >
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            padding: 28,
            gap: 48,
            border: '2px solid #f0d7d9',
            borderRadius: 28,
            backgroundColor: '#ffffff',
          }}
        >
          <div
            style={{
              width: 390,
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
              borderRadius: 18,
              backgroundColor: '#fff1f2',
            }}
          >
            {cover ? (
              <img
                src={cover}
                alt=""
                style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: 8 }}
              />
            ) : (
              <div
                style={{
                  width: 300,
                  height: 420,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  padding: 28,
                  backgroundColor: '#a51f2b',
                  color: '#ffffff',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: 20, letterSpacing: 4, marginBottom: 28 }}>CHAPTER &amp; CO.</div>
                <div style={{ fontSize: 34, fontWeight: 700 }}>{title}</div>
                <div style={{ fontSize: 20, marginTop: 22 }}>{author}</div>
              </div>
            )}
          </div>
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              minWidth: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 34 }}>
              <div
                style={{
                  width: 58,
                  height: 58,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: 14,
                  borderRadius: 29,
                  backgroundColor: '#a51f2b',
                  color: '#ffffff',
                  fontSize: 36,
                  fontStyle: 'italic',
                }}
              >
                c.
              </div>
              <div style={{ color: '#a51f2b', fontSize: 22, letterSpacing: 3, fontWeight: 700 }}>
                CHAPTER &amp; CO.
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                marginBottom: 14,
                fontSize: titleSize,
                fontWeight: 700,
                lineHeight: 1.12,
                overflow: 'hidden',
              }}
            >
              {title}
            </div>
            <div style={{ display: 'flex', marginBottom: 22, color: '#a51f2b', fontSize: 25 }}>
              By {author}
            </div>
            <div style={{ display: 'flex', color: '#555555', fontSize: 21, lineHeight: 1.4 }}>
              {description}
            </div>
            <div style={{ display: 'flex', marginTop: 30, color: '#777777', fontSize: 17 }}>
              chapternco.vercel.app
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      },
    },
  );
}
