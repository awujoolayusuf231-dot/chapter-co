'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type UserReview = {
  review_id: string;
  reviewer_name: string;
  reviewer_role: 'buyer' | 'seller';
  rating: number;
  review_text: string;
  created_at: string;
  book_title: string | null;
};

export function PublicUserReviews({
  revieweeId,
  heading = 'Community reviews',
}: {
  revieweeId: string;
  heading?: string;
}) {
  const client = useMemo(() => createClient(), []);
  const [reviews, setReviews] = useState<UserReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data, error: requestError } = await client.rpc(
          'chapter_co_list_user_reviews',
          { p_reviewee_id: revieweeId },
        );
        if (requestError) throw requestError;
        if (active) {
          setReviews(((data || []) as UserReview[]).sort(
            (first, second) => Date.parse(second.created_at) - Date.parse(first.created_at),
          ));
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load approved reviews.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [client, revieweeId]);

  const average = reviews.length
    ? reviews.reduce((total, review) => total + review.rating, 0) / reviews.length
    : 0;

  return (
    <section className="public-user-reviews" aria-labelledby="public-user-reviews-heading">
      <span className="eyebrow">CHAPTER &amp; CO. COMMUNITY</span>
      <h1 id="public-user-reviews-heading">{heading}</h1>
      {reviews.length > 0 && (
        <p className="public-review-summary">
          <strong aria-label={`${average.toFixed(1)} out of 5 stars`}>★ {average.toFixed(1)}</strong>
          {' · '}{reviews.length} approved {reviews.length === 1 ? 'review' : 'reviews'}
        </p>
      )}
      {loading && <p className="small-note" role="status">Loading approved reviews…</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && !error && reviews.length === 0 && (
        <p className="small-note">There are no approved reviews to show yet.</p>
      )}
      {!!reviews.length && (
        <div className="public-review-list">
          {reviews.map((review) => (
            <article className="public-review-card" key={review.review_id}>
              <div className="public-review-card-heading">
                <div>
                  <strong>{review.reviewer_name || 'Chapter & Co. member'}</strong>
                  <span>{review.reviewer_role === 'seller' ? 'Seller Review' : 'Buyer Review'}</span>
                </div>
                <p className="review-stars" aria-label={`${review.rating} out of 5 stars`}>
                  {'★'.repeat(Math.max(0, Math.min(5, review.rating)))}
                  <span>{'☆'.repeat(5 - Math.max(0, Math.min(5, review.rating)))}</span>
                </p>
              </div>
              <p>{review.review_text}</p>
              {review.book_title && <p className="public-review-book">About: {review.book_title}</p>}
              <time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString('en-NG')}</time>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
