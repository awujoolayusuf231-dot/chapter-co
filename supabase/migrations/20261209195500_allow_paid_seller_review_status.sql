create or replace function public.chapter_co_purchase_review_status(p_purchase_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_buyer_id uuid;
  v_seller_id uuid;
  v_reviewer_role text;
  v_reviewee_id uuid;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to check review status' using errcode = '42501';
  end if;

  select p.buyer_id, b.seller_id
    into v_buyer_id, v_seller_id
    from public.purchases p
    join public.books b on b.id = p.book_id
   where p.id = p_purchase_id
     and p.status::text = 'paid';

  if not found or v_buyer_id is null or v_seller_id is null then
    raise exception 'A valid paid purchase is required' using errcode = '42501';
  end if;

  if auth.uid() = v_buyer_id then
    v_reviewer_role := 'buyer';
    v_reviewee_id := v_seller_id;
  elsif auth.uid() = v_seller_id then
    v_reviewer_role := 'seller';
    v_reviewee_id := v_buyer_id;
  else
    raise exception 'Only a participant in this paid purchase can check review status'
      using errcode = '42501';
  end if;

  if v_reviewee_id = auth.uid() then
    raise exception 'You cannot review yourself' using errcode = '42501';
  end if;

  select r.status::text
    into v_status
    from public.marketplace_reviews r
   where r.purchase_id = p_purchase_id
     and r.reviewer_id = auth.uid()
     and r.reviewer_role::text = v_reviewer_role
     and r.reviewee_id = v_reviewee_id
   limit 1;

  return coalesce(v_status, 'not_submitted');
end;
$$;
