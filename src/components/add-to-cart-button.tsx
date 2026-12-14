'use client';

import { useState } from 'react';
import Link from 'next/link';
import { trackAddToCart } from '@/lib/meta-pixel';
import { useShoppingCart } from '@/components/shopping-cart-provider';

export function AddToCartButton({
  book,
}: {
  book: {
    id: string;
    title: string;
    authorName: string;
    priceKobo: number;
    sellerId: string;
  };
}) {
  const { items, ready, addItem } = useShoppingCart();
  const [error, setError] = useState('');
  const inCart = items.some((item) => item.id === book.id);

  function add() {
    setError('');
    try {
      if (addItem({
        ...book,
        currency: 'NGN',
      })) {
        trackAddToCart({ id: book.id, title: book.title, priceKobo: book.priceKobo });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add this book to your cart.');
    }
  }

  if (inCart) {
    return <Link className="button outline" href="/cart">In your cart · View cart</Link>;
  }

  return (
    <span className="add-to-cart-control">
      <button className="button outline" type="button" disabled={!ready} onClick={add}>
        {ready ? 'Add to cart' : 'Loading cart…'}
      </button>
      {error && <span className="saved-book-error" role="alert">{error}</span>}
    </span>
  );
}
