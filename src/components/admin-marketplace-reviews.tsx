'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { ExpandableReviewText } from '@/components/public-user-reviews';

type PendingReview = {
  review_id: string;
  book_id: string;
  book_title: string;
  reviewer_name?: string | null;
  reviewer_role: 'buyer' | 'seller';
  rating: number;
  review_text: string;
  created_at: string;
};

export function AdminMarketplaceReviews() {
  const client = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [reviews, setReviews] = useState<PendingReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);

  const loadReviews = useCallback(async () => {
    const { data, error: listError } = await client.rpc('chapter_co_list_pending_marketplace_reviews');
    if (listError) throw listError;
    setReviews((data || []) as PendingReview[]);
  }, [client]);

  useEffect(() => {
    let active = true;
    const applyUser = async (nextUser: User | null) => {
      if (!active) return;
      setUser(nextUser);
      setIsAdmin(false);
      setReviews([]);
      if (!nextUser) {
        setLoading(false);
        return;
      }
      const { data: profile, error: profileError } = await client
        .from('profiles')
        .select('role')
        .eq('id', nextUser.id)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!active || profile?.role !== 'admin') {
        setLoading(false);
        return;
      }
      setIsAdmin(true);
      await loadReviews();
      if (active) setLoading(false);
    };

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      void applyUser(session?.user || null).catch((cause: unknown) => {
        if (!active) return;
        setError(true);
        setMessage(cause instanceof Error ? cause.message : 'Could not load review moderation.');
        setLoading(false);
      });
    });
    void client.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) throw sessionError;
      return applyUser(data.session?.user || null);
    }).catch((cause: unknown) => {
      if (!active) return;
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not check admin access.');
      setLoading(false);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [client, loadReviews]);

  async function moderate(reviewId: string, decision: 'approved' | 'rejected') {
    setBusyId(reviewId);
    setError(false);
    setMessage('');
    try {
      const { error: moderationError } = await client.rpc('chapter_co_moderate_marketplace_review', {
        p_review_id: reviewId,
        p_decision: decision,
      });
      if (moderationError) throw moderationError;
      setMessage(`Review ${decision}.`);
      await loadReviews();
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not update this review.');
    } finally {
      setBusyId('');
    }
  }

  if (!user || !isAdmin) return null;
  return (
    <section className="portal-card admin-review-queue">
      <header className="admin-review-queue-heading">
        <div>
          <h2>Reviews awaiting moderation</h2>
          <p>{loading ? 'Loading pending reviews…' : `${reviews.length} pending ${reviews.length === 1 ? 'review' : 'reviews'}`}</p>
        </div>
        <span className="admin-review-count" aria-label={`${reviews.length} pending reviews`}>{reviews.length}</span>
      </header>
      {loading && <p role="status">Loading pending reviews…</p>}
      {message && <p className={error ? 'form-error' : 'notice'} role={error ? 'alert' : 'status'}>{message}</p>}
      {!loading && !reviews.length && <p>No reviews are waiting for moderation.</p>}
      {reviews.map((review) => (
        <article className="admin-review-row" key={review.review_id}>
          <div className="admin-review-row-heading">
            <div className="admin-review-reviewer">
              <strong>{review.reviewer_name?.trim() || 'Chapter & Co. member'}</strong>
              <span>{review.reviewer_role === 'seller' ? 'Seller Review' : 'Buyer Review'}</span>
            </div>
            <p className="admin-review-rating" aria-label={`${review.rating} out of 5 stars`}>
              {'★'.repeat(Math.max(0, Math.min(5, review.rating)))}
              <span>{'☆'.repeat(5 - Math.max(0, Math.min(5, review.rating)))}</span>
            </p>
          </div>
          <div className="admin-review-meta">
            <span>Book: {review.book_title}</span>
            <time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString('en-NG')}</time>
          </div>
          <ExpandableReviewText text={review.review_text} reviewId={`admin-${review.review_id}`} />
          <div className="button-row admin-review-actions">
            <button type="button" className="button dark" disabled={busyId === review.review_id} onClick={() => void moderate(review.review_id, 'approved')}>
              {busyId === review.review_id ? 'Updating…' : 'Approve'}
            </button>
            <button type="button" className="button outline" disabled={busyId === review.review_id} onClick={() => void moderate(review.review_id, 'rejected')}>
              Reject
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
