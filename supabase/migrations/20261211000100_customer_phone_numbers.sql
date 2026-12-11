-- =============================================================================
-- H-Pharmacy Customer Inbox — Customer phone numbers
--
--   * private.customer_phones: at most one number per customer, given by the
--     customer in the Inbox. Not reachable through the Data API; removed with
--     the customer (ON DELETE CASCADE).
--   * Customer RPCs: get_my_phone / set_my_phone (own number only; the owner
--     comes from the session, never from the browser).
--   * Admin RPC: admin_list_customer_phones (private.is_admin() only).
--
-- Forward-only. Requires 20261125000100_web_push.sql (private.my_customer_id).
-- =============================================================================

create table private.customer_phones (
  customer_id uuid primary key references public.customers (id) on delete cascade,
  -- International format, e.g. +923001234567.
  phone       text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index customer_phones_recent_idx on private.customer_phones (updated_at desc);
revoke all on table private.customer_phones from public, anon, authenticated;
alter table private.customer_phones enable row level security;

-- -----------------------------------------------------------------------------
-- "0300 1234567", "3001234567", "923001234567", "0092 300..." -> +923001234567.
-- Pakistani landlines and international numbers (+ or 00) are accepted too.
-- Null when it is not a usable phone number.
-- -----------------------------------------------------------------------------
create or replace function private.normalize_phone(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  -- Arabic and Urdu digits; invisible direction marks copied from contacts.
  v text := translate(
    coalesce(p_phone, ''),
    E'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹ ‎‏‪‫‬‭‮⁦⁧⁨⁩',
    '01234567890123456789');
begin
  if char_length(v) > 40 or v ~ '[^0-9+()./[:space:]-]' then
    return null;
  end if;
  v := regexp_replace(v, '[^0-9+]', '', 'g');
  if v ~ '^00[1-9]' then
    v := '+' || substr(v, 3);
  elsif v ~ '^92[0-9]{9,11}$' then
    v := '+' || v;
  elsif v ~ '^0[1-9][0-9]{8,9}$' then
    v := '+92' || substr(v, 2);
  elsif v ~ '^3[0-9]{9}$' then
    v := '+92' || v;
  end if;
  -- "+92 0300..." is a common way to write it.
  v := regexp_replace(v, '^\+920', '+92');

  if v ~ '^\+92' then
    return case when v ~ '^\+92(3[0-9]{9}|[124-9][0-9]{8,9})$' then v end;
  end if;
  return case when v ~ '^\+[1-9][0-9]{7,14}$' then v end;
end;
$$;
revoke all on function private.normalize_phone(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Customer RPCs
-- -----------------------------------------------------------------------------
create or replace function public.get_my_phone()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.phone from private.customer_phones p
  where p.customer_id = private.my_customer_id();
$$;

-- Saves the caller's number and returns it in international format. The Inbox
-- requires a number, so it can be changed but not removed.
create or replace function public.set_my_phone(p_phone text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_customer uuid := private.my_customer_id();
  v_phone    text;
begin
  if v_customer is null then
    raise exception 'Open your chat first' using errcode = '42501';
  end if;

  v_phone := private.normalize_phone(p_phone);
  if v_phone is null then
    raise exception 'Invalid phone number' using errcode = '22023';
  end if;

  insert into private.customer_phones (customer_id, phone)
  values (v_customer, v_phone)
  on conflict (customer_id) do update
    set phone = excluded.phone, updated_at = now()
    where customer_phones.phone is distinct from excluded.phone;
  return v_phone;
end;
$$;

-- -----------------------------------------------------------------------------
-- Admin RPC: newest first; p_search matches the number, name or HP- reference
-- -----------------------------------------------------------------------------
create or replace function public.admin_list_customer_phones(
  p_search text default null,
  p_limit  integer default 50,
  p_offset integer default 0
)
returns table (
  customer_id     uuid,
  conversation_id uuid,
  public_ref      text,
  display_name    text,
  phone           text,
  updated_at      timestamptz,
  total           bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_text   text := lower(btrim(coalesce(p_search, '')));
  -- Only a search that looks like a number is matched against numbers;
  -- a leading 0 is dropped so 0300... finds +92300...
  v_digits text := case when v_text ~ '^[0-9+() -]+$'
                        then ltrim(regexp_replace(v_text, '[^0-9]', '', 'g'), '0') else '' end;
begin
  if not private.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  return query
  select p.customer_id, c.id, cu.public_ref, cu.display_name, p.phone, p.updated_at,
         count(*) over ()
  from private.customer_phones p
  join public.customers cu on cu.id = p.customer_id
  left join public.conversations c on c.customer_id = cu.id
  where v_text = ''
     or position(v_text in lower(cu.public_ref)) > 0
     or position(v_text in lower(coalesce(cu.display_name, ''))) > 0
     or (v_digits <> '' and position(v_digits in p.phone) > 0)
  order by p.updated_at desc, p.customer_id
  limit greatest(1, least(coalesce(p_limit, 50), 200))
  offset greatest(0, coalesce(p_offset, 0));
end;
$$;

revoke all on function public.get_my_phone() from public, anon, authenticated;
revoke all on function public.set_my_phone(text) from public, anon, authenticated;
revoke all on function public.admin_list_customer_phones(text, integer, integer) from public, anon, authenticated;
grant execute on function public.get_my_phone() to authenticated;
grant execute on function public.set_my_phone(text) to authenticated;
grant execute on function public.admin_list_customer_phones(text, integer, integer) to authenticated;

notify pgrst, 'reload schema';
