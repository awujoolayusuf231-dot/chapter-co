'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { FUNCTIONS_URL, SUPABASE_PUBLISHABLE_KEY, money } from '@/lib/config';
import { MarketplaceReviewForm } from '@/components/marketplace-review-form';

type User = { id: string; email?: string | null };
type SessionState = { user: User; token: string } | null;
type PortalMessage = { text: string; error: boolean } | null;
type NigerianBank = { name: string; code: string };
type VerifiedBankAccount = { account_name: string; account_number: string; bank_code: string };
type SellerBook = {
  id: string;
  title: string;
  price_kobo: number;
  status: string;
  format: string;
  created_at: string;
};
type Subscription = {
  status: string;
  current_period_end: string | null;
} | null;
type SellerSale = {
  id: string;
  purchase_id: string;
  buyer_id: string | null;
  seller_review_status?: string;
  seller_review_error?: string;
  amount_kobo: number;
  seller_net_kobo: number;
  paid_at: string;
  books: { title: string; seller_id: string } | null;
};
type SellerData = {
  books: SellerBook[];
  subscription: Subscription;
  subscription_active?: boolean;
  sales?: SellerSale[];
  earned_kobo: number;
  auto_settled_kobo: number;
  available_kobo: number;
  payouts: Array<{
    id: string;
    amount_kobo: number;
    status: string;
    bank_name: string;
    requested_at: string;
    payment_reference: string | null;
  }>;
  account?: { id: string; email: string; role: string };
  application?: {
    display_name: string;
    legal_name: string;
    category: string;
    website_url: string | null;
    social_url: string | null;
  } | null;
};
type SellerApplication = {
  id: string;
  display_name: string;
  legal_name: string;
  category: string;
  bio: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string | null;
  profiles?: { email: string } | null;
};
type AdminData = {
  applications: SellerApplication[];
  books: Array<{
    id: string;
    title: string;
    author_name: string;
    category: string;
    price_kobo: number;
    format: string;
    status: string;
    profiles?: { email: string } | null;
  }>;
  payouts: Array<{
    id: string;
    amount_kobo: number;
    bank_name: string;
    account_name: string;
    account_number: string;
    status: string;
    profiles?: { email: string } | null;
  }>;
  paid_orders: Array<{ amount_kobo: number; platform_fee_kobo: number }>;
};

async function request<T>(body: Record<string, unknown>, token: string): Promise<T> {
  const response = await fetch(`${FUNCTIONS_URL}/seller-portal`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed');
  return result as T;
}

function usePortalSession() {
  const [session, setSession] = useState<SessionState>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const client = createClient();
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (active) {
        setSession(
          nextSession?.user
            ? { user: nextSession.user, token: nextSession.access_token }
            : null,
        );
      }
    });

    client.auth
      .getSession()
      .then(({ data: sessionData, error }) => {
        if (error) throw error;
        if (active) {
          setSession(
            sessionData.session?.user
              ? { user: sessionData.session.user, token: sessionData.session.access_token }
              : null,
          );
        }
      })
      .catch((error: unknown) => {
        console.error('Seller dashboard session check failed:', error);
        if (active) setSession(null);
      })
      .finally(() => {
        if (active) setReady(true);
      });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  return { session, ready };
}

function subscriptionLabel(subscription: Subscription, isActive: boolean) {
  if (isActive) return 'Active';
  if (!subscription) return 'Not Subscribed';
  if (subscription.status === 'pending') return 'Payment Pending';
  if (subscription.status === 'past_due') return 'Past Due';
  if (subscription.status === 'cancelled') return 'Cancelled';
  return 'Expired';
}

function subscriptionIsActive(data: SellerData | null | undefined) {
  return (
    data?.subscription_active ??
    !!(
      data?.subscription?.status === 'active' &&
      data.subscription.current_period_end &&
      new Date(data.subscription.current_period_end) > new Date()
    )
  );
}

