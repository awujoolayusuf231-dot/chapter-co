import { createClient } from 'npm:@supabase/supabase-js@2';

function corsFor(req: Request) {
  const origin = req.headers.get('origin') || '';
  const site = Deno.env.get('SITE_URL') || 'https://chapternco.vercel.app';
  const allowed =
    origin === site ||
    /^http:\/\/localhost(:\d+)?$/.test(origin) ||
    /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin) ||
    origin.endsWith('.vercel.app');
  return {
    'Access-Control-Allow-Origin': allowed ? origin : site,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
  };
}

const out = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsFor(req) });

function adminClient() {
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
  const key = keys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const url = Deno.env.get('SUPABASE_URL');
  if (!key || !url) throw new Error('Backend service is not configured');
  return createClient(url, key, { auth: { persistSession: false } });
}

async function paystack(path: string, body?: unknown) {
  const key = Deno.env.get('PAYSTACK_SECRET_KEY');
  if (!key) throw new Error('Paystack is not configured');
  const response = await fetch(`https://api.paystack.co${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok || !result.status) throw new Error(result.message || 'Paystack request failed');
  return result.data;
}

async function paystackTransactionStatus(reference: string) {
  const key = Deno.env.get('PAYSTACK_SECRET_KEY');
  if (!key) throw new Error('Paystack is not configured');
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${key}` } },
  );
  const result = await response.json();
  if (response.status === 404 && /not found/i.test(String(result.message || ''))) {
    return 'not_found';
  }
  if (!response.ok || !result.status) {
    throw new Error(result.message || 'Could not verify the pending Paystack payment');
  }
  return String(result.data?.status || 'unknown').toLowerCase();
}

const retryablePaymentStatuses = new Set(['failed', 'abandoned', 'reversed', 'not_found']);

