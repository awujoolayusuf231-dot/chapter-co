'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { FUNCTIONS_URL, SUPABASE_PUBLISHABLE_KEY } from '@/lib/config';
import { MarketplaceReviewForm } from '@/components/marketplace-review-form';

type ReviewOpportunity = {
  purchaseId: string;
  bookTitle: string;
  paidAt: string | null;
  role: 'buyer' | 'seller';
  revieweeId: string;
  status: string;
};

type PurchaseRow = {
  id: string;
  paid_at: string | null;
  books: { title: string; seller_id: string } | { title: string; seller_id: string }[] | null;
};

type SaleRow = {
  id: string;
  purchase_id: string;
  buyer_id: string | null;
  paid_at: string;
  seller_review_status?: string;
  books: { title: string; seller_id: string } | null;
};

async function loadSellerSales(token: string) {
  const response = await fetch(`${FUNCTIONS_URL}/seller-portal`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: 'dashboard' }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not load seller sales.');
  return (result.sales || []) as SaleRow[];
}

export function AccountReviewCenter() {
  const client = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [opportunities, setOpportunities] = useState<ReviewOpportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadRequest = useRef(0);

  useEffect(() => {
    let active = true;
    const load = async (nextUser: User | null) => {
      const request = ++loadRequest.current;
      setUser(nextUser);
      setOpportunities([]);
      setError('');
      if (!nextUser?.email_confirmed_at) {
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;
        const { data: purchases, error: purchasesError } = await client
          .from('purchases')
          .select('id,paid_at,books(title,seller_id)')
          .eq('buyer_id', nextUser.id)
          .eq('status', 'paid')
          .order('paid_at', { ascending: false })
          .limit(25);
        if (purchasesError) throw purchasesError;

        const buyerOpportunities = ((purchases || []) as PurchaseRow[]).flatMap((purchase) => {
          const book = Array.isArray(purchase.books) ? purchase.books[0] : purchase.books;
          if (!book?.seller_id) return [];
          return [{
            purchaseId: purchase.id,
            bookTitle: book.title,
            paidAt: purchase.paid_at,
            role: 'buyer' as const,
            revieweeId: book.seller_id,
          }];
        });

        const { data: profile, error: profileError } = await client
          .from('profiles')
          .select('role')
          .eq('id', nextUser.id)
          .maybeSingle();
        if (profileError) throw profileError;

        let sellerOpportunities: ReviewOpportunity[] = [];
        if (profile?.role === 'seller' && sessionData.session?.access_token) {
          const sales = await loadSellerSales(sessionData.session.access_token);
          sellerOpportunities = sales.slice(0, 25).flatMap((sale) => {
            if (!sale.buyer_id || sale.buyer_id === nextUser.id || !sale.books?.title) return [];
            return [{
              purchaseId: sale.purchase_id,
              bookTitle: sale.books.title,
              paidAt: sale.paid_at,
              role: 'seller' as const,
              revieweeId: sale.buyer_id,
              status: sale.seller_review_status || 'status_unavailable',
            }];
          });
        }

        const uniqueOpportunities = new Map<string, Omit<ReviewOpportunity, 'status'>>();
        for (const opportunity of [...buyerOpportunities, ...sellerOpportunities]) {
          if (opportunity.revieweeId !== nextUser.id) {
            uniqueOpportunities.set(`${opportunity.purchaseId}:${opportunity.role}`, opportunity);
          }
        }
        const checked = await Promise.all([...uniqueOpportunities.values()].map(async (opportunity) => {
          if (opportunity.role === 'seller') {
            const sale = sellerOpportunities.find((item) => item.purchaseId === opportunity.purchaseId);
            return { ...opportunity, status: sale?.status || 'status_unavailable' };
          }
          const { data: status, error: statusError } = await client.rpc(
            'chapter_co_purchase_review_status',
            { p_purchase_id: opportunity.purchaseId },
          );
          if (statusError) throw statusError;
          return { ...opportunity, status: String(status || 'not_submitted') };
        }));

        if (active && request === loadRequest.current) setOpportunities(checked);
      } catch (cause) {
        if (active && request === loadRequest.current) {
          setError(cause instanceof Error ? cause.message : 'Could not load review opportunities.');
        }
      } finally {
        if (active && request === loadRequest.current) setLoading(false);
      }
    };

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      void load(session?.user || null);
    });
    void client.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) throw sessionError;
      return load(data.session?.user || null);
    }).catch((cause: unknown) => {
      if (!active || loadRequest.current > 0) return;
      setError(cause instanceof Error ? cause.message : 'Could not load review opportunities.');
      setLoading(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [client]);

  function markSubmitted(purchaseId: string, role: 'buyer' | 'seller') {
    setOpportunities((current) => current.map((opportunity) =>
      opportunity.purchaseId === purchaseId && opportunity.role === role
        ? { ...opportunity, status: 'pending' }
        : opportunity,
    ));
  }

  return (
    <section className="account-review-center" id="reviews" aria-labelledby="account-review-heading">
      <span className="eyebrow">YOUR CHAPTER &amp; CO. REVIEWS</span>
      <h1 id="account-review-heading">Reviews</h1>
      {!user && !loading && (
        <p className="small-note"><Link href="/account">Sign in</Link> to review completed purchases and see review opportunities.</p>
      )}
      {user && <p className="small-note">Share a review after a paid purchase. All submissions are checked before they appear publicly.</p>}
      {loading && <p className="small-note" role="status">Loading your review opportunities…</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && !error && user && opportunities.length === 0 && (
        <p className="small-note">No paid purchases are ready for a review yet.</p>
      )}
      <div className="account-review-list">
        {opportunities.map((opportunity) => (
          <article className="account-review-item" key={`${opportunity.purchaseId}:${opportunity.role}`}>
            <div className="account-review-item-heading">
              <div>
                <span className="eyebrow">{opportunity.role === 'buyer' ? 'BUYER REVIEW' : 'SELLER REVIEW'}</span>
                <h2>{opportunity.bookTitle}</h2>
                <p>{opportunity.role === 'buyer' ? 'Review the seller' : 'Review the buyer'} · Paid purchase</p>
                {opportunity.paidAt && (
                  <time dateTime={opportunity.paidAt}>
                    Paid {new Date(opportunity.paidAt).toLocaleDateString('en-NG')}
                  </time>
                )}
              </div>
              {opportunity.role === 'seller' && (
                <Link className="small-note" href={`/profiles/${encodeURIComponent(opportunity.revieweeId)}`}>
                  View buyer reviews
                </Link>
              )}
            </div>
            {opportunity.status === 'status_unavailable' ? (
              <p className="form-error" role="alert">
                Seller review status is unavailable. Refresh the page and try again.
              </p>
            ) : opportunity.status === 'not_submitted' ? (
              <MarketplaceReviewForm
                purchaseId={opportunity.purchaseId}
                reviewerRole={opportunity.role}
                onSubmitted={() => markSubmitted(opportunity.purchaseId, opportunity.role)}
              />
            ) : (
              <p className="notice">
                {opportunity.status === 'approved' ? 'Your review has been approved.' :
                  opportunity.status === 'rejected' ? 'Your previous review was not approved.' :
                    'Your review has been submitted and is awaiting moderation.'}
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