export function SellerDashboardEntry() {
  const { session, ready } = usePortalSession();
  const [canAccess, setCanAccess] = useState(false);
  const [error, setError] = useState('');
  const [checkedUserId, setCheckedUserId] = useState('');

  useEffect(() => {
    if (!session) return;
    let active = true;
    const client = createClient();
    (async () => {
      try {
        const { data: profile, error: profileError } = await client
          .from('profiles')
          .select('role')
          .eq('id', session.user.id)
          .maybeSingle();
        if (profileError) throw profileError;
        let approved = ['seller', 'admin'].includes(profile?.role || '');
        if (!approved) {
          const { data: application, error: applicationError } = await client
            .from('seller_applications')
            .select('status')
            .eq('seller_id', session.user.id)
            .maybeSingle();
          if (applicationError) throw applicationError;
          approved = application?.status === 'approved';
        }
        if (active) {
          setCanAccess(approved);
          setCheckedUserId(session.user.id);
          setError('');
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Could not check seller access.');
          setCheckedUserId(session.user.id);
        }
      }
    })()
    return () => {
      active = false;
    };
  }, [session]);

  if (!ready || !session) return null;
  return (
    <section className="portal narrow seller-dashboard-entry">
      <div className="notice seller-entry-notice">
        <span>
          {checkedUserId !== session.user.id
            ? 'Checking seller access…'
            : error
              ? 'Seller access could not be confirmed here.'
              : canAccess
                ? 'Your seller application is approved.'
                : 'Approved sellers can manage their subscription and books from the seller dashboard.'}
        </span>
        <div className="seller-entry-actions">
          <Link className="button dark" href="/seller">
            Seller Dashboard · Subscription &amp; Books ↗
          </Link>
          {!canAccess && <Link href="/sell">Apply to sell</Link>}
        </div>
      </div>
      {error && <p className="form-error" role="alert">Seller access check: {error}</p>}
    </section>
  );
}

