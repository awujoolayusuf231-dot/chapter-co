import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

function getAdminClient() {
  const paystackKey = Deno.env.get('PAYSTACK_SECRET_KEY');
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
  const adminKey = keys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const url = Deno.env.get('SUPABASE_URL');
  if (!paystackKey || !adminKey || !url) {
    throw new Error('Payment service is not configured yet.');
  }
  return { admin: createClient(url, adminKey, { auth: { persistSession: false } }), paystackKey };
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validBookId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

async function initializePaystack(
  paystackKey: string,
  email: string,
  amount: number,
  currency: string,
  reference: string,
  metadata: Record<string, unknown>,
  sellerSubaccount?: string | null,
  platformFee?: number,
) {
  const origin = (Deno.env.get('SITE_URL') || 'https://chapternco.vercel.app').replace(/\/+$/, '');
  const callback = `${origin}/payment/success`;
  const body: Record<string, unknown> = {
    email,
    amount,
    currency,
    reference,
    callback_url: callback,
    metadata,
  };
  if (sellerSubaccount) {
    body.subaccount = sellerSubaccount;
    body.transaction_charge = platformFee;
    body.bearer = 'account';
  }

  const response = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: { Authorization: `Bearer ${paystackKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || !result.status || !result.data?.authorization_url) {
    throw new Error(result.message || 'Paystack could not initialize this payment.');
  }
  return String(result.data.authorization_url);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);

  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    if (!validEmail(email)) return reply({ error: 'Enter a valid email address.' }, 400);
    const { admin, paystackKey } = getAdminClient();

    if (Array.isArray(body.book_ids)) {
      const requestedIds: unknown[] = body.book_ids;
      if (
        requestedIds.length < 1 ||
        requestedIds.length > 20 ||
        !requestedIds.every(validBookId) ||
        new Set(requestedIds).size !== requestedIds.length
      ) {
        return reply({ error: 'Select between 1 and 20 distinct valid books.' }, 400);
      }

      const { data: books, error: booksError } = await admin
        .from('books')
        .select('id,title,price_kobo,currency,seller_id,status')
        .in('id', requestedIds)
        .eq('status', 'published');
      if (booksError) throw booksError;
      if (!books || books.length !== requestedIds.length) {
        return reply({ error: 'One or more books are no longer available.' }, 404);
      }
      const sellerId = books[0].seller_id;
      const currency = books[0].currency || 'NGN';
      if (
        !sellerId ||
        currency !== 'NGN' ||
        books.some((book) => book.seller_id !== sellerId || (book.currency || 'NGN') !== currency)
      ) {
        return reply({ error: 'A cart checkout can include books from one seller and one currency only.' }, 400);
      }

      const pricedBooks = books.map((book) => {
        const amount = Number(book.price_kobo);
        if (!Number.isSafeInteger(amount) || amount < 100) {
          throw new Error(`Book ${book.id} has an invalid price.`);
        }
        const platformFee = Math.floor(amount * 0.1);
        return { ...book, amount, platformFee, sellerNet: amount - platformFee };
      });
      const amount = pricedBooks.reduce((sum, book) => sum + book.amount, 0);
      const platformFee = pricedBooks.reduce((sum, book) => sum + book.platformFee, 0);
      if (!Number.isSafeInteger(amount) || amount <= 0) {
        return reply({ error: 'The cart total is invalid.' }, 400);
      }

      const reference = `CC-${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`;
      const { data: cartOrder, error: cartError } = await admin
        .from('cart_orders')
        .insert({
          seller_id: sellerId,
          buyer_email: email,
          amount_kobo: amount,
          currency,
          status: 'pending',
          paystack_reference: reference,
        })
        .select('id')
        .single();
      if (cartError || !cartOrder) {
        console.error('Could not create cart order:', cartError);
        return reply({ error: 'Could not create your order. Please try again.' }, 500);
      }

      const { error: purchasesError } = await admin.from('purchases').insert(
        pricedBooks.map((book) => ({
          book_id: book.id,
          buyer_email: email,
          amount_kobo: book.amount,
          currency,
          status: 'pending',
          paystack_reference: null,
          cart_order_id: cartOrder.id,
          platform_fee_kobo: book.platformFee,
          seller_net_kobo: book.sellerNet,
          seller_settlement_mode: 'manual',
        })),
      );
      if (purchasesError) {
        console.error('Could not create cart purchase items:', purchasesError);
        await admin.from('cart_orders').delete().eq('id', cartOrder.id);
        return reply({ error: 'Could not prepare your order. Please try again.' }, 500);
      }

      const { data: seller, error: sellerError } = await admin
        .from('profiles')
        .select('paystack_subaccount_code')
        .eq('id', sellerId)
        .maybeSingle();
      if (sellerError) throw sellerError;
      const settlementMode = seller?.paystack_subaccount_code ? 'paystack_subaccount' : 'manual';
      const { error: settlementError } = await admin
        .from('purchases')
        .update({ seller_settlement_mode: settlementMode })
        .eq('cart_order_id', cartOrder.id);
      if (settlementError) throw settlementError;

      try {
        const authorizationUrl = await initializePaystack(
          paystackKey,
          email,
          amount,
          currency,
          reference,
          { type: 'cart_order', cart_order_id: cartOrder.id },
          seller?.paystack_subaccount_code,
          platformFee,
        );
        return reply({
          authorization_url: authorizationUrl,
          reference,
          order_id: cartOrder.id,
          amount_kobo: amount,
          items: pricedBooks.map((book) => ({
            id: book.id,
            title: book.title,
            amount_kobo: book.amount,
          })),
        });
      } catch (error) {
        console.error('Could not initialize cart payment:', error);
        await admin.from('cart_orders').update({ status: 'failed' }).eq('id', cartOrder.id);
        await admin.from('purchases').update({ status: 'failed' }).eq('cart_order_id', cartOrder.id);
        throw error;
      }
    }

    const bookId = body.book_id;
    if (!validBookId(bookId)) {
      return reply({ error: 'Select a valid book.' }, 400);
    }
    const { data: book, error: bookError } = await admin
      .from('books')
      .select('id,title,price_kobo,currency,seller_id,status')
      .eq('id', bookId)
      .eq('status', 'published')
      .maybeSingle();
    if (bookError) throw bookError;
    if (!book) return reply({ error: 'This book is not currently available.' }, 404);

    const amount = Number(book.price_kobo);
    if (!Number.isSafeInteger(amount) || amount < 100 || (book.currency && book.currency !== 'NGN')) {
      return reply({ error: 'This book has an invalid price or currency.' }, 400);
    }
    const platformFee = Math.floor(amount * 0.1);
    const sellerNet = amount - platformFee;
    const reference = `CC-${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`;
    const { data: purchase, error: insertError } = await admin
      .from('purchases')
      .insert({
        book_id: book.id,
        buyer_email: email,
        amount_kobo: amount,
        currency: book.currency || 'NGN',
        status: 'pending',
        paystack_reference: reference,
        platform_fee_kobo: platformFee,
        seller_net_kobo: sellerNet,
        seller_settlement_mode: 'manual',
      })
      .select('id')
      .single();
    if (insertError || !purchase) {
      console.error('Could not create purchase:', insertError);
      return reply({ error: 'Could not create your order. Please try again.' }, 500);
    }

    const { data: seller, error: sellerError } = await admin
      .from('profiles')
      .select('paystack_subaccount_code')
      .eq('id', book.seller_id)
      .maybeSingle();
    if (sellerError) throw sellerError;
    const settlementMode = seller?.paystack_subaccount_code ? 'paystack_subaccount' : 'manual';
    const { error: settlementError } = await admin
      .from('purchases')
      .update({ seller_settlement_mode: settlementMode })
      .eq('id', purchase.id);
    if (settlementError) throw settlementError;

    try {
      const authorizationUrl = await initializePaystack(
        paystackKey,
        email,
        amount,
        book.currency || 'NGN',
        reference,
        {
          purchase_id: purchase.id,
          book_id: book.id,
          platform_fee_kobo: platformFee,
          seller_net_kobo: sellerNet,
        },
        seller?.paystack_subaccount_code,
        platformFee,
      );
      return reply({
        authorization_url: authorizationUrl,
        reference,
        order_id: purchase.id,
        amount_kobo: amount,
        items: [{ id: book.id, title: book.title, amount_kobo: amount }],
      });
    } catch (error) {
      console.error('Could not initialize single-book payment:', error);
      await admin.from('purchases').update({ status: 'failed' }).eq('id', purchase.id);
      throw error;
    }
  } catch (error) {
    console.error('initialize-payment error', error);
    return reply({
      error: error instanceof Error ? error.message : 'Unexpected payment error. Please try again.',
    }, 500);
  }
});
