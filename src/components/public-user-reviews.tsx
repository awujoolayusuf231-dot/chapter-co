'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type UserReview = {
  review_id: string;
  reviewer_name: string;
  reviewer_role: 'buyer' | 'seller';
  rating: number;
  review_text: string;
  created_at: string;
  book_title: string | null;
  reviewer_avatar_path: string | null;
};

function reviewerInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || 'C';
}

function ReviewerAvatar({ name, imageUrl }: { name: string; imageUrl: string }) {
  const [failed, setFailed] = useState(false);

  if (!imageUrl || failed) {
    return <span className="reviewer-avatar reviewer-avatar-fallback" aria-hidden="true">{reviewerInitials(name)}</span>;
  }

  return (
    <img
      className="reviewer-avatar"
      src={imageUrl}
      alt={`${name} profile picture`}
      onError={() => setFailed(true)}
    />
  );
}

export function ExpandableReviewText({ text, reviewId }: { text: string; reviewId: string }) {
  const textRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);

  useEffect(() => {
    const element = textRef.current;
    if (!element || expanded) return;
    const measure = () => setCanExpand(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded, text]);

  return (
    <div className="public-review-text-wrap">
      <div
        ref={textRef}
        className={`public-review-text${expanded ? ' is-expanded' : ' is-collapsed'}`}
        id={`review-text-${reviewId}`}
      >
        {text}
      </div>
      {canExpand && (
        <button
          className="review-expand-control"
          type="button"
          aria-expanded={expanded}
          aria-controls={`review-text-${reviewId}`}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? 'See less' : 'See more'}
        </button>
      )}
    </div>
  );
}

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
          {reviews.map((review) => {
            const reviewerName = review.reviewer_name?.trim() || 'Chapter & Co. member';
            const rating = Math.max(0, Math.min(5, review.rating));
            const avatarUrl = review.reviewer_avatar_path
              ? client.storage.from('avatars').getPublicUrl(review.reviewer_avatar_path).data.publicUrl
              : '';
            return (
              <article className="public-review-card" key={review.review_id}>
                <div className="public-review-card-heading">
                  <div className="public-review-reviewer">
                    <ReviewerAvatar name={reviewerName} imageUrl={avatarUrl} />
                    <div className="public-review-reviewer-copy">
                      <strong>{reviewerName}</strong>
                      <span>{review.reviewer_role === 'seller' ? 'Seller review' : 'Buyer review'}</span>
                    </div>
                  </div>
                  <p className="review-stars" aria-label={`${rating} out of 5 stars`}>
                    {'★'.repeat(rating)}<span>{'☆'.repeat(5 - rating)}</span>
                  </p>
                </div>
                <ExpandableReviewText text={review.review_text} reviewId={review.review_id} />
                {review.book_title && <p className="public-review-book">Book: {review.book_title}</p>}
                <time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString('en-NG')}</time>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
