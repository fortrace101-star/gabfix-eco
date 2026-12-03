-- L1 / D15 — private guest links and one-time guest feedback.
--
-- A staff-made booking can be shared with the customer without requiring the app.
-- The token is 32 random bytes (64 hex chars); only its SHA-256 hash is stored, so a
-- database read cannot produce a working link. Tokens expire after 30 days and the
-- page stops showing booking details then. Feedback is one row per booking, allowed
-- only once the job is completed, and is separate from `reviews` (which rates the
-- service/technician from a signed-in account).

create table public.guest_links (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  token_hash text not null unique,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  used_at timestamptz,
  revoked_at timestamptz
);

create index guest_links_expiry_idx on public.guest_links (expires_at);

create table public.booking_feedback (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  guest_link_id uuid references public.guest_links (id) on delete set null,
  customer_id uuid references public.profiles (id) on delete set null,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);

create index booking_feedback_created_idx on public.booking_feedback (created_at desc);
create index booking_feedback_customer_idx on public.booking_feedback (customer_id);

-- Only the desk reads these through RLS; the public page goes through the API with
-- the service role after the token is verified. No insert policy: the RPC below is
-- the only writer.
alter table public.guest_links enable row level security;
alter table public.booking_feedback enable row level security;

create policy "guest links desk read" on public.guest_links for select to authenticated
  using (public.is_desk());

create policy "guest feedback read own or desk" on public.booking_feedback for select to authenticated
  using (customer_id = public.my_profile_id() or public.is_desk());

create trigger booking_feedback_audit
  after insert or update or delete on public.booking_feedback
  for each row execute function public.audit_row();

-- Issuing a link ---------------------------------------------------------------
-- The API checks that the caller is desk staff before calling this with the service
-- role. Re-issuing rotates the token and extends the window; a submitted feedback
-- row is never reopened.

create or replace function public.guest_link_create(p_booking uuid, p_created_by uuid default null)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_token text;
  v_link public.guest_links;
  v_status public.booking_status;
begin
  select status into v_status from public.bookings where id = p_booking;
  if v_status is null then
    raise exception 'That booking was not found.' using errcode = 'GL001';
  end if;
  if v_status = 'cancelled' then
    raise exception 'A cancelled booking cannot be shared.' using errcode = 'GL006';
  end if;

  v_token := encode(gen_random_bytes(32), 'hex');

  insert into public.guest_links (booking_id, token_hash, created_by, expires_at)
  values (
    p_booking,
    encode(digest(v_token, 'sha256'), 'hex'),
    p_created_by,
    now() + interval '30 days'
  )
  on conflict (booking_id) do update
    set token_hash = excluded.token_hash,
        created_by = excluded.created_by,
        created_at = now(),
        expires_at = excluded.expires_at,
        revoked_at = null
  returning * into v_link;

  return jsonb_build_object(
    'token', v_token,
    'bookingId', p_booking,
    'createdAt', v_link.created_at,
    'expiresAt', v_link.expires_at
  );
end;
$$;

-- Reading a link -----------------------------------------------------------------
-- Returns the booking id and the state only; the API builds the guest-safe payload.
-- state: active | used (feedback received, details still visible) | expired | revoked.

create or replace function public.guest_link_lookup(p_token text)
returns jsonb
language plpgsql stable security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_link public.guest_links;
  v_feedback timestamptz;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then
    return null;
  end if;

  select * into v_link
  from public.guest_links
  where token_hash = encode(digest(p_token, 'sha256'), 'hex');

  if not found or v_link.revoked_at is not null then
    return null;
  end if;

  select created_at into v_feedback
  from public.booking_feedback
  where booking_id = v_link.booking_id;

  if v_link.expires_at <= now() then
    return jsonb_build_object('bookingId', v_link.booking_id, 'state', 'expired');
  end if;

  return jsonb_build_object(
    'bookingId', v_link.booking_id,
    'state', case when v_feedback is null then 'active' else 'used' end,
    'feedbackSubmittedAt', v_feedback,
    'expiresAt', v_link.expires_at
  );
end;
$$;

-- Feedback ------------------------------------------------------------------------

create or replace function public.guest_feedback_submit(
  p_token text,
  p_rating int,
  p_comment text default null
)
returns jsonb
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_link public.guest_links;
  v_status public.booking_status;
  v_comment text;
  v_customer uuid;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then
    raise exception 'This link is not valid.' using errcode = 'GL001';
  end if;

  select * into v_link
  from public.guest_links
  where token_hash = encode(digest(p_token, 'sha256'), 'hex');

  if not found then
    raise exception 'This link is not valid.' using errcode = 'GL001';
  end if;
  if v_link.revoked_at is not null or v_link.expires_at <= now() then
    raise exception 'This link has ended.' using errcode = 'GL002';
  end if;

  select status, customer_id into v_status, v_customer
  from public.bookings where id = v_link.booking_id;

  if v_status <> 'completed' then
    raise exception 'Feedback opens once the job is complete.' using errcode = 'GL004';
  end if;

  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'Choose a rating from 1 to 5.' using errcode = 'GL005';
  end if;

  v_comment := nullif(btrim(coalesce(p_comment, '')), '');
  if v_comment is not null and length(v_comment) > 2000 then
    raise exception 'Keep the comment under 2000 characters.' using errcode = 'GL005';
  end if;

  begin
    insert into public.booking_feedback (booking_id, guest_link_id, customer_id, rating, comment)
    values (v_link.booking_id, v_link.id, v_customer, p_rating, v_comment);
  exception when unique_violation then
    raise exception 'Feedback has already been received for this booking.' using errcode = 'GL003';
  end;

  update public.guest_links set used_at = now() where id = v_link.id;

  return jsonb_build_object('submittedAt', now());
end;
$$;

-- A deleted account takes its guest feedback words with it, the same way it blanks
-- `reviews.comment`. The rating stays so operations still see the job's score.
create or replace function public.blank_deleted_customer_feedback()
returns trigger
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
begin
  update public.booking_feedback bf
  set comment = null, customer_id = null
  from public.bookings b
  where bf.booking_id = b.id and b.customer_id = new.profile_id;
  return new;
end;
$$;

create trigger account_deletions_blank_feedback
  after insert on public.account_deletions
  for each row execute function public.blank_deleted_customer_feedback();

revoke all on function public.guest_link_create(uuid, uuid) from public;
revoke all on function public.guest_link_lookup(text) from public;
revoke all on function public.guest_feedback_submit(text, int, text) from public;
revoke all on function public.blank_deleted_customer_feedback() from public;

grant execute on function public.guest_link_create(uuid, uuid) to service_role;
grant execute on function public.guest_link_lookup(text) to service_role;
grant execute on function public.guest_feedback_submit(text, int, text) to service_role;

comment on table public.guest_links is 'Private per-booking guest tokens (SHA-256 hash only), 30-day window.';
comment on table public.booking_feedback is 'One guest star rating + optional comment per completed booking; separate from technician/service reviews.';
