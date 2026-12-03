-- Staff access codes, challenges, credentials and auth-attempt log.
-- Only the edge function (service role) touches these tables. RLS is on with no
-- policies; all privileges are revoked from anon and authenticated (guide §4 Phase 1,
-- Auth_Security rule R9, Auth_API_Reference §1).
--
-- Pepper note: STAFF_CODE_PEPPER is optional; when unset the service key is the
-- pepper. The edge function decides which pepper to use at runtime. This migration
-- does not store the pepper.

begin;

create table public.staff_access_codes (
  id uuid primary key default gen_random_uuid(),

  -- The code itself is never stored. The hash is SHA-256(pepper + ':staff-code:' + code).
  code_hash text not null unique,

  -- Hint shown in the console: last 4 characters of the plain code.
  code_hint text not null,

  -- invite | recovery
  kind text not null check (kind in ('invite', 'recovery')),

  -- Role the code carries. Invite codes may not be for customer or admin.
  role public.app_role not null,
  constraint staff_access_codes_invite_role_check
    check (kind <> 'invite' or role not in ('customer', 'admin')),

  -- Recovery codes must target a specific profile.
  constraint staff_access_codes_recovery_target_check
    check (kind <> 'recovery' or target_profile_id is not null),

  -- Recovery codes target a specific profile; invite codes do not.
  target_profile_id uuid references public.profiles (id) on delete cascade,

  -- Human-readable invitee name (optional, trimmed, <= 80 chars at issue time).
  invitee_name text,

  -- If present, the sign-up must use this exact phone (D25). Stored as 07XXXXXXXX.
  invitee_phone text check (invitee_phone is null or invitee_phone ~ '^07[0-9]{8}$'),

  -- Owner who issued the code (service role writes this).
  created_by uuid not null references public.profiles (id),

  created_at timestamptz not null default now(),

  -- Invite default 168 h (7 days), max 720 h (30 days). Recovery default 24 h, max 72 h.
  expires_at timestamptz not null,

  -- When the code was redeemed.
  consumed_at timestamptz,
  consumed_by uuid references public.profiles (id),

  -- When an owner revoked an unconsumed code.
  revoked_at timestamptz
);

create table public.staff_challenges (
  id uuid primary key default gen_random_uuid(),

  -- signup | login | recover
  purpose text not null check (purpose in ('signup', 'login', 'recover')),

  -- admin | erp
  surface text not null check (surface in ('admin', 'erp')),

  -- Phone the OTP was sent to. In recovery/login this is the phone on the profile;
  -- in sign-up it is the phone validated at start.
  phone text not null check (phone ~ '^07[0-9]{8}$'),

  -- SHA-256(pepper + ':staff-otp:' + challengeId + ':' + otp)
  otp_hash text not null,

  attempts integer not null default 0,

  -- The profile the challenge is for (null for a start that has not yet created one).
  profile_id uuid references public.profiles (id) on delete cascade,

  -- The access/recovery code that led to this challenge, if any.
  code_id uuid references public.staff_access_codes (id) on delete cascade,

  -- True when the challenge was started with the master code.
  master boolean not null default false,

  -- Arbitrary JSON payload from the start phase (fullName, email, role, passwordHash, etc.).
  payload jsonb,

  expires_at timestamptz not null,
  last_sent_at timestamptz,
  consumed_at timestamptz
);

create table public.staff_credentials (
  profile_id uuid primary key references public.profiles (id) on delete cascade,

  -- PBKDF2-SHA256, 210,000 iterations, 16-byte salt, stored as pbkdf2$iter$salt$hash.
  password_hash text not null,
  updated_at timestamptz not null default now()
);

create table public.staff_auth_attempts (
  id uuid primary key default gen_random_uuid(),
  bucket text not null,
  created_at timestamptz not null default now()
);

create index staff_auth_attempts_lookup_idx
  on public.staff_auth_attempts (bucket, created_at desc);

comment on table public.staff_access_codes is 'Staff access and recovery codes. Service role only; never readable by clients.';
comment on table public.staff_challenges is 'Pending sign-up / sign-in / recovery challenges waiting for an OTP. Service role only.';
comment on table public.staff_credentials is 'PBKDF2 hashes of staff passwords. Service role only.';
comment on table public.staff_auth_attempts is 'Rate-limit buckets for staff auth endpoints. Short-lived; self-prunes at the application layer.';

alter table public.staff_access_codes enable row level security;
alter table public.staff_challenges enable row level security;
alter table public.staff_credentials enable row level security;
alter table public.staff_auth_attempts enable row level security;

revoke all on public.staff_access_codes from anon, authenticated;
revoke all on public.staff_challenges from anon, authenticated;
revoke all on public.staff_credentials from anon, authenticated;
revoke all on public.staff_auth_attempts from anon, authenticated;

-- Security-definer RPC to look up a staff profile by email (case-insensitive).
-- Mirrors the profile lookup used by the login flow, but does not expose the
-- table to clients: only the service role executes it (guide §4 Phase 1, T-DB-2).
create or replace function public.staff_find_auth_user(p_email text)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  auth_id uuid;
begin
  select auth_user_id
    into strict auth_id
    from public.profiles
    where lower(email_of(auth_user_id)) = lower(p_email)
    limit 1;
  return auth_id;
end;
$$;

revoke all on function public.staff_find_auth_user(text) from public, anon, authenticated;
grant execute on function public.staff_find_auth_user(text) to service_role;

commit;

-- Visibility for the console (owner-only, through the edge function), not a client
-- RLS grant. The function is the only path that reads these tables.
grant select on public.staff_access_codes to service_role;
grant select on public.staff_challenges to service_role;
grant select on public.staff_credentials to service_role;
grant select on public.staff_auth_attempts to service_role;
grant insert on public.staff_access_codes to service_role;
grant update on public.staff_access_codes to service_role;
grant insert on public.staff_challenges to service_role;
grant update on public.staff_challenges to service_role;
grant insert on public.staff_credentials to service_role;
grant update on public.staff_credentials to service_role;
grant insert on public.staff_auth_attempts to service_role;
