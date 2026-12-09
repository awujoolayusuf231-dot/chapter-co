'use client';

import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { createClient } from '@/lib/supabase/client';

export type ReviewerRole = 'buyer' | 'seller';

export function MarketplaceReviewForm({
  purchaseId,
  reviewerRole,
  onSubmitted,
}: {
  purchaseId: string;
  reviewerRole: ReviewerRole;
  onSubmitted: () => void;
}) {
  const client = useMemo(() => createClient(), []);
  const [rating, setRating] = useState('5');
  const [reviewText, setReviewText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedReview = reviewText.trim();
    const numericRating = Number(rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      setError('Choose a rating from 1 to 5 stars.');
      return;
    }
    if (trimmedReview.length < 10 || trimmedReview.length > 2000) {
      setError('Your review must be between 10 and 2,000 characters.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const { error: submitError } = await client.rpc('chapter_co_submit_marketplace_review', {
        p_purchase_id: purchaseId,
        p_rating: numericRating,
        p_review_text: trimmedReview,
        p_reviewer_role: reviewerRole,
      });
      if (submitError) throw submitError;
      onSubmitted();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not submit your review.';
      if (/already (submitted|reviewed)|duplicate key|unique constraint/i.test(message)) {
        onSubmitted();
      } else {
        setError(message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="review-form" onSubmit={submitReview}>
      <h3>{reviewerRole === 'buyer' ? 'Review the seller' : 'Review the buyer'}</h3>
      <label>
        Rating
        <select value={rating} onChange={(event) => setRating(event.target.value)} required>
          {[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} / 5</option>)}
        </select>
      </label>
      <label>
        Your review
        <textarea
          value={reviewText}
          onChange={(event) => setReviewText(event.target.value)}
          minLength={10}
          maxLength={2000}
          required
        />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button dark" type="submit" disabled={submitting}>
        {submitting ? 'Submitting…' : 'Submit verified review'}
      </button>
    </form>
  );
}
