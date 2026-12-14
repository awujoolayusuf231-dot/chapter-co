'use client';

import { useEffect, useRef } from 'react';
import { trackViewContent } from '@/lib/meta-pixel';

export function MetaPixelViewContent({
  bookId,
  title,
  priceKobo,
}: {
  bookId: string;
  title: string;
  priceKobo: number;
}) {
  const viewedBookId = useRef<string | null>(null);

  useEffect(() => {
    if (!bookId || viewedBookId.current === bookId) return;
    viewedBookId.current = bookId;
    trackViewContent({ id: bookId, title, priceKobo });
  }, [bookId, title, priceKobo]);

  return null;
}
