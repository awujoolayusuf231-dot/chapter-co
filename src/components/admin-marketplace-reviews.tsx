'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

type PendingReview = {
  review_id: string;
  book_id: string;
  book_title: string;
  author_name: string;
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
      <h2>Reviews awaiting moderation</h2>
      {loading && <p role="status">Loading pending reviews…</p>}
      {message && <p className={error ? 'form-error' : 'notice'} role={error ? 'alert' : 'status'}>{message}</p>}
      {!loading && !reviews.length && <p>No reviews are waiting for moderation.</p>}
      {reviews.map((review) => (
        <article className="admin-item" key={review.review_id}>
          <b>{review.reviewer_role === 'seller' ? 'Seller Review' : 'Buyer Review'} · {review.book_title}</b>
          <small>{review.author_name} · {'★'.repeat(Math.max(0, Math.min(5, review.rating)))} · {new Date(review.created_at).toLocaleDateString('en-NG')}</small>
          <p>{review.review_text}</p>
          <div className="button-row">
            <button type="button" className="button dark" disabled={busyId === review.review_id} onClick={() => void moderate(review.review_id, 'approved')}>Approve</button>
            <button type="button" className="button outline" disabled={busyId === review.review_id} onClick={() => void moderate(review.review_id, 'rejected')}>Reject</button>
          </div>
        </article>
      ))}
    </section>
  );
}
