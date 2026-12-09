'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { MarketplaceReviewForm } from '@/components/marketplace-review-form';

type Review = {
  id: string;
  rating: number;
  review_text: string;
  created_at: string;
};

export function BookReviews({ bookId, sellerId }: { bookId: string; sellerId: string }) {
  const client = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [purchaseId, setPurchaseId] = useState('');
  const [reviewStatus, setReviewStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let eligibilityRequest = 0;
    const loadReviews = async () => {
      const { data, error: reviewsError } = await client.rpc('chapter_co_list_book_reviews', {
        p_book_id: bookId,
      });
      if (reviewsError) throw reviewsError;
      if (active) setReviews((data || []) as Review[]);
    };
    const loadEligibility = async (nextUser: User | null) => {
      const request = ++eligibilityRequest;
      if (!active) return;
      setUser(nextUser);
      setPurchaseId('');
      setReviewStatus('');
      setError(false);
      setMessage('');
      if (nextUser?.id === sellerId) return;
      if (!nextUser?.email_confirmed_at) return;

      try {
        const { data, error: purchaseError } = await client
          .from('purchases')
          .select('id')
          .eq('buyer_id', nextUser.id)
          .eq('book_id', bookId)
          .eq('status', 'paid')
          .limit(1)
          .maybeSingle();
        if (purchaseError) throw purchaseError;
        if (!active || request !== eligibilityRequest || !data) return;
        setPurchaseId(data.id);

        const { data: status, error: statusError } = await client.rpc(
          'chapter_co_purchase_review_status',
          { p_purchase_id: data.id },
        );
        if (statusError) throw statusError;
        if (active && request === eligibilityRequest) {
          setReviewStatus(String(status || 'not_submitted'));
        }
      } catch (cause) {
        if (active && request === eligibilityRequest) {
          setError(true);
          setMessage(cause instanceof Error ? cause.message : 'Could not check review eligibility.');
        }
      }
    };

    void Promise.all([
      loadReviews(),
      client.auth.getSession().then(({ data, error: sessionError }) => {
        if (sessionError) throw sessionError;
        return loadEligibility(data.session?.user || null);
      }),
    ]).catch((cause: unknown) => {
      if (!active) return;
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not load reviews.');
    }).finally(() => {
      if (active) setLoading(false);
    });

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      void loadEligibility(session?.user || null);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [bookId, client, sellerId]);

  return (
    <section className="book-reviews" aria-labelledby="book-reviews-title">
      <span className="eyebrow">READER NOTES</span>
      <h2 id="book-reviews-title">Reviews</h2>
      {loading && <p className="small-note" role="status">Loading reader reviews…</p>}
      {!loading && !reviews.length && <p className="small-note">No approved reviews yet. Be the first verified reader to share a note.</p>}
      {!!reviews.length && (
        <div className="book-review-list">
          {reviews.map((review) => (
            <article className="book-review" key={review.id}>
              <p className="review-stars" aria-label={`${review.rating} out of 5 stars`}>
                {'★'.repeat(Math.max(0, Math.min(5, review.rating)))}
                <span>{'☆'.repeat(5 - Math.max(0, Math.min(5, review.rating)))}</span>
              </p>
              <p>{review.review_text}</p>
              <time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString('en-NG')}</time>
            </article>
          ))}
        </div>
      )}
      {user && purchaseId && reviewStatus === 'not_submitted' && (
        <MarketplaceReviewForm
          purchaseId={purchaseId}
          reviewerRole="buyer"
          onSubmitted={() => {
            setReviewStatus('pending');
            setMessage('Your review was submitted and is awaiting moderation.');
            setError(false);
          }}
        />
      )}
      {user?.id === sellerId && <p className="small-note">You cannot review your own book.</p>}
      {user && purchaseId && reviewStatus && reviewStatus !== 'not_submitted' && (
        <p className="notice">
          {reviewStatus === 'approved' ? 'Your review has been approved.' :
            reviewStatus === 'rejected' ? 'Your previous review was not approved.' :
              'Your verified-purchase review is awaiting moderation.'}
        </p>
      )}
      {!user && <p className="small-note"><Link href={`/account?next=${encodeURIComponent(`/books/${bookId}`)}`}>Sign in</Link> after purchasing to leave a verified review.</p>}
      {message && <p className={error ? 'form-error' : 'notice'} role={error ? 'alert' : 'status'}>{message}</p>}
    </section>
  );
}
