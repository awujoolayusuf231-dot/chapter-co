'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { FUNCTIONS_URL, SUPABASE_PUBLISHABLE_KEY } from '@/lib/config';
import { trackVerifiedPurchase, type VerifiedPurchase } from '@/lib/meta-pixel';
import { useShoppingCart } from '@/components/shopping-cart-provider';

type Confirmation = VerifiedPurchase & { status: 'paid' | 'pending' | 'failed' };

export function PaymentSuccessTracker({ reference }: { reference: string }) {
  const { removeItems } = useShoppingCart();
  const [status, setStatus] = useState<'checking' | 'pending' | 'paid' | 'failed' | 'error'>('checking');
  const attempts = useRef(0);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    attempts.current = 0;

    async function checkStatus() {
      if (!reference) {
        setStatus('error');
        return;
      }

      attempts.current += 1;
      try {
        const response = await fetch(`${FUNCTIONS_URL}/payment-confirmation`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify({ reference }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not confirm payment status.');
        if (!active) return;

        const confirmation = result as Confirmation;
        if (confirmation.status === 'paid') {
          if (
            typeof confirmation.order_id !== 'string' ||
            !Number.isSafeInteger(confirmation.amount_kobo) ||
            confirmation.amount_kobo <= 0 ||
            confirmation.currency !== 'NGN' ||
            !Array.isArray(confirmation.items) ||
            confirmation.items.length === 0
          ) {
            throw new Error('The confirmed payment details were incomplete.');
          }
          trackVerifiedPurchase(confirmation);
          removeItems(confirmation.items.map((item) => item.id));
          setStatus('paid');
          return;
        }
        if (confirmation.status === 'failed') {
          setStatus('failed');
          return;
        }
        if (attempts.current >= 40) {
          setStatus('pending');
          return;
        }
        setStatus('checking');
        timer = window.setTimeout(checkStatus, 3000);
      } catch (error) {
        console.error('Payment status confirmation failed:', error);
        if (active) setStatus('error');
      }
    }

    void checkStatus();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [reference, removeItems]);

  const details = {
    checking: {
      heading: 'Confirming your payment',
      text: 'Your payment is being checked securely. This page will update as soon as the server confirms the transaction.',
    },
    pending: {
      heading: 'Payment is still processing',
      text: 'We have not received final confirmation yet. Please check your library again shortly; your order will not be marked paid until Paystack is verified.',
    },
    paid: {
      heading: 'Your payment is confirmed',
      text: 'Your order has been verified by our secure payment service. Check your inbox for the purchase-claim email, then sign in with the same email address.',
    },
    failed: {
      heading: 'Payment was not completed',
      text: 'The order was not confirmed as paid. You can return to your cart or choose a book to try again.',
    },
    error: {
      heading: 'We could not confirm payment yet',
      text: 'Your payment has not been marked as complete. Please wait a moment and check your library before trying payment again.',
    },
  }[status];

  return (
    <div className="portal narrow">
      <section className="portal-card success-card" aria-live="polite">
        <span className="success-mark" aria-hidden="true">{status === 'paid' ? '✓' : status === 'failed' ? '!' : '…'}</span>
        <span className="eyebrow">{status === 'paid' ? 'PAYMENT VERIFIED' : 'PAYMENT STATUS'}</span>
        <h1>{details.heading}</h1>
        <p>{details.text}</p>
        {status === 'paid' ? (
          <Link className="button dark" href="/account">Open your library ↗</Link>
        ) : status === 'failed' ? (
          <Link className="button dark" href="/cart">Return to cart ↗</Link>
        ) : (
          <Link className="button outline" href="/account">Check your library ↗</Link>
        )}
      </section>
    </div>
  );
}