export function SellerDashboard() {
  const { session, ready } = usePortalSession();
  const [data, setData] = useState<SellerData | null>(null);
  const [message, setMessage] = useState<PortalMessage>(null);
  const [saleReviewTarget, setSaleReviewTarget] = useState<SellerSale | null>(null);
  const [loading, setLoading] = useState(true);
  const [subscribing, setSubscribing] = useState(false);
  const [upload, setUpload] = useState<{ front?: File; back?: File; ebook?: File }>({});
  const [payout, setPayout] = useState({
    amount: '',
    bank_code: '',
    bank_name: '',
    account_number: '',
  });
  const [banks, setBanks] = useState<NigerianBank[]>([]);
  const [banksLoading, setBanksLoading] = useState(true);
  const [banksError, setBanksError] = useState('');
  const [verifyingAccount, setVerifyingAccount] = useState(false);
  const [verifiedAccount, setVerifiedAccount] = useState<VerifiedBankAccount | null>(null);
  const [accountConfirmed, setAccountConfirmed] = useState(false);
  const [accountVerificationError, setAccountVerificationError] = useState('');
  const reviewDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = reviewDialogRef.current;
    if (saleReviewTarget && dialog && !dialog.open) dialog.showModal();
  }, [saleReviewTarget]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    request<{ banks: NigerianBank[] }>({ action: 'list-banks' }, session.token)
      .then((result) => {
        if (active) setBanks(result.banks);
      })
      .catch((cause: unknown) => {
        if (active) {
          setBanksError(cause instanceof Error ? cause.message : 'Could not load Nigerian banks.');
        }
      })
      .finally(() => {
        if (active) setBanksLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    if (!session || payout.account_number.length !== 10 || !payout.bank_code) {
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      setVerifyingAccount(true);
      void (async () => {
        try {
          const result = await request<Omit<VerifiedBankAccount, 'bank_code'>>(
            {
              action: 'resolve-bank-account',
              account_number: payout.account_number,
              bank_code: payout.bank_code,
            },
            session.token,
          );
          if (active) setVerifiedAccount({ ...result, bank_code: payout.bank_code });
        } catch (cause) {
          if (active) {
            setAccountVerificationError(
              cause instanceof Error ? cause.message : 'Could not verify this account.',
            );
          }
        } finally {
          if (active) setVerifyingAccount(false);
        }
      })();
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [session, payout.account_number, payout.bank_code]);

  const refresh = useCallback(async () => {
    if (!session) return;
    const result = await request<SellerData>({ action: 'dashboard' }, session.token);
    setData(result);
    return result;
  }, [session]);

  useEffect(() => {
    if (!session || !data?.sales) return;
    let active = true;
    const pendingChecks = data.sales.filter((sale) =>
      sale.buyer_id &&
      sale.buyer_id !== session.user.id &&
      sale.books?.seller_id === session.user.id &&
      sale.seller_review_status === undefined,
    );
    if (!pendingChecks.length) return;

    const client = createClient();
    void Promise.all(pendingChecks.map(async (sale) => {
      const { data: status, error } = await client.rpc(
        'chapter_co_purchase_review_status',
        { p_purchase_id: sale.purchase_id },
      );
      return {
        purchaseId: sale.purchase_id,
        status: error ? 'error' : String(status || 'not_submitted'),
        error: error?.message,
      };
    })).then((statuses) => {
      if (!active) return;
      setData((current) => current && ({
        ...current,
        sales: current.sales?.map((sale) => {
          const reviewStatus = statuses.find((item) => item.purchaseId === sale.purchase_id);
          return reviewStatus
            ? {
              ...sale,
              seller_review_status: reviewStatus.status,
              seller_review_error: reviewStatus.error,
            }
            : sale;
        }),
      }));
    });

    return () => {
      active = false;
    };
  }, [data?.sales, session]);

  async function refreshSellerReviewStatus(purchaseId: string) {
    try {
      const { data: status, error } = await createClient().rpc(
        'chapter_co_purchase_review_status',
        { p_purchase_id: purchaseId },
      );
      if (error) throw error;
      setData((current) => current && ({
        ...current,
        sales: current.sales?.map((sale) => sale.purchase_id === purchaseId
          ? { ...sale, seller_review_status: String(status || 'not_submitted'), seller_review_error: undefined }
          : sale),
      }));
      setMessage({ text: 'Review submitted. Your status has been refreshed.', error: false });
    } catch (cause) {
      setMessage({
        text: cause instanceof Error
          ? cause.message
          : 'Review submitted, but its status could not be refreshed.',
        error: true,
      });
    }
  }

  useEffect(() => {
    if (!session) return;
    let active = true;
    request<SellerData>({ action: 'dashboard' }, session.token)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((error: unknown) => {
        if (active) {
          setMessage({
            text: error instanceof Error ? error.message : 'Could not load the seller dashboard.',
            error: true,
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    if (
      !session ||
      new URLSearchParams(location.search).get('subscription') !== 'return'
    ) {
      return;
    }

    let attempts = 0;
    let active = true;
    const timer = window.setInterval(async () => {
      attempts += 1;
      try {
        if (attempts === 1) {
          setMessage({
            text: 'Payment return received. Confirming your subscription with the server…',
            error: false,
          });
        }
        const result = await refresh();
        if (!active) return;
        if (subscriptionIsActive(result)) {
          setMessage({ text: 'Subscription active. Book uploads are now enabled.', error: false });
          window.clearInterval(timer);
          const url = new URL(location.href);
          url.searchParams.delete('subscription');
          url.searchParams.delete('reference');
          history.replaceState({}, '', url.toString());
        } else if (attempts >= 12) {
          setMessage({
            text: 'Payment is not confirmed yet. Uploads stay locked until Paystack confirms it. You can refresh this dashboard shortly.',
            error: true,
          });
          window.clearInterval(timer);
        }
      } catch (error) {
        if (active && attempts >= 12) {
          setMessage({
            text: error instanceof Error ? error.message : 'Could not confirm payment.',
            error: true,
          });
          window.clearInterval(timer);
        }
      }
    }, 2500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [session, refresh]);

  async function subscribe() {
    if (!session || subscribing) return;
    setSubscribing(true);
    setMessage(null);
    try {
      const result = await request<{ authorization_url: string }>(
        { action: 'start-subscription' },
        session.token,
      );
      if (!result.authorization_url) throw new Error('Paystack did not return a payment link.');
      location.assign(result.authorization_url);
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'Could not start the subscription.',
        error: true,
      });
      setSubscribing(false);
    }
  }

  async function refreshPaymentStatus() {
    if (!session || loading) return;
    setLoading(true);
    setMessage(null);
    try {
      const result = await request<{ message: string }>(
        { action: 'refresh-subscription' },
        session.token,
      );
      const latest = await refresh();
      setMessage({
        text: subscriptionIsActive(latest)
          ? 'Your subscription is active. Book uploads are enabled.'
          : result.message,
        error: !subscriptionIsActive(latest),
      });
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'Could not refresh payment status.',
        error: true,
      });
    } finally {
      setLoading(false);
    }
  }

  function resetBankVerification() {
    setVerifiedAccount(null);
    setAccountConfirmed(false);
    setAccountVerificationError('');
    setVerifyingAccount(false);
  }

  async function submitBook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !data?.subscription_active || loading) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setLoading(true);
    setMessage(null);
    try {
      const front = upload.front;
      const back = upload.back;
      const ebook = upload.ebook;
      if (!front || !back || !ebook) {
        throw new Error('Both covers and the ebook file are required.');
      }
      const isEpub = ebook.name.toLowerCase().endsWith('.epub');
      const isPdf = ebook.name.toLowerCase().endsWith('.pdf');
      if (!isEpub && !isPdf) throw new Error('Upload a PDF or EPUB file.');
      if (ebook.size > 100 * 1024 * 1024 || front.size > 10 * 1024 * 1024 || back.size > 10 * 1024 * 1024) {
        throw new Error('Ebook max 100 MB; each cover max 10 MB.');
      }

      const id = crypto.randomUUID();
      const paths = {
        front: `${session.user.id}/${id}-front.${fileExtension(front.name)}`,
        back: `${session.user.id}/${id}-back.${fileExtension(back.name)}`,
        ebook: `${session.user.id}/${id}.${isEpub ? 'epub' : 'pdf'}`,
      };
      const storage = createClient().storage;
      for (const [key, file] of [
        ['front', front],
        ['back', back],
        ['ebook', ebook],
      ] as const) {
        const bucket = key === 'ebook' ? 'ebooks-private' : 'book-covers';
        const { error } = await storage.from(bucket).upload(paths[key], file, { upsert: false });
        if (error) throw error;
      }

      const { error } = await createClient()
        .from('books')
        .insert({
          seller_id: session.user.id,
          title: values.get('title'),
          author_name: values.get('author_name'),
          category: values.get('category'),
          price_kobo: Math.round(Number(values.get('price')) * 100),
          language: values.get('language'),
          format: isEpub ? 'epub' : 'pdf',
          description: values.get('description'),
          front_cover_path: paths.front,
          back_cover_path: paths.back,
          ebook_path: paths.ebook,
          status: 'pending_review',
        });
      if (error) throw error;

      setMessage({ text: 'Book submitted for review.', error: false });
      form.reset();
      setUpload({});
      await refresh();
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'Book upload failed.',
        error: true,
      });
    } finally {
      setLoading(false);
    }
  }

  async function requestPayout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || loading) return;
    const bank = banks.find((item) => item.code === payout.bank_code);
    if (
      !bank ||
      !verifiedAccount ||
      verifiedAccount.bank_code !== payout.bank_code ||
      verifiedAccount.account_number !== payout.account_number ||
      !accountConfirmed
    ) {
      setMessage({ text: 'Verify and confirm the account holder before requesting a payout.', error: true });
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      const result = await request<{ message: string }>(
        {
          action: 'request-payout',
          amount_kobo: Math.round(Number(payout.amount) * 100),
          bank_name: bank.name,
          bank_code: bank.code,
          account_number: payout.account_number,
          account_name: verifiedAccount.account_name,
        },
        session.token,
      );
      setMessage({ text: result.message, error: false });
      setPayout({ amount: '', bank_code: '', bank_name: '', account_number: '' });
      setVerifiedAccount(null);
      setAccountConfirmed(false);
      await refresh();
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'Could not request a payout.',
        error: true,
      });
    } finally {
      setLoading(false);
    }
  }

  async function shareBook(id: string, title: string) {
    const url = `${location.origin}/books/${id}`;
    try {
      await navigator.clipboard.writeText(url);
      setMessage({ text: `Public link copied for “${title}”.`, error: false });
    } catch {
      setMessage({ text: `Copy this public link: ${url}`, error: false });
    }
  }

  if (!ready) return <div className="portal">Checking your account…</div>;
  if (!session) {
    return (
      <div className="portal narrow">
        <p className="notice">
          Sign in to access your seller dashboard. <Link href="/account">Go to sign in ↗</Link>
        </p>
      </div>
    );
  }

  const active =
    data?.subscription_active ??
    !!(
      data?.subscription?.status === 'active' &&
      data.subscription.current_period_end &&
      new Date(data.subscription.current_period_end) > new Date()
    );
  const status = subscriptionLabel(data?.subscription || null, active);
  const activeEnd = data?.subscription?.current_period_end;
  const sales = data?.sales || [];
  const paymentPending = data?.subscription?.status === 'pending';

  return (
    <div className="portal seller-dashboard">
      <div className="portal-heading">
        <div>
          <span className="eyebrow">YOUR AUTHOR BUSINESS</span>
          <h1>Seller dashboard</h1>
          <p>{data?.account?.email || session.user.email}</p>
        </div>
        <button className="button outline" onClick={() => createClient().auth.signOut()}>
          Sign out
        </button>
      </div>
      {message && <p className={message.error ? 'form-error' : 'notice'} role="status">{message.text}</p>}
      {loading && !data && <p className="notice">Loading your seller account…</p>}
      {data && (
        <>
          <nav className="dashboard-nav" aria-label="Seller dashboard sections">
            <a href="#overview">Overview</a>
            <a href="#books">My Books</a>
            <a href="#upload">Upload a Book</a>
            <a href="#sales">Sales</a>
            <a href="#earnings">Earnings</a>
            <a href="#payouts">Payouts</a>
            <a href="#payout-history">Payout History</a>
            <a href="#subscription">Subscription</a>
            <a href="#account-settings">Account Settings</a>
          </nav>

          <section id="overview" className="dashboard-anchor">
            <div className="metric-grid">
              <Metric title="Available for payout" value={money(data.available_kobo)} />
              <Metric title="Total seller earnings" value={money(data.earned_kobo)} />
              <Metric
                title="Published / total books"
                value={`${data.books.filter((book) => book.status === 'published').length} / ${data.books.length}`}
              />
            </div>
          </section>

          <section id="subscription" className="portal-card dashboard-anchor">
            <h2>Seller subscription</h2>
            <p>Subscription: ₦1,500/month. Your dashboard remains available whether or not you subscribe.</p>
            <div className="subscription-status">
              <strong>Status</strong>
              <span className={`status-pill status-${status.toLowerCase().replaceAll(' ', '-')}`}>
                {status}
              </span>
            </div>
            {activeEnd && (
              <p>
                {active ? 'Active through' : 'Last subscription expiry'}:{' '}
                {new Date(activeEnd).toLocaleDateString('en-NG')}
              </p>
            )}
            <div className="button-row">
              <button
                className="button dark"
                onClick={subscribe}
                disabled={active || subscribing || paymentPending}
              >
                {active
                  ? 'Subscription active'
                  : paymentPending
                    ? 'Payment confirmation pending'
                    : subscribing
                      ? 'Connecting to Paystack…'
                      : data.subscription
                        ? 'Renew Subscription — ₦1,500'
                        : 'Subscribe Now — ₦1,500/month'}
              </button>
              {paymentPending && (
                <button
                  className="button outline"
                  onClick={refreshPaymentStatus}
                  disabled={loading}
                >
                  {loading ? 'Checking payment…' : 'Refresh payment status'}
                </button>
              )}
            </div>
          </section>

          <section id="upload" className="portal-card dashboard-anchor">
            <h2>Upload a new ebook</h2>
            <p>PDF or EPUB with front and back covers. Ebook max 100 MB; each cover max 10 MB.</p>
            {!active && (
              <p className="notice">
                You need an active seller subscription to upload and publish books.
              </p>
            )}
            <form className="form-grid" onSubmit={submitBook}>
              <fieldset className="seller-upload-fields" disabled={!active || loading}>
                <label>Book title<input name="title" required /></label>
                <label>Author name<input name="author_name" required /></label>
                <label>Category<input name="category" required /></label>
                <label>Price in naira<input name="price" type="number" min="100" step="1" required /></label>
                <label>Language<input name="language" defaultValue="English" required /></label>
                <label>Book description<textarea name="description" required minLength={30} /></label>
                <label>Front cover<input type="file" accept="image/*" required onChange={(event) => setUpload((files) => ({ ...files, front: event.target.files?.[0] }))} /></label>
                <label>Back cover<input type="file" accept="image/*" required onChange={(event) => setUpload((files) => ({ ...files, back: event.target.files?.[0] }))} /></label>
                <label className="wide">Ebook file (PDF or EPUB)<input type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" required onChange={(event) => setUpload((files) => ({ ...files, ebook: event.target.files?.[0] }))} /></label>
                <button className="button dark wide" disabled={!active || loading}>
                  {loading ? 'Uploading…' : 'Submit book for review ↗'}
                </button>
              </fieldset>
            </form>
          </section>

          <section id="books" className="portal-card dashboard-anchor">
            <h2>My Books</h2>
            {data.books.length ? data.books.map((book) => (
              <div className="list-row seller-book-row" key={book.id}>
                <span><b>{book.title}</b><small>{book.format} · {money(book.price_kobo)}</small></span>
                <span className="seller-book-actions">
                  <span className="status-pill">{book.status.replaceAll('_', ' ')}</span>
                  {book.status === 'published' && (
                    <>
                      <button type="button" className="button outline share-small" onClick={() => shareBook(book.id, book.title)}>
                        Copy public link
                      </button>
                      <a
                        className="button outline share-small"
                        href={`https://wa.me/?text=${encodeURIComponent(`${book.title} — ${location.origin}/books/${book.id}`)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        WhatsApp
                      </a>
                    </>
                  )}
                </span>
              </div>
            )) : <p>No books yet. Once your subscription is active, you can submit your first title for review.</p>}
          </section>

          <section id="sales" className="portal-card dashboard-anchor">
            <h2>Sales</h2>
            {sales.length ? sales.map((sale) => (
              <div className="list-row seller-sale-row" key={sale.id}>
                <span className="seller-sale-detail">
                  {sale.books?.title || 'Book sale'}
                  <small>{sale.paid_at ? new Date(sale.paid_at).toLocaleDateString('en-NG') : 'Paid sale'}</small>
                </span>
                <div className="seller-sale-actions">
                  <strong>{money(sale.amount_kobo)}</strong>
                  {!sale.buyer_id ? (
                    <span className="small-note" role="status">Buyer review unavailable.</span>
                  ) : sale.buyer_id === session.user.id || sale.books?.seller_id !== session.user.id ? null : !sale.seller_review_status ? (
                    <span className="seller-review-status-error" role="alert">
                      {sale.seller_review_error || 'Checking review status…'}
                    </span>
                  ) : sale.seller_review_status === 'error' ? (
                    <span className="seller-review-status-error" role="alert">
                      {sale.seller_review_error || 'Could not check the review status.'}
                    </span>
                  ) : sale.seller_review_status === 'not_submitted' ? (
                    <button
                      type="button"
                      className="button outline seller-rate-buyer"
                      onClick={() => setSaleReviewTarget(sale)}
                    >
                      Rate Buyer
                    </button>
                  ) : (
                    <span className="seller-review-submitted" role="status">Review submitted</span>
                  )}
                </div>
              </div>
            )) : <p>No completed sales yet. Your sales will appear here after buyer payments are confirmed.</p>}
          </section>

          <section id="earnings" className="portal-card dashboard-anchor">
            <h2>Earnings</h2>
            <p>Total seller earnings: <strong>{money(data.earned_kobo)}</strong></p>
            <p>Settled through Paystack: <strong>{money(data.auto_settled_kobo)}</strong></p>
            <p>Available for payout: <strong>{money(data.available_kobo)}</strong></p>
          </section>

          <section id="payouts" className="portal-card dashboard-anchor">
            <h2>Request a payout</h2>
            <p>Manual payouts are processed by the Chapter & Co. admin team. Minimum request ₦100.</p>
            <p><b>Available: {money(data.available_kobo)}</b></p>
            <form className="form-grid" onSubmit={requestPayout}>
              <label>
                Amount (₦)
                <input
                  type="number"
                  min="100"
                  step="1"
                  required
                  value={payout.amount}
                  onChange={(event) => setPayout({ ...payout, amount: event.target.value })}
                />
              </label>
              <label>
                Nigerian bank
                <select
                  required
                  value={payout.bank_code}
                  disabled={banksLoading || !!banksError}
                  onChange={(event) => {
                    const bank = banks.find((item) => item.code === event.target.value);
                    setPayout({ ...payout, bank_code: event.target.value, bank_name: bank?.name || '' });
                    resetBankVerification();
                  }}
                >
                  <option value="">
                    {banksLoading ? 'Loading banks…' : banksError ? 'Banks unavailable' : 'Select a bank'}
                  </option>
                  {banks.map((bank) => (
                    <option key={bank.code} value={bank.code}>{bank.name}</option>
                  ))}
                </select>
                {banksError && <span className="field-error" role="alert">{banksError}</span>}
              </label>
              <label>
                10-digit account number
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  minLength={10}
                  maxLength={10}
                  pattern="[0-9]{10}"
                  value={payout.account_number}
                  onChange={(event) => {
                    setPayout({
                      ...payout,
                      account_number: event.target.value.replace(/\D/g, '').slice(0, 10),
                    });
                    resetBankVerification();
                  }}
                />
              </label>
              {verifyingAccount && <p className="bank-verification-status" role="status">Verifying account with Paystack…</p>}
              {accountVerificationError && <p className="form-error wide" role="alert">{accountVerificationError}</p>}
              {verifiedAccount && (
                <div className="bank-verification wide">
                  <p>Verified account holder: <strong>{verifiedAccount.account_name}</strong></p>
                  <label className="account-confirm">
                    <input
                      type="checkbox"
                      checked={accountConfirmed}
                      onChange={(event) => setAccountConfirmed(event.target.checked)}
                    />
                    I confirm this is the correct payout account.
                  </label>
                </div>
              )}
              <button
                className="button dark wide"
                disabled={loading || banksLoading || verifyingAccount || !verifiedAccount || !accountConfirmed}
              >
                {loading ? 'Submitting…' : verifyingAccount ? 'Verifying account…' : 'Request payout'}
              </button>
            </form>
            <div id="payout-history" className="payout-history dashboard-anchor">
              <h3>Payout history</h3>
              {data.payouts.length ? data.payouts.map((item) => (
                <div className="list-row" key={item.id}>
                  <span>{money(item.amount_kobo)}<small>{item.bank_name} · {new Date(item.requested_at).toLocaleDateString('en-NG')}</small></span>
                  <span className="status-pill">{item.status}</span>
                </div>
              )) : <p>No payout requests yet.</p>}
            </div>
          </section>

          <section id="account-settings" className="portal-card dashboard-anchor">
            <h2>Account Settings</h2>
            <p>Email: <strong>{data.account?.email || session.user.email || 'Not available'}</strong></p>
            <p>Author name: <strong>{data.application?.display_name || 'Not provided'}</strong></p>
            <p>Category: <strong>{data.application?.category || 'Not provided'}</strong></p>
          </section>
        </>
      )}
      {saleReviewTarget && (
        <dialog
          ref={reviewDialogRef}
          className="seller-review-dialog"
          aria-labelledby="seller-review-dialog-title"
          onClose={() => setSaleReviewTarget(null)}
        >
          <div className="seller-review-dialog-heading">
            <div>
              <span className="eyebrow">VERIFIED PAID PURCHASE</span>
              <h2 id="seller-review-dialog-title">Rate Buyer</h2>
              <p>{saleReviewTarget.books?.title || 'Book purchase'}</p>
            </div>
            <button
              type="button"
              className="seller-review-dialog-close"
              aria-label="Close review form"
              onClick={() => reviewDialogRef.current?.close()}
            >
              ×
            </button>
          </div>
          <MarketplaceReviewForm
            purchaseId={saleReviewTarget.purchase_id}
            reviewerRole="seller"
            submitLabel="Submit Review"
            onCancel={() => reviewDialogRef.current?.close()}
            onSubmitted={() => {
              const sale = saleReviewTarget;
              reviewDialogRef.current?.close();
              setSaleReviewTarget(null);
              setData((current) => current && ({
                ...current,
                sales: current.sales?.map((item) =>
                  item.purchase_id === sale.purchase_id
                    ? { ...item, seller_review_status: 'pending' }
                    : item,
                ),
              }));
              setMessage({ text: 'Review submitted. Refreshing review status…', error: false });
              void refreshSellerReviewStatus(sale.purchase_id);
            }}
          />
        </dialog>
      )}
    </div>
  );
}

export function AdminDashboard() {
  const { session, ready } = usePortalSession();
  const [data, setData] = useState<AdminData | null>(null);
  const [message, setMessage] = useState<PortalMessage>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    return request<AdminData>({ action: 'admin-dashboard' }, session.token);
  }, [session]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    request<AdminData>({ action: 'admin-dashboard' }, session.token)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((error: unknown) => {
        if (active) {
          setMessage({
            text: error instanceof Error ? error.message : 'Could not load the admin dashboard.',
            error: true,
          });
        }
      });
    return () => {
      active = false;
    };
  }, [session]);

  async function reviewApplication(application: SellerApplication, decision: 'approved' | 'rejected') {
    if (!session || busy) return;
    setBusy(application.id);
    setMessage(null);
    try {
      const result = await request<{
        application: Pick<SellerApplication, 'id' | 'status' | 'admin_note'>;
        already_reviewed: boolean;
      }>(
        { action: 'admin-review', kind: 'application', id: application.id, decision },
        session.token,
      );
      setData((current) => current && ({
        ...current,
        applications: current.applications.map((item) =>
          item.id === application.id
            ? { ...item, ...result.application }
            : item,
        ),
      }));
      setMessage({
        text: decision === 'approved'
          ? 'Seller application approved. The seller can now access their dashboard.'
          : 'Seller application rejected.',
        error: false,
      });
      try {
        const refreshed = await load();
        if (refreshed) setData(refreshed);
      } catch {
        setMessage({
          text: 'Review succeeded, but the list could not be refreshed. Reload the page to confirm the saved status.',
          error: true,
        });
      }
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'Application review failed.',
        error: true,
      });
    } finally {
      setBusy(null);
    }
  }

  async function reviewOther(kind: 'book' | 'payout', id: string, decision: string, extra = {}) {
    if (!session || busy) return;
    setBusy(id);
    setMessage(null);
    try {
      await request({ action: 'admin-review', kind, id, decision, ...extra }, session.token);
      const refreshed = await load();
      if (refreshed) setData(refreshed);
      setMessage({ text: kind === 'book' ? 'Book review saved.' : 'Payout updated.', error: false });
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'Review failed.',
        error: true,
      });
    } finally {
      setBusy(null);
    }
  }

  if (!ready) return <div className="portal">Checking your account…</div>;
  if (!session) {
    return (
      <div className="portal narrow">
        <p className="notice">Sign in with your administrator account. <Link href="/account">Sign in ↗</Link></p>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="portal">
        {message && <p className="form-error" role="alert">{message.text}</p>}
        {!message && <p className="notice">Loading admin dashboard…</p>}
      </div>
    );
  }

  return (
    <div className="portal">
      <div className="portal-heading">
        <div><span className="eyebrow">MARKETPLACE OPERATIONS</span><h1>Admin dashboard</h1><p>{session.user.email}</p></div>
        <Link className="button outline" href="/admin/settings">Payment settings</Link>
      </div>
      {message && <p className={message.error ? 'form-error' : 'notice'} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      <div className="metric-grid">
        <Metric title="Paid orders" value={String(data.paid_orders.length)} />
        <Metric title="Gross sales" value={money(data.paid_orders.reduce((sum, item) => sum + Number(item.amount_kobo), 0))} />
        <Metric title="Platform fees" value={money(data.paid_orders.reduce((sum, item) => sum + Number(item.platform_fee_kobo), 0))} />
      </div>

      <section className="portal-card">
        <h2>Seller Applications</h2>
        {!data.applications.length && <p>No seller applications.</p>}
        {data.applications.map((application) => (
          <article className="admin-item" key={application.id}>
            <b>{application.display_name}</b>
            <small>{application.profiles?.email} · {application.category}</small>
            <p>{application.bio}</p>
            <div className="application-review-row">
              <span className={`status-pill status-${application.status}`}>{application.status}</span>
              {application.status === 'pending' && (
                <div className="button-row">
                  <button
                    className="button dark"
                    disabled={busy !== null}
                    onClick={() => reviewApplication(application, 'approved')}
                  >
                    {busy === application.id ? 'Approving…' : 'Accept'}
                  </button>
                  <button
                    className="button outline"
                    disabled={busy !== null}
                    onClick={() => reviewApplication(application, 'rejected')}
                  >
                    {busy === application.id ? 'Processing…' : 'Reject'}
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
      </section>

      <AdminList
        title="Books awaiting review"
        empty="No books waiting for review."
        items={data.books.filter((book) => book.status === 'pending_review')}
        render={(book) => (
          <>
            <b>{book.title}</b>
            <small>{book.author_name} · {book.profiles?.email} · {book.format} · {money(book.price_kobo)}</small>
            <div className="button-row">
              <button className="button dark" disabled={busy !== null} onClick={() => reviewOther('book', book.id, 'published')}>{busy === book.id ? 'Processing…' : 'Publish'}</button>
              <button className="button outline" disabled={busy !== null} onClick={() => reviewOther('book', book.id, 'rejected')}>Reject</button>
            </div>
          </>
        )}
      />

      <AdminList
        title="Payout requests"
        empty="No payout requests waiting."
        items={data.payouts}
        render={(payout) => (
          <>
            <b>{money(payout.amount_kobo)} · {payout.profiles?.email}</b>
            <small>{payout.bank_name} · {payout.account_name} · account ending {String(payout.account_number).slice(-4)}</small>
            <div className="button-row">
              <button className="button dark" disabled={busy !== null} onClick={() => reviewOther('payout', payout.id, 'processing')}>Mark processing</button>
              <button className="button outline" disabled={busy !== null} onClick={() => reviewOther('payout', payout.id, 'rejected')}>Reject</button>
              <button
                className="button outline"
                disabled={busy !== null}
                onClick={() => {
                  const reference = prompt('Enter the bank transfer reference before marking paid:');
                  if (reference) reviewOther('payout', payout.id, 'paid', { payment_reference: reference });
                }}
              >
                Mark paid with reference
              </button>
            </div>
          </>
        )}
      />
    </div>
  );
}

function fileExtension(name: string) {
  return name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
}

function Metric({ title, value }: { title: string; value: string }) {
  return <div className="metric"><small>{title}</small><strong>{value}</strong></div>;
}

function AdminList<T extends { id: string }>({
  title,
  empty,
  items,
  render,
}: {
  title: string;
  empty: string;
  items: T[];
  render: (item: T) => ReactNode;
}) {
  return (
    <section className="portal-card">
      <h2>{title}</h2>
      {items.length
        ? items.map((item) => <article className="admin-item" key={item.id}>{render(item)}</article>)
        : <p>{empty}</p>}
    </section>
  );
}