function normalizeAccountName(value: unknown) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsFor(req) });
  if (req.method !== 'POST') return out(req, { error: 'Method not allowed' }, 405);

  try {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return out(req, { error: 'Please sign in.' }, 401);

    const db = adminClient();
    const { data: authData, error: authError } = await db.auth.getUser(token);
    const user = authData.user;
    if (authError || !user || !user.email_confirmed_at) {
      return out(req, { error: 'A confirmed, signed-in account is required.' }, 401);
    }

    const { data: profile, error: profileError } = await db
      .from('profiles')
      .select('id,email,role')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return out(req, { error: 'Account profile not found. Sign out and back in.' }, 409);

    const body = await req.json();
    const action = String(body.action || '');
    const isAdmin = profile.role === 'admin';
    const isSeller = profile.role === 'seller' || isAdmin;

    if (action === 'apply') {
      const application = body.application || {};
      const legalName = String(application.legal_name || '').trim();
      const displayName = String(application.display_name || '').trim();
      const bio = String(application.bio || '').trim();
      const category = String(application.category || '').trim();
      if (legalName.length < 2 || displayName.length < 2 || bio.length < 30 || !category) {
        return out(req, { error: 'Complete all required fields. Bio must be at least 30 characters.' }, 400);
      }

      const { data: existing, error } = await db
        .from('seller_applications')
        .select('status')
        .eq('seller_id', user.id)
        .maybeSingle();
      if (error) throw error;
      if (existing?.status === 'approved') {
        return out(req, { error: 'Your seller application is already approved.' }, 409);
      }

      const { error: saveError } = await db.from('seller_applications').upsert(
        {
          seller_id: user.id,
          legal_name: legalName,
          display_name: displayName,
          bio,
          category,
          website_url: String(application.website_url || '').trim() || null,
          social_url: String(application.social_url || '').trim() || null,
          status: 'pending',
          admin_note: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'seller_id' },
      );
      if (saveError) throw saveError;
      return out(req, { ok: true, message: 'Application submitted for review.' });
    }

    if (action === 'list-banks') {
      if (!isSeller) return out(req, { error: 'Your seller application must be approved first.' }, 403);
      const banks = await paystack('/bank?country=nigeria&currency=NGN&perPage=100');
      if (!Array.isArray(banks)) throw new Error('Paystack returned an invalid bank list.');
      return out(req, {
        banks: banks
          .filter((bank) => bank && bank.active !== false && bank.is_active !== false)
          .map((bank) => ({ name: String(bank.name || ''), code: String(bank.code || '') }))
          .filter((bank) => bank.name && /^\d{2,6}$/.test(bank.code))
          .sort((a, b) => a.name.localeCompare(b.name)),
      });
    }

    if (action === 'resolve-bank-account') {
      if (!isSeller) return out(req, { error: 'Your seller application must be approved first.' }, 403);
      const accountNumber = String(body.account_number || '').trim();
      const bankCode = String(body.bank_code || '').trim();
      if (!/^\d{10}$/.test(accountNumber) || !/^\d{2,6}$/.test(bankCode)) {
        return out(req, { error: 'Enter a valid 10-digit account number and select a Nigerian bank.' }, 400);
      }
      const resolved = await paystack(
        `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
      );
      const verifiedAccountName = String(resolved.account_name || '').trim();
      const verifiedAccountNumber = String(resolved.account_number || '').replace(/\D/g, '');
      if (
        verifiedAccountName.length < 2 ||
        verifiedAccountNumber !== accountNumber
      ) {
        return out(req, { error: 'Paystack could not verify these account details.' }, 422);
      }
      return out(req, {
        account_name: verifiedAccountName,
        account_number: verifiedAccountNumber,
      });
    }

    if (action === 'start-subscription') {
      if (!isSeller) return out(req, { error: 'Your seller application must be approved first.' }, 403);

      const { data: oldSubscription, error: oldSubscriptionError } = await db
        .from('seller_subscriptions')
        .select('status,current_period_end,paystack_reference')
        .eq('seller_id', user.id)
        .maybeSingle();
      if (oldSubscriptionError) throw oldSubscriptionError;
      if (
        oldSubscription?.status === 'active' &&
        oldSubscription.current_period_end &&
        new Date(oldSubscription.current_period_end) > new Date()
      ) {
        return out(
          req,
          {
            error: `Subscription active until ${new Date(oldSubscription.current_period_end).toLocaleDateString('en-NG')}`,
          },
          409,
        );
      }
      if (oldSubscription?.status === 'pending') {
        if (!oldSubscription.paystack_reference) {
          return out(
            req,
            { error: 'A payment is already pending. Refresh its status before trying again.' },
            409,
          );
        }
        const paymentStatus = await paystackTransactionStatus(oldSubscription.paystack_reference);
        if (!retryablePaymentStatuses.has(paymentStatus)) {
          return out(
            req,
            {
              error:
                paymentStatus === 'success'
                  ? 'Paystack confirms this payment. The webhook is still updating your subscription; do not pay again.'
                  : 'This payment is still pending verification. Do not start another payment yet.',
            },
            409,
          );
        }
        const { error } = await db
          .from('seller_subscriptions')
          .update({ status: 'past_due', updated_at: new Date().toISOString() })
          .eq('seller_id', user.id)
          .eq('paystack_reference', oldSubscription.paystack_reference)
          .eq('status', 'pending');
        if (error) throw error;

        const { data: latestSubscription, error: latestSubscriptionError } = await db
          .from('seller_subscriptions')
          .select('status,current_period_end')
          .eq('seller_id', user.id)
          .maybeSingle();
        if (latestSubscriptionError) throw latestSubscriptionError;
        if (
          latestSubscription?.status === 'active' &&
          latestSubscription.current_period_end &&
          new Date(latestSubscription.current_period_end) > new Date()
        ) {
          return out(req, { error: 'Your subscription is active. No new payment is needed.' }, 409);
        }
        if (latestSubscription?.status === 'pending') {
          return out(
            req,
            { error: 'A payment is still pending. Refresh its status before trying again.' },
            409,
          );
        }
      }

      const { data: setting, error: settingError } = await db
        .from('platform_settings')
        .select('value')
        .eq('key', 'seller_monthly_plan_code')
        .maybeSingle();
      if (settingError) throw settingError;
      let plan = setting?.value?.code;
      if (!plan) {
        const createdPlan = await paystack('/plan', {
          name: 'Chapter & Co. Seller Monthly',
          amount: 150000,
          interval: 'monthly',
          currency: 'NGN',
          description: 'Monthly seller marketplace access',
        });
        plan = createdPlan.plan_code;
        const { error } = await db.from('platform_settings').upsert(
          {
            key: 'seller_monthly_plan_code',
            value: { code: plan, amount_kobo: 150000, interval: 'monthly' },
          },
          { onConflict: 'key' },
        );
        if (error) throw error;
      }

      const reference = `CC-SUB-${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`;
      const { error: subscriptionError } = await db.from('seller_subscriptions').upsert(
        {
          seller_id: user.id,
          status: 'pending',
          paystack_reference: reference,
          amount_kobo: 150000,
          last_payment_reference: null,
          last_invoice_code: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'seller_id' },
      );
      if (subscriptionError) throw subscriptionError;

      const site =
        req.headers.get('origin') ||
        Deno.env.get('SITE_URL') ||
        'https://chapternco.vercel.app';
      const transaction = await paystack('/transaction/initialize', {
        email: user.email,
        amount: 150000,
        currency: 'NGN',
        reference,
        plan,
        callback_url: `${site}/seller?subscription=return`,
        metadata: { type: 'seller_subscription', seller_id: user.id, plan_code: plan },
      });
      return out(req, { authorization_url: transaction.authorization_url, reference });
    }

    if (action === 'refresh-subscription') {
      if (!isSeller) return out(req, { error: 'Your seller application must be approved first.' }, 403);
      const { data: subscription, error: subscriptionError } = await db
        .from('seller_subscriptions')
        .select('status,paystack_reference')
        .eq('seller_id', user.id)
        .maybeSingle();
      if (subscriptionError) throw subscriptionError;
      if (!subscription) {
        return out(req, { status: 'not_subscribed', message: 'No subscription payment is pending.' });
      }
      if (subscription.status !== 'pending' || !subscription.paystack_reference) {
        return out(req, {
          status: subscription.status,
          message: 'Subscription status refreshed.',
        });
      }

      const paymentStatus = await paystackTransactionStatus(subscription.paystack_reference);
      if (retryablePaymentStatuses.has(paymentStatus)) {
        const { error } = await db
          .from('seller_subscriptions')
          .update({ status: 'past_due', updated_at: new Date().toISOString() })
          .eq('seller_id', user.id)
          .eq('paystack_reference', subscription.paystack_reference)
          .eq('status', 'pending');
        if (error) throw error;
        return out(req, {
          status: 'past_due',
          message: 'The previous payment did not complete. You can safely try the subscription payment again.',
        });
      }
      return out(req, {
        status: 'pending',
        message:
          paymentStatus === 'success'
            ? 'Paystack confirms the payment, but the webhook has not activated your subscription yet. Do not pay again.'
            : 'Paystack still reports this payment as pending. Do not pay again yet.',
      });
    }

    if (action === 'dashboard') {
      if (!isSeller) return out(req, { error: 'Your seller application must be approved first.' }, 403);

      const [booksResult, subscriptionResult, salesResult, payoutsResult, applicationResult] = await Promise.all([
        db
          .from('books')
          .select('id,title,price_kobo,status,format,created_at')
          .eq('seller_id', user.id)
          .order('created_at', { ascending: false }),
        db.from('seller_subscriptions').select('*').eq('seller_id', user.id).maybeSingle(),
        db
          .from('purchases')
          .select('id,buyer_id,amount_kobo,paid_at,seller_net_kobo,seller_settlement_mode,books!inner(title,seller_id)')
          .eq('status', 'paid')
          .eq('books.seller_id', user.id),
        db
          .from('seller_payout_requests')
          .select('id,amount_kobo,status,bank_name,account_name,requested_at,payment_reference,admin_note')
          .eq('seller_id', user.id)
          .order('requested_at', { ascending: false }),
        db
          .from('seller_applications')
          .select('display_name,legal_name,category,website_url,social_url')
          .eq('seller_id', user.id)
          .maybeSingle(),
      ]);
      for (const result of [booksResult, subscriptionResult, salesResult, payoutsResult, applicationResult]) {
        if (result.error) throw result.error;
      }

      const books = booksResult.data || [];
      const subscription = subscriptionResult.data || null;
      const sales = salesResult.data || [];
      const payouts = payoutsResult.data || [];
      const reviewStatusByPurchase = new Map<string, string>();
      if (sales.length) {
        const buyerIdByPurchase = new Map(
          sales.map((sale) => [sale.id, sale.buyer_id] as const),
        );
        const { data: sellerReviews, error: sellerReviewsError } = await db
          .from('marketplace_reviews')
          .select('purchase_id,reviewee_id,status')
          .eq('reviewer_id', user.id)
          .eq('reviewer_role', 'seller')
          .in('purchase_id', sales.map((sale) => sale.id));
        if (sellerReviewsError) throw sellerReviewsError;
        for (const review of sellerReviews || []) {
          if (buyerIdByPurchase.get(review.purchase_id) === review.reviewee_id) {
            reviewStatusByPurchase.set(review.purchase_id, String(review.status));
          }
        }
      }
      const salesWithReviewStatus = sales.map((sale) => ({
        ...sale,
        purchase_id: sale.id,
        seller_review_status: reviewStatusByPurchase.get(sale.id) || 'not_submitted',
      }));
      const earned = sales.reduce((total, sale) => total + Number(sale.seller_net_kobo || 0), 0);
      const manual = sales
        .filter((sale) => sale.seller_settlement_mode !== 'paystack_subaccount')
        .reduce((total, sale) => total + Number(sale.seller_net_kobo || 0), 0);
      const auto = sales
        .filter((sale) => sale.seller_settlement_mode === 'paystack_subaccount')
        .reduce((total, sale) => total + Number(sale.seller_net_kobo || 0), 0);
      const reserved = payouts
        .filter((payout) => ['requested', 'processing', 'paid'].includes(payout.status))
        .reduce((total, payout) => total + Number(payout.amount_kobo), 0);
      const subscriptionActive =
        subscription?.status === 'active' &&
        !!subscription.current_period_end &&
        new Date(subscription.current_period_end) > new Date();

      return out(req, {
        books,
        subscription,
        subscription_active: subscriptionActive,
        sales: salesWithReviewStatus,
        earned_kobo: earned,
        auto_settled_kobo: auto,
        payouts,
        available_kobo: Math.max(0, manual - reserved),
        account: { id: user.id, email: user.email, role: profile.role },
        application: applicationResult.data,
      });
    }

    if (action === 'request-payout') {
      if (!isSeller) return out(req, { error: 'Your seller application must be approved first.' }, 403);
      const amount = Math.floor(Number(body.amount_kobo));
      const submittedBankName = String(body.bank_name || '').trim();
      const submittedAccountName = String(body.account_name || '').trim();
      const bankCode = String(body.bank_code || '').trim();
      const number = String(body.account_number || '').replace(/\D/g, '');
      if (
        !Number.isSafeInteger(amount) ||
        amount < 10000 ||
        submittedBankName.length < 2 ||
        submittedAccountName.length < 2 ||
        number.length !== 10 ||
        !/^\d{2,6}$/.test(bankCode)
      ) {
        return out(
          req,
          { error: 'Minimum payout is ₦100. Select a bank, verify its account name and enter a 10-digit account number.' },
          400,
        );
      }

      const [banks, resolvedAccount] = await Promise.all([
        paystack('/bank?country=nigeria&currency=NGN&perPage=100'),
        paystack(
          `/bank/resolve?account_number=${encodeURIComponent(number)}&bank_code=${encodeURIComponent(bankCode)}`,
        ),
      ]);
      if (!Array.isArray(banks)) throw new Error('Paystack returned an invalid bank list.');
      const selectedBank = banks.find(
        (bank) =>
          String(bank.code || '') === bankCode &&
          bank.active !== false &&
          bank.is_active !== false,
      );
      const verifiedAccountName = String(resolvedAccount.account_name || '').trim();
      const verifiedAccountNumber = String(resolvedAccount.account_number || '').replace(/\D/g, '');
      if (
        !selectedBank ||
        normalizeAccountName(selectedBank.name) !== normalizeAccountName(submittedBankName) ||
        verifiedAccountNumber !== number ||
        !verifiedAccountName ||
        normalizeAccountName(verifiedAccountName) !== normalizeAccountName(submittedAccountName)
      ) {
        return out(req, { error: 'The selected bank or account name does not match Paystack’s verified account details.' }, 422);
      }

      const [salesResult, reservationsResult] = await Promise.all([
        db
          .from('purchases')
          .select('seller_net_kobo,seller_settlement_mode,books!inner(seller_id)')
          .eq('status', 'paid')
          .eq('books.seller_id', user.id),
        db
          .from('seller_payout_requests')
          .select('amount_kobo')
          .eq('seller_id', user.id)
          .in('status', ['requested', 'processing', 'paid']),
      ]);
      if (salesResult.error) throw salesResult.error;
      if (reservationsResult.error) throw reservationsResult.error;
      const earned = (salesResult.data || [])
        .filter((sale) => sale.seller_settlement_mode !== 'paystack_subaccount')
        .reduce((total, sale) => total + Number(sale.seller_net_kobo || 0), 0);
      const reserved = (reservationsResult.data || []).reduce(
        (total, payout) => total + Number(payout.amount_kobo),
        0,
      );
      if (amount > earned - reserved) {
        return out(req, { error: 'Amount exceeds your available balance.' }, 400);
      }

      const { error } = await db.from('seller_payout_requests').insert({
        seller_id: user.id,
        amount_kobo: amount,
        bank_name: String(selectedBank.name),
        account_name: verifiedAccountName,
        account_number: verifiedAccountNumber,
      });
      if (error) throw error;
      return out(req, { ok: true, message: 'Payout request submitted.' });
    }

    if (action === 'admin-dashboard') {
      if (!isAdmin) return out(req, { error: 'Admin access required.' }, 403);
      const [applications, books, payouts, orders] = await Promise.all([
        db
          .from('seller_applications')
          .select('*,profiles!seller_applications_seller_id_fkey(email)')
          .order('created_at', { ascending: false }),
        db
          .from('books')
          .select('id,title,author_name,category,price_kobo,format,status,created_at,seller_id,profiles!books_seller_id_fkey(email)')
          .in('status', ['pending_review', 'rejected'])
          .order('created_at', { ascending: false }),
        db
          .from('seller_payout_requests')
          .select('*,profiles!seller_payout_requests_seller_id_fkey(email)')
          .in('status', ['requested', 'processing'])
          .order('requested_at', { ascending: false }),
        db
          .from('purchases')
          .select('id,amount_kobo,platform_fee_kobo,seller_net_kobo,created_at')
          .eq('status', 'paid'),
      ]);
      for (const result of [applications, books, payouts, orders]) {
        if (result.error) throw result.error;
      }
      return out(req, {
        applications: applications.data || [],
        books: books.data || [],
        payouts: payouts.data || [],
        paid_orders: orders.data || [],
      });
    }

    if (action === 'admin-review') {
      if (!isAdmin) return out(req, { error: 'Admin access required.' }, 403);
      const kind = String(body.kind || '');
      const id = String(body.id || '');
      const decision = String(body.decision || '');
      const note = String(body.note || '').slice(0, 1000);

      if (kind === 'application') {
        if (!['approved', 'rejected'].includes(decision)) {
          return out(req, { error: 'Invalid decision.' }, 400);
        }
        const { data, error } = await db.rpc('chapter_co_review_seller_application', {
          p_application_id: id,
          p_decision: decision,
          p_admin_id: user.id,
          p_note: note,
        });
        if (error?.code === 'P0002') return out(req, { error: 'Application not found.' }, 404);
        if (error?.code === 'P0001') {
          return out(req, { error: 'Application has already been reviewed.' }, 409);
        }
        if (error) throw error;
        return out(req, {
          ok: true,
          application: data.application,
          already_reviewed: data.already_reviewed,
        });
      }

      if (kind === 'book') {
        if (!['published', 'rejected'].includes(decision)) {
          return out(req, { error: 'Invalid decision.' }, 400);
        }
        const { data, error } = await db
          .from('books')
          .update({
            status: decision,
            admin_note: note || null,
            published_at: decision === 'published' ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', id)
          .eq('status', 'pending_review')
          .select('id,status')
          .maybeSingle();
        if (error) throw error;
        if (!data) return out(req, { error: 'Book is no longer awaiting review.' }, 409);
        return out(req, { ok: true });
      }

      if (kind === 'payout') {
        if (!['processing', 'paid', 'rejected'].includes(decision)) {
          return out(req, { error: 'Invalid decision.' }, 400);
        }
        const paymentReference = String(body.payment_reference || '').trim();
        if (decision === 'paid' && paymentReference.length < 3) {
          return out(
            req,
            { error: 'Enter the bank transfer reference before marking this payout as paid.' },
            400,
          );
        }
        const { error } = await db
          .from('seller_payout_requests')
          .update({
            status: decision,
            admin_note: note || null,
            processed_by: user.id,
            processed_at: ['paid', 'rejected'].includes(decision) ? new Date().toISOString() : null,
            payment_reference: paymentReference || null,
          })
          .eq('id', id)
          .in('status', ['requested', 'processing']);
        if (error) throw error;
        return out(req, { ok: true });
      }
      return out(req, { error: 'Unknown review type.' }, 400);
    }

    return out(req, { error: 'Unknown action.' }, 400);
  } catch (error) {
    console.error('seller-portal', error);
    return out(req, { error: error instanceof Error ? error.message : 'Unexpected server error.' }, 500);
  }
});
