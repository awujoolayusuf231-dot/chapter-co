create table if not exists public.cart_orders (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id),
  buyer_email text not null,
  amount_kobo bigint not null check (amount_kobo > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  paystack_reference text not null unique,
  paystack_transaction_id text unique,
  payment_channel text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.cart_orders enable row level security;
revoke all on public.cart_orders from public, anon, authenticated;
grant all on public.cart_orders to service_role;

alter table public.purchases
  alter column paystack_reference drop not null,
  add column if not exists cart_order_id uuid references public.cart_orders(id);

create index if not exists purchases_cart_order_id_idx
  on public.purchases(cart_order_id)
  where cart_order_id is not null;

create or replace function public.chapter_co_mark_cart_order_paid(
  p_cart_order_id uuid,
  p_reference text,
  p_amount_kobo bigint,
  p_transaction_id text,
  p_payment_channel text,
  p_paid_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.cart_orders%rowtype;
  v_item_count integer;
  v_item_total bigint;
begin
  select *
    into v_order
    from public.cart_orders
   where id = p_cart_order_id
     and paystack_reference = p_reference
   for update;

  if not found then
    raise exception 'Cart order not found' using errcode = 'P0002';
  end if;

  if v_order.status = 'paid' then
    return jsonb_build_object('processed', false, 'already_paid', true);
  end if;

  if v_order.status <> 'pending'
     or v_order.amount_kobo <> p_amount_kobo
     or p_transaction_id is null
     or p_paid_at is null then
    raise exception 'Cart payment does not match the pending order' using errcode = '22023';
  end if;

  select count(*)::integer, coalesce(sum(amount_kobo), 0)::bigint
    into v_item_count, v_item_total
    from public.purchases
   where cart_order_id = p_cart_order_id
     and status::text = 'pending';

  if v_item_count = 0 or v_item_total <> v_order.amount_kobo then
    raise exception 'Cart order items do not match the order total' using errcode = '22023';
  end if;

  update public.purchases
     set status = 'paid',
         paid_at = p_paid_at,
         payment_channel = p_payment_channel
   where cart_order_id = p_cart_order_id
     and status::text = 'pending';

  update public.cart_orders
     set status = 'paid',
         paystack_transaction_id = p_transaction_id,
         payment_channel = p_payment_channel,
         paid_at = p_paid_at
   where id = p_cart_order_id
     and status = 'pending';

  return jsonb_build_object('processed', true, 'already_paid', false);
end;
$$;

revoke all on function public.chapter_co_mark_cart_order_paid(uuid, text, bigint, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.chapter_co_mark_cart_order_paid(uuid, text, bigint, text, text, timestamptz)
  to service_role;

notify pgrst, 'reload schema';
