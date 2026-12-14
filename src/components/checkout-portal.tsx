'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { FUNCTIONS_URL, SUPABASE_PUBLISHABLE_KEY, money } from '@/lib/config';
import { trackInitiateCheckout, type MetaBook } from '@/lib/meta-pixel';
import { useShoppingCart } from '@/components/shopping-cart-provider';

type CheckoutBook = MetaBook & {
  author_name: string;
  seller_id: string;
};

async function initializePayment(body: Record<string, unknown>) {
  const response = await fetch(`${FUNCTIONS_URL}/initialize-payment`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_PUBLISHABLE_KEY,
    },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not start secure checkout.');
  const validItems = Array.isArray(result.items) && result.items.every((item: unknown) =>
    !!item &&
    typeof item === 'object' &&
    typeof (item as { id?: unknown }).id === 'string' &&
    typeof (item as { title?: unknown }).title === 'string' &&
    Number.isSafeInteger((item as { amount_kobo?: unknown }).amount_kobo) &&
    Number((item as { amount_kobo?: unknown }).amount_kobo) > 0,
  );
  if (
    typeof result.authorization_url !== 'string' ||
    typeof result.reference !== 'string' ||
    typeof result.order_id !== 'string' ||
    !Number.isSafeInteger(result.amount_kobo) ||
    result.amount_kobo <= 0 ||
    !validItems ||
    result.items.length === 0 ||
    result.items.reduce((sum: number, item: { amount_kobo: number }) => sum + item.amount_kobo, 0) !== result.amount_kobo
  ) {
    throw new Error('Payment service returned an invalid checkout response.');
  }
  return result as {
    authorization_url: string;
    reference: string;
    order_id: string;
    amount_kobo: number;
    items: Array<{ id: string; title: string; amount_kobo: number }>;
  };
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function CheckoutFrame({ children }: { children: ReactNode }) {
  return (
    <div className="checkout-layout">
      <section>
        <span className="eyebrow">A GOOD CHOICE, ONE CLICK AWAY</span>
        <h1>Your next chapter is one step away.</h1>
        <p>Buy securely without creating an account. We’ll send a purchase-claim email after payment. Confirm your email to add the book to your library.</p>
        <p className="secure-note">● Secure payment powered by Paystack. Your card details are never stored by Chapter & Co.</p>
      </section>
      {children}
    </div>
  );
}

export function CheckoutPortal({ bookId }: { bookId: string }) {
  const [book, setBook] = useState<CheckoutBook | null>(null);
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    createClient()
      .from('books')
      .select('id,title,author_name,price_kobo,seller_id')
      .eq('id', bookId)
      .eq('status', 'published')
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          console.error('Could not load checkout book:', error);
          setMessage('Could not load this book. Please return to the marketplace and try again.');
          return;
        }
        if (!data) {
          setMessage('This book is not currently available.');
          return;
        }
        setBook({
          id: data.id,
          title: data.title,
          author_name: data.author_name,
          seller_id: data.seller_id,
          priceKobo: Number(data.price_kobo),
        });
      }, (error: unknown) => {
        console.error('Could not load checkout book:', error);
        if (active) setMessage('Could not load this book. Please return to the marketplace and try again.');
      });
    return () => { active = false; };
  }, [bookId]);

  async function pay() {
    if (!book || !isValidEmail(email)) {
      setMessage('Enter a valid email address.');
      return;
    }
    setBusy(true);
    setMessage('Creating your secure payment session…');
    try {
      const order = await initializePayment({ book_id: book.id, email: email.trim().toLowerCase() });
      trackInitiateCheckout({
        id: order.order_id,
        items: order.items.map((item) => ({
          id: item.id,
          title: item.title,
          priceKobo: item.amount_kobo,
        })),
        amountKobo: order.amount_kobo,
      });
      window.location.assign(order.authorization_url);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not start secure checkout.');
      setBusy(false);
    }
  }

  return (
    <CheckoutFrame>
      <section className="checkout-card">
        <h2>Order summary</h2>
        {book ? (
          <div className="order-summary">
            <div className="summary-cover">c.</div>
            <div><h3>{book.title}</h3><p>by {book.author_name}</p><strong>{money(book.priceKobo)}</strong></div>
          </div>
        ) : <p>{message || 'Loading book details…'}</p>}
        <label>Email address for delivery<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required /></label>
        <button className="button dark full" disabled={!book || busy} onClick={pay}>
          {busy ? 'Connecting securely…' : 'Continue to Paystack ↗'}
        </button>
        {message && book && <p className="form-error" role="status">{message}</p>}
        <p className="small-note">By continuing, you agree to receive purchase and account emails from Chapter & Co.</p>
      </section>
    </CheckoutFrame>
  );
}

export function CartCheckoutPortal() {
  const { items, ready } = useShoppingCart();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const total = items.reduce((sum, item) => sum + item.priceKobo, 0);
  const singleSeller = items.length > 0 && items.every((item) => item.sellerId === items[0].sellerId);
  const sameCurrency = items.length > 0 && items.every((item) => item.currency === items[0].currency);

  async function pay() {
    if (!isValidEmail(email)) {
      setMessage('Enter a valid email address.');
      return;
    }
    if (!items.length || !singleSeller || !sameCurrency) {
      setMessage('Your cart must contain available books from one seller and one currency. Please update your cart.');
      return;
    }
    setBusy(true);
    setMessage('Creating your secure payment session…');
    try {
      const order = await initializePayment({ book_ids: items.map((item) => item.id), email: email.trim().toLowerCase() });
      trackInitiateCheckout({
        id: order.order_id,
        items: order.items.map((item) => ({
          id: item.id,
          title: item.title,
          priceKobo: item.amount_kobo,
        })),
        amountKobo: order.amount_kobo,
      });
      window.location.assign(order.authorization_url);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not start secure checkout.');
      setBusy(false);
    }
  }

  return (
    <CheckoutFrame>
      <section className="checkout-card">
        <h2>Order summary</h2>
        {!ready ? <p>Loading your cart…</p> : !items.length ? (
          <p>Your cart is empty. <Link href="/marketplace">Explore the marketplace ↗</Link></p>
        ) : (
          <div className="checkout-cart-lines">
            {items.map((item) => (
              <div className="checkout-cart-line" key={item.id}>
                <span>{item.title}<small> by {item.authorName}</small></span>
                <strong>{money(item.priceKobo)}</strong>
              </div>
            ))}
            <div className="checkout-cart-total"><span>Total</span><strong>{money(total)}</strong></div>
          </div>
        )}
        {items.length > 0 && <label>Email address for delivery<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required /></label>}
        <button className="button dark full" disabled={!ready || !items.length || busy} onClick={pay}>
          {busy ? 'Connecting securely…' : 'Continue to Paystack ↗'}
        </button>
        {message && <p className="form-error" role="status">{message}</p>}
        <p className="small-note">One cart checkout includes books from a single seller. Paystack securely processes your payment.</p>
      </section>
    </CheckoutFrame>
  );
}
