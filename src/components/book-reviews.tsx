'use client';

import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

type Review = {
  id: string;
  rating: number;
  review_text: string;
  created_at: string;
};

export function BookReviews({ bookId }: { bookId: string }) {
  const client = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [purchaseId, setPurchaseId] = useState('');
  const [reviewStatus, setReviewStatus] = useState('');
  const [rating, setRating] = useState('5');
  const [reviewText, setReviewText] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const loadReviews = async () => {
      const { data, error: reviewsError } = await client.rpc('chapter_co_list_book_reviews', {
        p_book_id: bookId,
      });
      if (reviewsError) throw reviewsError;
      if (active) setReviews((data || []) as Review[]);
    };
    const loadEligibility = async (nextUser: User | null) => {
      if (!active) return;
      setUser(nextUser);
      setPurchaseId('');
      setReviewStatus('');
      if (!nextUser?.email_confirmed_at) return;

      const { data, error: purchaseError } = await client
        .from('purchases')
        .select('id')
        .eq('buyer_id', nextUser.id)
        .eq('book_id', bookId)
        .eq('status', 'paid')
        .limit(1)
        .maybeSingle();
      if (purchaseError) throw purchaseError;
      if (!active || !data) return;
      setPurchaseId(data.id);

      const { data: status, error: statusError } = await client.rpc(
        'chapter_co_purchase_review_status',
        { p_purchase_id: data.id },
      );
      if (statusError) throw statusError;
      if (active) setReviewStatus(String(status || 'not_submitted'));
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
      void loadEligibility(session?.user || null).catch((cause: unknown) => {
        if (!active) return;
        setError(true);
        setMessage(cause instanceof Error ? cause.message : 'Could not check review eligibility.');
      });
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [bookId, client]);

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!purchaseId) return;
    setSubmitting(true);
    setError(false);
    setMessage('');
    try {
      const { error: submitError } = await client.rpc('chapter_co_submit_marketplace_review', {
        p_purchase_id: purchaseId,
        p_rating: Number(rating),
        p_review_text: reviewText.trim(),
      });
      if (submitError) throw submitError;
      setReviewStatus('pending');
      setMessage('Thank you. Your verified-purchase review has been sent for moderation.');
      setReviewText('');
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not submit your review.');
    } finally {
      setSubmitting(false);
    }
  }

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
        <form className="review-form" onSubmit={submitReview}>
          <h3>Share a review</h3>
          <label>
            Rating
            <select value={rating} onChange={(event) => setRating(event.target.value)}>
              {[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} / 5</option>)}
            </select>
          </label>
          <label>
            Your review
            <textarea value={reviewText} onChange={(event) => setReviewText(event.target.value)} minLength={10} maxLength={2000} required />
          </label>
          <button className="button dark" type="submit" disabled={submitting}>
            {submitting ? 'Submitting…' : 'Submit verified review'}
          </button>
        </form>
      )}
      {user && purchaseId && reviewStatus && reviewStatus !== 'not_submitted' && (
        <p className="notice">
          {reviewStatus === 'approved' ? 'You have already reviewed this book.' :
            reviewStatus === 'rejected' ? 'Your previous review was not approved.' :
              'Your verified-purchase review is awaiting moderation.'}
        </p>
      )}
      {!user && <p className="small-note"><Link href={`/account?next=${encodeURIComponent(`/books/${bookId}`)}`}>Sign in</Link> after purchasing to leave a verified review.</p>}
      {message && <p className={error ? 'form-error' : 'notice'} role={error ? 'alert' : 'status'}>{message}</p>}
    </section>
  );
}
