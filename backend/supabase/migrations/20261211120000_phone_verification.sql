-- Number verification: one verified account number per person, any number of
-- unverified payment numbers. See "Number verfication.md" §4.
--
-- Rules this migration puts in the database (the API cannot be trusted to be the
-- only writer):
--   * profiles.phone_verified_at is the single source of truth. null = unverified.
--   * Only *verified* numbers are unique, so an unverified claim (typed at sign-up)
--     can no longer squat a number the real owner is trying to verify.
--   * A signed-in user can no longer write profiles.phone directly.
--   * OTP codes carry the purpose (and profile) they were issued for.
--   * Password resets / number-change proofs use short-lived single-use tickets.

-- 1. Verified flag ---------------------------------------------------------
alter table public.profiles
  add column if not exists phone_verified_at timestamptz;

alter table public.profiles
  add constraint profiles_verified_needs_phone
  check (phone_verified_at is null or phone is not null);

comment on column public.profiles.phone_verified_at is
  'When the account owner proved this number by SMS. null means unverified; unverified numbers never receive recovery or sign-in codes.';

-- 2. Uniqueness only for verified numbers ----------------------------------
-- `phone text unique` created profiles_phone_key; look it up rather than assume.
do $$
declare
  constraint_name text;
begin
  select conname into constraint_name
    from pg_constraint
   where conrelid = 'public.profiles'::regclass
     and contype = 'u'
     and conname = 'profiles_phone_key';
  if constraint_name is not null then
    execute format('alter table public.profiles drop constraint %I', constraint_name);
  end if;
end;
$$;

create unique index if not exists profiles_phone_verified_uidx
  on public.profiles (phone) where phone_verified_at is not null;

create index if not exists profiles_phone_idx on public.profiles (phone);

-- 3. Backfill --------------------------------------------------------------
-- Staff proved their number with the sign-up OTP before the profile existed.
-- Customers stay unverified on purpose: nothing recorded that they proved it.
update public.profiles
   set phone_verified_at = coalesce(created_at, now())
 where phone is not null
   and phone_verified_at is null
   and role <> 'customer'
   and auth_user_id is not null;

-- 4. Protect the columns from direct writes --------------------------------
create or replace function public.guard_profile_phone()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- service role (the API) and the SQL editor have no JWT.
  if auth.uid() is null then
    return new;
  end if;
  if new.phone is distinct from old.phone
     or new.phone_verified_at is distinct from old.phone_verified_at then
    raise exception 'phone can only be changed through the verification API'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_phone on public.profiles;
create trigger profiles_guard_phone
  before update on public.profiles
  for each row execute function public.guard_profile_phone();

-- 5. OTP codes know what they are for --------------------------------------
alter table public.phone_otp_codes
  add column if not exists purpose text not null default 'login'
    check (purpose in ('login', 'verify_phone', 'change_phone_proof', 'recover')),
  add column if not exists profile_id uuid references public.profiles (id) on delete cascade;

create index if not exists phone_otp_codes_purpose_idx
  on public.phone_otp_codes (phone, purpose, created_at desc);

-- 6. Short-lived single-use tickets (password reset, phone-change proof) ---
create table if not exists public.auth_tickets (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('password_reset', 'phone_change')),
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists auth_tickets_profile_idx
  on public.auth_tickets (profile_id, kind, created_at desc);

alter table public.auth_tickets enable row level security;
revoke all on public.auth_tickets from public, anon, authenticated;
grant select, insert, update, delete on public.auth_tickets to service_role;

comment on table public.auth_tickets is
  'Single-use proofs: password resets and verified-number changes. Only the hash is stored.';

-- 7. Audit trail for number changes ---------------------------------------
create table if not exists public.phone_events (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  event       text not null check (event in
                ('verified', 'changed', 'cleared', 'recovery_requested', 'recovery_completed')),
  phone_last4 text check (phone_last4 ~ '^[0-9]{4}$'),
  created_at  timestamptz not null default now()
);

create index if not exists phone_events_profile_idx
  on public.phone_events (profile_id, created_at desc);

alter table public.phone_events enable row level security;
revoke all on public.phone_events from public, anon, authenticated;
grant select, insert on public.phone_events to service_role;

comment on table public.phone_events is
  'Audit trail for verified-number events. Never stores a full number.';

-- 8. Let the SMS ledger record the new purposes ---------------------------
alter table public.sms_events drop constraint if exists sms_events_purpose_check;
alter table public.sms_events add constraint sms_events_purpose_check check (purpose in (
  'customer_otp',
  'customer_phone',
  'staff_login',
  'staff_signup',
  'staff_recover',
  'staff_resend',
  'customer_phone_verify',
  'customer_phone_change',
  'customer_recover',
  'customer_security_notice',
  'staff_phone_setup'
));

-- 9. Atomic "this person owns this number" --------------------------------
-- Whoever can receive the SMS owns the number: unverified claims by others lose
-- their claim (but keep their profile and history). A *verified* holder is not
-- touched, so the following update fails on the unique index (23505) and the API
-- answers phone_in_use.
create or replace function public.claim_verified_phone(p_profile uuid, p_phone text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.profiles
     set phone = null
   where phone = p_phone
     and id <> p_profile
     and phone_verified_at is null
     and auth_user_id is not null;

  update public.profiles
     set phone = p_phone,
         phone_verified_at = now()
   where id = p_profile;
end;
$$;

revoke all on function public.claim_verified_phone(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_verified_phone(uuid, text) to service_role;
