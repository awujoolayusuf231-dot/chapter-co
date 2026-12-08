alter table public.seller_subscriptions
  add column if not exists last_payment_reference text,
  add column if not exists last_invoice_code text;

create or replace function public.chapter_co_review_seller_application(
  p_application_id uuid,
  p_decision text,
  p_admin_id uuid,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_application public.seller_applications%rowtype;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Invalid application decision' using errcode = '22023';
  end if;

  select *
    into v_application
    from public.seller_applications
   where id = p_application_id
   for update;

  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;

  if v_application.status::text = p_decision then
    if p_decision = 'approved' then
      update public.profiles
         set role = 'seller', updated_at = now()
       where id = v_application.seller_id;
      if not found then
        raise exception 'Applicant profile not found' using errcode = 'P0002';
      end if;
    end if;
    return jsonb_build_object(
      'application', to_jsonb(v_application),
      'already_reviewed', true
    );
  end if;

  if v_application.status <> 'pending' then
    raise exception 'Application has already been reviewed' using errcode = 'P0001';
  end if;

  if p_decision = 'approved' then
    update public.seller_applications
       set status = 'approved',
           admin_note = nullif(p_note, ''),
           reviewed_by = p_admin_id,
           reviewed_at = now(),
           updated_at = now()
     where id = p_application_id
     returning * into v_application;
  else
    update public.seller_applications
       set status = 'rejected',
           admin_note = nullif(p_note, ''),
           reviewed_by = p_admin_id,
           reviewed_at = now(),
           updated_at = now()
     where id = p_application_id
     returning * into v_application;
  end if;

  if p_decision = 'approved' then
    update public.profiles
       set role = 'seller', updated_at = now()
     where id = v_application.seller_id;
    if not found then
      raise exception 'Applicant profile not found' using errcode = 'P0002';
    end if;
  end if;

  return jsonb_build_object(
    'application', to_jsonb(v_application),
    'already_reviewed', false
  );
end;
$$;

revoke all on function public.chapter_co_review_seller_application(uuid, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.chapter_co_review_seller_application(uuid, text, uuid, text)
  to service_role;

create or replace function public.chapter_co_can_upload_books()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = auth.uid()
       and (
         p.role = 'admin'
         or (
           p.role = 'seller'
           and exists (
             select 1
               from public.seller_subscriptions s
              where s.seller_id = p.id
                and s.status = 'active'
                and s.current_period_end > now()
           )
         )
       )
  );
$$;

revoke all on function public.chapter_co_can_upload_books() from public, anon;
grant execute on function public.chapter_co_can_upload_books() to authenticated;

create or replace function public.chapter_co_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = auth.uid()
       and p.role = 'admin'
  );
$$;

revoke all on function public.chapter_co_is_admin() from public, anon;
grant execute on function public.chapter_co_is_admin() to authenticated;

alter table public.books enable row level security;

drop policy if exists chapter_co_books_insert_allow on public.books;
drop policy if exists chapter_co_books_insert_guard on public.books;
create policy chapter_co_books_insert_allow
  on public.books as permissive
  for insert to authenticated
  with check (
    public.chapter_co_can_upload_books()
    and (
      public.chapter_co_is_admin()
      or (seller_id = auth.uid() and status = 'pending_review')
    )
  );
create policy chapter_co_books_insert_guard
  on public.books as restrictive
  for insert to authenticated
  with check (
    public.chapter_co_can_upload_books()
    and (
      public.chapter_co_is_admin()
      or (seller_id = auth.uid() and status = 'pending_review')
    )
  );

notify pgrst, 'reload schema';
