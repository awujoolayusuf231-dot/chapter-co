'use client';

import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { createClient } from '@/lib/supabase/client';

export type ReviewerRole = 'buyer' | 'seller';

export function MarketplaceReviewForm({
  purchaseId,
  reviewerRole,
  onSubmitted,
  submitLabel,
  onCancel,
}: {
  purchaseId: string;
  reviewerRole: ReviewerRole;
  onSubmitted: () => void;
  submitLabel?: string;
  onCancel?: () => void;
}) {
  const client = useMemo(() => createClient(), []);
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedReview = reviewText.trim();
    const numericRating = rating;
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
      if (submitError) {
        if (process.env.NODE_ENV !== 'production') {
          console.error('Marketplace review submission RPC failed:', submitError);
        }
        throw submitError;
      }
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
      <fieldset className="review-rating-selector">
        <legend>Rating</legend>
        <div className="review-rating-stars">
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value}>
              <input
                type="radio"
                name={`review-rating-${purchaseId}`}
                value={value}
                checked={rating === value}
                onChange={() => setRating(value)}
                required
              />
              <span aria-hidden="true" className={value <= rating ? 'is-selected' : ''}>★</span>
              <span className="visually-hidden">{value} {value === 1 ? 'star' : 'stars'}</span>
            </label>
          ))}
        </div>
        <span className="review-rating-value">{rating} / 5</span>
      </fieldset>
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
      <div className="review-form-actions">
        <button className="button dark" type="submit" disabled={submitting}>
          {submitting ? 'Submitting…' : submitLabel || 'Submit verified review'}
        </button>
        {onCancel && (
          <button className="button outline" type="button" onClick={onCancel} disabled={submitting}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
