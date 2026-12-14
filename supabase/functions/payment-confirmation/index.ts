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
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
  const key = keys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const url = Deno.env.get('SUPABASE_URL');
  if (!key || !url) throw new Error('Payment confirmation service is not configured.');
  return createClient(url, key, { auth: { persistSession: false } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);

  try {
    const body = await req.json();
    const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
    if (!/^CC-[0-9A-F]{32}$/i.test(reference)) {
      return reply({ error: 'A valid payment reference is required.' }, 400);
    }

    const admin = getAdminClient();
    const { data: cartOrder, error: cartError } = await admin
      .from('cart_orders')
      .select('id,status,amount_kobo,currency,paystack_reference')
      .eq('paystack_reference', reference)
      .maybeSingle();
    if (cartError) throw cartError;
    if (cartOrder) {
      if (cartOrder.status !== 'paid') return reply({ status: cartOrder.status });
      const { data: rows, error: itemsError } = await admin
        .from('purchases')
        .select('book_id,amount_kobo,books(title)')
        .eq('cart_order_id', cartOrder.id)
        .eq('status', 'paid');
      if (itemsError) throw itemsError;
      if (!rows?.length) throw new Error('Paid cart has no paid book items.');
      return reply({
        status: 'paid',
        order_id: cartOrder.id,
        amount_kobo: Number(cartOrder.amount_kobo),
        currency: cartOrder.currency,
        items: rows.map((row) => {
          const book = Array.isArray(row.books) ? row.books[0] : row.books;
          return {
            id: row.book_id,
            title: String(book?.title || 'Chapter & Co. book'),
            amount_kobo: Number(row.amount_kobo),
          };
        }),
      });
    }

    const { data: purchase, error: purchaseError } = await admin
      .from('purchases')
      .select('id,status,amount_kobo,currency,book_id,books(title)')
      .eq('paystack_reference', reference)
      .maybeSingle();
    if (purchaseError) throw purchaseError;
    if (!purchase) return reply({ error: 'Payment order was not found.' }, 404);
    if (purchase.status !== 'paid') return reply({ status: purchase.status });

    const book = Array.isArray(purchase.books) ? purchase.books[0] : purchase.books;
    return reply({
      status: 'paid',
      order_id: purchase.id,
      amount_kobo: Number(purchase.amount_kobo),
      currency: purchase.currency,
      items: [{
        id: purchase.book_id,
        title: String(book?.title || 'Chapter & Co. book'),
        amount_kobo: Number(purchase.amount_kobo),
      }],
    });
  } catch (error) {
    console.error('payment-confirmation error', error);
    return reply({ error: 'Could not confirm payment status. Please try again.' }, 500);
  }
});
