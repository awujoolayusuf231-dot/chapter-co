create or replace function public.chapter_co_submit_marketplace_review(
  p_purchase_id uuid,
  p_rating integer,
  p_review_text text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_buyer_id uuid;
  v_seller_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to submit a review' using errcode = '42501';
  end if;
  if p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5' using errcode = '22023';
  end if;
  if p_review_text is null
     or length(btrim(p_review_text)) < 10
     or length(btrim(p_review_text)) > 2000 then
    raise exception 'Review must contain between 10 and 2000 characters' using errcode = '22023';
  end if;

  select p.buyer_id, b.seller_id
    into v_buyer_id, v_seller_id
    from public.purchases p
    join public.books b on b.id = p.book_id
   where p.id = p_purchase_id
     and p.status::text = 'paid'
   for update of p;

  if not found or v_buyer_id is distinct from auth.uid() then
    raise exception 'A paid purchase belonging to your account is required' using errcode = '42501';
  end if;
  if v_seller_id is null or v_seller_id = auth.uid() then
    raise exception 'You cannot review this purchase' using errcode = '42501';
  end if;
  if exists (
    select 1
      from public.marketplace_reviews r
     where r.purchase_id = p_purchase_id
       and r.reviewer_id = auth.uid()
       and r.reviewer_role::text = 'buyer'
  ) then
    raise exception 'A review has already been submitted for this purchase' using errcode = '23505';
  end if;

  insert into public.marketplace_reviews (
    purchase_id,
    reviewer_id,
    reviewee_id,
    reviewer_role,
    rating,
    review_text,
    status,
    created_at,
    updated_at
  ) values (
    p_purchase_id,
    auth.uid(),
    v_seller_id,
    'buyer',
    p_rating,
    btrim(p_review_text),
    'pending',
    now(),
    now()
  );
end;
$$;

create or replace function public.chapter_co_purchase_review_status(p_purchase_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
begin
  if auth.uid() is null or not exists (
    select 1
      from public.purchases p
     where p.id = p_purchase_id
       and p.buyer_id = auth.uid()
       and p.status::text = 'paid'
  ) then
    raise exception 'A paid purchase belonging to your account is required' using errcode = '42501';
  end if;

  select r.status::text
    into v_status
    from public.marketplace_reviews r
   where r.purchase_id = p_purchase_id
     and r.reviewer_id = auth.uid()
     and r.reviewer_role::text = 'buyer'
   limit 1;

  return coalesce(v_status, 'not_submitted');
end;
$$;

create or replace function public.chapter_co_list_book_reviews(p_book_id uuid)
returns table (
  id uuid,
  rating integer,
  review_text text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.id,
         r.rating::integer,
         r.review_text::text,
         r.created_at::timestamptz
    from public.marketplace_reviews r
    join public.purchases p on p.id = r.purchase_id
    join public.books b on b.id = p.book_id and b.seller_id = r.reviewee_id
   where b.id = p_book_id
     and b.status::text = 'published'
     and r.reviewer_role::text = 'buyer'
     and r.status::text = 'approved'
   order by r.created_at desc
   limit 50;
$$;

create or replace function public.chapter_co_list_pending_marketplace_reviews()
returns table (
  review_id uuid,
  book_id uuid,
  book_title text,
  author_name text,
  rating integer,
  review_text text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role::text = 'admin'
  ) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  return query
  select r.id,
         b.id,
         b.title::text,
         b.author_name::text,
         r.rating::integer,
         r.review_text::text,
         r.created_at::timestamptz
    from public.marketplace_reviews r
    join public.purchases p on p.id = r.purchase_id
    join public.books b on b.id = p.book_id and b.seller_id = r.reviewee_id
   where r.reviewer_role::text = 'buyer'
     and r.status::text = 'pending'
   order by r.created_at asc;
end;
$$;

create or replace function public.chapter_co_moderate_marketplace_review(
  p_review_id uuid,
  p_decision text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role::text = 'admin'
  ) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Invalid review decision' using errcode = '22023';
  end if;

  update public.marketplace_reviews
     set status = p_decision,
         updated_at = now()
   where id = p_review_id
     and status::text = 'pending'
     and reviewer_role::text = 'buyer';

  if not found then
    raise exception 'Review is no longer awaiting moderation' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.chapter_co_submit_marketplace_review(uuid, integer, text)
  from public, anon;
revoke all on function public.chapter_co_purchase_review_status(uuid)
  from public, anon;
revoke all on function public.chapter_co_list_book_reviews(uuid)
  from public, anon;
revoke all on function public.chapter_co_list_pending_marketplace_reviews()
  from public, anon;
revoke all on function public.chapter_co_moderate_marketplace_review(uuid, text)
  from public, anon;

grant execute on function public.chapter_co_submit_marketplace_review(uuid, integer, text)
  to authenticated;
grant execute on function public.chapter_co_purchase_review_status(uuid)
  to authenticated;
grant execute on function public.chapter_co_list_book_reviews(uuid)
  to anon, authenticated;
grant execute on function public.chapter_co_list_pending_marketplace_reviews()
  to authenticated;
grant execute on function public.chapter_co_moderate_marketplace_review(uuid, text)
  to authenticated;

revoke all on table public.marketplace_reviews from anon, authenticated;

notify pgrst, 'reload schema';
