'use client';

import Link from 'next/link';
import { useState } from 'react';
import { money } from '@/lib/config';
import { useShoppingCart } from '@/components/shopping-cart-provider';

export default function CartPage() {
  const { items, ready, removeItem } = useShoppingCart();
  const [message, setMessage] = useState('');
  const total = items.reduce((sum, item) => sum + item.priceKobo, 0);

  function remove(bookId: string) {
    setMessage('');
    try {
      removeItem(bookId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update your cart.');
    }
  }

  return (
    <section className="cart-page">
      <div className="cart-heading">
        <div>
          <span className="eyebrow">YOUR READING BASKET</span>
          <h1>Your cart</h1>
        </div>
        <Link className="button outline" href="/marketplace">Continue browsing</Link>
      </div>
      {!ready ? (
        <p className="notice" role="status">Loading your cart…</p>
      ) : !items.length ? (
        <div className="empty-state">Your cart is empty. <Link href="/marketplace">Explore the marketplace ↗</Link></div>
      ) : (
        <>
          {message && <p className="form-error" role="alert">{message}</p>}
          <div className="cart-items">
            {items.map((item) => (
              <article className="cart-item" key={item.id}>
                <div className="cart-item-copy">
                  <h2>{item.title}</h2>
                  <p>by {item.authorName}</p>
                  <small>{money(item.priceKobo)}</small>
                </div>
                <div className="cart-item-actions">
                  <Link href={`/books/${encodeURIComponent(item.id)}`}>View book</Link>
                  <button type="button" onClick={() => remove(item.id)}>Remove</button>
                </div>
              </article>
            ))}
          </div>
          <div className="cart-summary">
            <span>{items.length} {items.length === 1 ? 'book' : 'books'} · Total</span>
            <strong>{money(total)}</strong>
          </div>
          <p className="small-note">One cart checkout can include books from a single seller.</p>
          <Link className="button dark cart-checkout-button" href="/checkout?cart=1">Continue to secure checkout ↗</Link>
        </>
      )}
    </section>
  );
}
