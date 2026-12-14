import { createClient } from 'npm:@supabase/supabase-js@2';

const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
const reply = (message: string, status = 200) =>
  new Response(message, { status, headers });

function hexToBytes(value: string) {
  if (!/^[\da-f]{128}$/i.test(value)) return null;
  return Uint8Array.from(value.match(/.{2}/g) || [], (part) => parseInt(part, 16));
}

async function verifySignature(raw: string, signature: string, secret: string) {
  const signatureBytes = hexToBytes(signature);
  if (!signatureBytes) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['verify'],
  );
  return crypto.subtle.verify(
    'HMAC',
    key,
    signatureBytes,
    new TextEncoder().encode(raw),
  );
}

function backendClient() {
  const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
  const key = secretKeys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const url = Deno.env.get('SUPABASE_URL');
  if (!key || !url) throw new Error('Backend not configured');
  return createClient(url, key, { auth: { persistSession: false } });
}

async function verifyTransaction(reference: string, paystackKey: string) {
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${paystackKey}` } },
  );
  const result = await response.json();
  if (
    !response.ok ||
    !result.status ||
    result.data?.status !== 'success' ||
    result.data?.reference !== reference
  ) {
    throw new Error('Payment not verified');
  }
  return result.data;
}

function isValidSellerId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function addOneMonth(date: Date) {
  const end = new Date(date);
  end.setMonth(end.getMonth() + 1);
  return end;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply('Method not allowed', 405);

  const raw = await req.text();
  try {
    const paystackKey = Deno.env.get('PAYSTACK_SECRET_KEY');
    const signature = req.headers.get('x-paystack-signature') || '';
    if (
      !paystackKey ||
      !signature ||
      !(await verifySignature(raw, signature, paystackKey))
    ) {
      return reply('Invalid signature', 401);
    }

    const event = JSON.parse(raw);
    const admin = backendClient();
    const payload = event.data || {};

    if (event.event === 'subscription.create') {
      const email = String(payload.customer?.email || '').toLowerCase();
      const code = String(payload.subscription_code || '');
      if (!email || !code) return reply('Subscription details missing', 400);

      const { data: profile, error: profileError } = await admin
        .from('profiles')
        .select('id,role')
        .ilike('email', email)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile || !['seller', 'admin'].includes(profile.role)) {
        return reply('Approved seller not found', 404);
      }
      const { data, error } = await admin
        .from('seller_subscriptions')
        .update({
          paystack_subscription_code: code,
          paystack_customer_code: payload.customer?.customer_code || null,
        })
        .eq('seller_id', profile.id)
        .select('seller_id')
        .maybeSingle();
      if (error) throw error;
      if (!data) return reply('Seller subscription not found', 404);
      return reply('Subscription recorded');
    }

    if (event.event === 'invoice.payment_success') {
      const code = String(payload.subscription?.subscription_code || payload.subscription_code || '');
      const invoiceCode = String(payload.invoice_code || payload.id || '');
      const reference = String(payload.reference || payload.transaction?.reference || '');
      if (!code || !invoiceCode) return reply('Subscription invoice details missing', 400);

      const { data: subscription, error: subscriptionError } = await admin
        .from('seller_subscriptions')
        .select('seller_id,status,current_period_end,paystack_customer_code,last_invoice_code,amount_kobo')
        .eq('paystack_subscription_code', code)
        .maybeSingle();
      if (subscriptionError) throw subscriptionError;
      if (!subscription) return reply('Subscription not found', 404);
      if (subscription.last_invoice_code === invoiceCode) {
        return reply('Subscription invoice already processed');
      }

      const { data: profile, error: profileError } = await admin
        .from('profiles')
        .select('id,email,role')
        .eq('id', subscription.seller_id)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile || !['seller', 'admin'].includes(profile.role)) {
        return reply('Approved seller not found', 404);
      }
      const customerEmail = String(payload.customer?.email || '').toLowerCase();
      const customerCode = String(payload.customer?.customer_code || '');
      if (
        (customerEmail && customerEmail !== String(profile.email || '').toLowerCase()) ||
        (subscription.paystack_customer_code &&
          customerCode &&
          subscription.paystack_customer_code !== customerCode)
      ) {
        return reply('Subscription customer mismatch', 400);
      }

      const amount = Number(payload.amount ?? payload.subscription?.amount);
      const currency = String(payload.currency || payload.transaction?.currency || '');
      if (amount !== Number(subscription.amount_kobo || 150000) || currency !== 'NGN') {
        return reply('Subscription payment mismatch', 400);
      }
      if (payload.paid === false || (payload.status && payload.status !== 'success')) {
        return reply('Subscription invoice is not paid', 400);
      }

      let verifiedTransaction: Record<string, unknown> | null = null;
      if (reference) {
        const transaction = await verifyTransaction(reference, paystackKey);
        verifiedTransaction = transaction;
        if (
          Number(transaction.amount) !== amount ||
          transaction.currency !== 'NGN' ||
          String((transaction.customer as { email?: string } | undefined)?.email || '')
            .toLowerCase() !== String(profile.email || '').toLowerCase()
        ) {
          return reply('Subscription transaction mismatch', 400);
        }
      } else if (payload.paid !== true && payload.status !== 'success') {
        return reply('Subscription invoice is not confirmed as paid', 400);
      }

      const periodStartValue =
        payload.period_start ||
        payload.paid_at ||
        verifiedTransaction?.paid_at ||
        verifiedTransaction?.transaction_date;
      const periodStart = new Date(String(periodStartValue || ''));
      if (!Number.isFinite(periodStart.getTime())) {
        return reply('Subscription payment date is missing', 400);
      }
      const nextPaymentValue = payload.next_payment_date || payload.period_end;
      const periodEnd = nextPaymentValue
        ? new Date(String(nextPaymentValue))
        : addOneMonth(periodStart);
      if (!Number.isFinite(periodEnd.getTime()) || periodEnd <= periodStart) {
        return reply('Subscription period is invalid', 400);
      }

      let update = admin
        .from('seller_subscriptions')
        .update({
          status: 'active',
          current_period_start: periodStart.toISOString(),
          current_period_end: periodEnd.toISOString(),
          last_payment_at: periodStart.toISOString(),
          last_payment_reference: reference || null,
          last_invoice_code: invoiceCode,
          updated_at: new Date().toISOString(),
        })
        .eq('seller_id', subscription.seller_id)
        .eq('paystack_subscription_code', code);
      if (subscription.current_period_end) {
        update = update.lt('current_period_end', periodEnd.toISOString());
      } else {
        update = update.is('current_period_end', null);
      }
      const { error: updateError } = await update.select('seller_id').maybeSingle();
      if (updateError) throw updateError;
      return reply('Subscription invoice recorded');
    }

    if (event.event === 'invoice.payment_failed') {
      const code = String(payload.subscription?.subscription_code || payload.subscription_code || '');
      if (!code) return reply('Subscription code missing', 400);
      const { error } = await admin
        .from('seller_subscriptions')
        .update({ status: 'past_due', updated_at: new Date().toISOString() })
        .eq('paystack_subscription_code', code);
      if (error) throw error;
      return reply('Subscription payment failure recorded');
    }

    if (event.event === 'subscription.disable') {
      const code = String(payload.subscription_code || '');
      if (!code) return reply('Subscription code missing', 400);
      const { error } = await admin
        .from('seller_subscriptions')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('paystack_subscription_code', code);
      if (error) throw error;
      return reply('Subscription cancellation recorded');
    }

    if (event.event === 'charge.failed') {
      const reference = String(payload.reference || '');
      if (!reference) return reply('Payment reference missing', 400);
      const { error } = await admin
        .from('seller_subscriptions')
        .update({ status: 'past_due', updated_at: new Date().toISOString() })
        .eq('paystack_reference', reference)
        .eq('status', 'pending');
      if (error) throw error;
      return reply('Failed subscription charge recorded');
    }

    if (event.event !== 'charge.success') return reply('Ignored');

    const reference = String(payload.reference || '');
    if (!reference) return reply('Missing reference', 400);
    const verified = await verifyTransaction(reference, paystackKey);
    const metadata = verified.metadata || {};

    if (metadata.type === 'seller_subscription') {
      const sellerId = String(metadata.seller_id || '');
      if (
        !isValidSellerId(sellerId) ||
        Number(verified.amount) !== 150000 ||
        verified.currency !== 'NGN'
      ) {
        return reply('Subscription payment mismatch', 400);
      }

      const { data: profile, error: profileError } = await admin
        .from('profiles')
        .select('id,email,role')
        .eq('id', sellerId)
        .maybeSingle();
      if (profileError) throw profileError;
      if (
        !profile ||
        !['seller', 'admin'].includes(profile.role) ||
        String(verified.customer?.email || '').toLowerCase() !==
          String(profile.email || '').toLowerCase()
      ) {
        return reply('Subscription customer mismatch', 400);
      }

      const { data: existing, error: existingError } = await admin
        .from('seller_subscriptions')
        .select('status,paystack_reference,last_payment_reference')
        .eq('seller_id', sellerId)
        .maybeSingle();
      if (existingError) throw existingError;
      if (
        existing?.last_payment_reference === reference &&
        existing.status === 'active'
      ) {
        return reply('Subscription payment already processed');
      }
      if (
        !existing ||
        existing.status !== 'pending' ||
        existing.paystack_reference !== reference
      ) {
        return reply('Subscription payment reference was not found', 409);
      }

      const paidAtValue = verified.paid_at || verified.transaction_date;
      const paidAt = new Date(String(paidAtValue || ''));
      if (!Number.isFinite(paidAt.getTime()) || paidAt.getTime() > Date.now() + 5 * 60 * 1000) {
        return reply('Subscription payment date is invalid', 400);
      }
      const periodEnd = addOneMonth(paidAt);
      const { data: updated, error: updateError } = await admin
        .from('seller_subscriptions')
        .update({
          status: 'active',
          current_period_start: paidAt.toISOString(),
          current_period_end: periodEnd.toISOString(),
          last_payment_at: paidAt.toISOString(),
          last_payment_reference: reference,
          paystack_customer_code: verified.customer?.customer_code || null,
          updated_at: new Date().toISOString(),
        })
        .eq('seller_id', sellerId)
        .eq('paystack_reference', reference)
        .eq('status', 'pending')
        .select('seller_id')
        .maybeSingle();
      if (updateError) throw updateError;
      if (!updated) {
        const { data: latest, error: latestError } = await admin
          .from('seller_subscriptions')
          .select('status,last_payment_reference')
          .eq('seller_id', sellerId)
          .maybeSingle();
        if (latestError) throw latestError;
        if (latest?.status === 'active' && latest.last_payment_reference === reference) {
          return reply('Subscription payment already processed');
        }
        return reply('Subscription payment could not be applied', 409);
      }
      return reply('Seller subscription activated');
    }

    const { data: cartOrder, error: cartOrderError } = await admin
      .from('cart_orders')
      .select('id,status,amount_kobo,buyer_email,currency')
      .eq('paystack_reference', reference)
      .maybeSingle();
    if (cartOrderError) throw cartOrderError;
    if (cartOrder) {
      if (String(metadata.cart_order_id || '') !== cartOrder.id) {
        return reply('Cart order reference mismatch', 400);
      }
      if (cartOrder.status === 'paid') return reply('Already processed');
      if (
        Number(verified.amount) !== Number(cartOrder.amount_kobo) ||
        verified.currency !== cartOrder.currency ||
        String(verified.customer?.email || '').toLowerCase() !== cartOrder.buyer_email.toLowerCase()
      ) {
        return reply('Payment details mismatch', 400);
      }

      const paidAt = new Date(String(verified.paid_at || verified.transaction_date || ''));
      if (!Number.isFinite(paidAt.getTime()) || paidAt.getTime() > Date.now() + 5 * 60 * 1000) {
        return reply('Payment date is invalid', 400);
      }
      const { data: paymentResult, error: paymentError } = await admin.rpc(
        'chapter_co_mark_cart_order_paid',
        {
          p_cart_order_id: cartOrder.id,
          p_reference: reference,
          p_amount_kobo: Number(verified.amount),
          p_transaction_id: String(verified.id),
          p_payment_channel: verified.channel || null,
          p_paid_at: paidAt.toISOString(),
        },
      );
      if (paymentError) throw paymentError;
      if (!paymentResult?.processed) return reply('Already processed');

      const { data: items, error: itemsError } = await admin
        .from('purchases')
        .select('books(title)')
        .eq('cart_order_id', cartOrder.id);
      if (itemsError) throw itemsError;
      const site = Deno.env.get('SITE_URL') || 'https://chapternco.vercel.app';
      const resend = Deno.env.get('RESEND_API_KEY');
      if (!resend) {
        console.error('Purchase confirmation email skipped: RESEND_API_KEY is not configured.');
      } else {
        const titles = (items || [])
          .map((item) => {
            const book = Array.isArray(item.books) ? item.books[0] : item.books;
            return String(book?.title || 'your book').replace(/[&<>"']/g, (char) => ({
              '&': '&amp;',
              '<': '&lt;',
              '>': '&gt;',
              '"': '&quot;',
              "'": '&#39;',
            })[char] || char);
          })
          .join(', ');
        const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#24352a"><h1>Thank you for your purchase.</h1><p>Your payment for <strong>${titles}</strong> was confirmed.</p><p>Create or sign in to your Chapter &amp; Co. account using <strong>${cartOrder.buyer_email}</strong>. After you verify this email address, your books will appear in your library.</p><p><a href="${site}/account?claim=1" style="background:#263c2d;color:white;padding:14px 20px;text-decoration:none;border-radius:6px">Claim your books</a></p><p>If you already have an account with this email, simply sign in.</p></div>`;
        const emailResponse = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${resend}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: Deno.env.get('EMAIL_FROM') || 'Chapter & Co. <purchases@chapterandco.com>',
            to: [cartOrder.buyer_email],
            subject: 'Your Chapter & Co. purchase is confirmed',
            html,
          }),
        });
        if (!emailResponse.ok) console.error('Purchase confirmation email failed', await emailResponse.text());
      }
      return reply('Cart payment recorded');
    }

    const { data: order, error: orderError } = await admin
      .from('purchases')
      .select('id,status,amount_kobo,buyer_email,book_id')
      .eq('paystack_reference', reference)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order) return reply('Order not found', 404);
    if (order.status === 'paid') return reply('Already processed');
    if (
      Number(verified.amount) !== Number(order.amount_kobo) ||
      verified.currency !== 'NGN' ||
      String(verified.customer?.email || '').toLowerCase() !== order.buyer_email.toLowerCase()
    ) {
      return reply('Payment details mismatch', 400);
    }

    const { data: paidOrder, error: purchaseError } = await admin
      .from('purchases')
      .update({
        status: 'paid',
        paid_at: new Date().toISOString(),
        paystack_transaction_id: String(verified.id),
        payment_channel: verified.channel || null,
      })
      .eq('id', order.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();
    if (purchaseError) throw purchaseError;
    if (!paidOrder) return reply('Already processed');

    const { data: book, error: bookError } = await admin
      .from('books')
      .select('title')
      .eq('id', order.book_id)
      .maybeSingle();
    if (bookError) throw bookError;
    const site = Deno.env.get('SITE_URL') || 'https://chapternco.vercel.app';
    const resend = Deno.env.get('RESEND_API_KEY');
    if (!resend) {
      console.error('Purchase confirmation email skipped: RESEND_API_KEY is not configured.');
    } else {
      const title = String(book?.title || 'your book').replace(/[<>]/g, '');
      const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#24352a"><h1>Thank you for your purchase.</h1><p>Your payment for <strong>${title}</strong> was confirmed.</p><p>Create or sign in to your Chapter &amp; Co. account using <strong>${order.buyer_email}</strong>. After you verify this email address, your book will appear in your library.</p><p><a href="${site}/account?claim=1" style="background:#263c2d;color:white;padding:14px 20px;text-decoration:none;border-radius:6px">Claim your book</a></p><p>If you already have an account with this email, simply sign in.</p></div>`;
      const emailResponse = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resend}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: Deno.env.get('EMAIL_FROM') || 'Chapter & Co. <purchases@chapterandco.com>',
          to: [order.buyer_email],
          subject: 'Your Chapter & Co. purchase is confirmed',
          html,
        }),
      });
      if (!emailResponse.ok) console.error('Purchase confirmation email failed', await emailResponse.text());
    }
    return reply('Payment recorded');
  } catch (error) {
    console.error('paystack-webhook error', error);
    return reply(error instanceof Error ? error.message : 'Webhook processing failed', 500);
  }
});
