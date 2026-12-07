-- W7 security / sessions / devices (L1 follow-on)
--
-- The app's "Devices and sessions" and "Login activity" screens were device-local
-- placeholders: the list held this handset plus an optional fabricated "Sample device",
-- and sign-out never reached the server. login_events existed since phase 2 but nothing
-- ever wrote to it.
--
-- This migration makes the server the source of truth:
--   * device_sessions  one row per (customer, device) with sign-in and last-used times;
--   * login_events     gains the kind/method/device columns the screen already renders;
--   * RPCs             register/touch, sign out one device, sign out every other device,
--                      and a narrow writer for the security events the app reports.
--
-- Signing a device out is enforced, not cosmetic: the app sends its device id with every
-- request (`X-Device-Id`) and `session()` refuses a revoked device, so a signed-out phone
-- is out on its next call.

-- login_events: the columns the activity screen renders ------------------------------

alter table public.login_events
  add column if not exists kind text,
  add column if not exists method text,
  add column if not exists device_id text,
  add column if not exists new_device boolean not null default false;

-- Rows written before this migration only ever meant "a sign-in happened".
update public.login_events set kind = 'sign-in' where kind is null;

alter table public.login_events
  alter column kind set default 'sign-in',
  alter column kind set not null;

do $$
begin
  alter table public.login_events
    add constraint login_events_kind_check
    check (kind in ('sign-in', 'failed', 'password-changed', 'two-factor-on', 'two-factor-off'));
exception
  when duplicate_object then null;
end $$;

create index if not exists login_events_device_idx
  on public.login_events (user_id, device_id, created_at desc);

-- device_sessions -------------------------------------------------------------------

create table if not exists public.device_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  device_id text not null check (length(device_id) between 1 and 128),
  name text not null default 'This phone',
  platform text not null check (platform in ('android', 'ios', 'web')),
  os_version text,
  app_version text,
  approx_location text,
  signed_in_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (user_id, device_id)
);

create index if not exists device_sessions_user_idx
  on public.device_sessions (user_id, last_used_at desc);

alter table public.device_sessions enable row level security;

drop policy if exists "device_sessions read own" on public.device_sessions;
create policy "device_sessions read own" on public.device_sessions
  for select using (user_id = public.my_profile_id());

-- The desk never reads a customer's device list (D23 privacy scope); no staff policy.

-- Signing in / coming back: upsert this device and log a sign-in event on a new one ---

create or replace function public.device_session_register(
  p_device_id text,
  p_name text,
  p_platform text,
  p_os_version text default null,
  p_app_version text default null,
  p_approx_location text default null
) returns public.device_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := public.my_profile_id();
  v_row public.device_sessions;
  v_new boolean := false;
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'DS401';
  end if;
  if coalesce(btrim(p_device_id), '') = '' or length(p_device_id) > 128 then
    raise exception 'A device id is required.' using errcode = 'DS400';
  end if;
  if p_platform not in ('android', 'ios', 'web') then
    raise exception 'Unknown platform.' using errcode = 'DS400';
  end if;

  select * into v_row
    from public.device_sessions
   where user_id = v_user and device_id = p_device_id
   for update;

  if not found then
    v_new := true;
    insert into public.device_sessions (
      user_id, device_id, name, platform, os_version, app_version, approx_location
    ) values (
      v_user,
      p_device_id,
      coalesce(nullif(btrim(p_name), ''), 'This phone'),
      p_platform,
      nullif(btrim(p_os_version), ''),
      nullif(btrim(p_app_version), ''),
      nullif(btrim(p_approx_location), '')
    )
    returning * into v_row;
  else
    -- A revoked device is not silently revived: the customer must sign in again on it,
    -- which is what this call follows. Reviving is therefore a new sign-in event.
    v_new := v_row.revoked_at is not null;
    update public.device_sessions
       set name = coalesce(nullif(btrim(p_name), ''), name),
           platform = p_platform,
           os_version = coalesce(nullif(btrim(p_os_version), ''), os_version),
           app_version = coalesce(nullif(btrim(p_app_version), ''), app_version),
           approx_location = coalesce(nullif(btrim(p_approx_location), ''), approx_location),
           last_used_at = now(),
           revoked_at = null,
           signed_in_at = case when v_new then now() else signed_in_at end
     where id = v_row.id
     returning * into v_row;
  end if;

  if v_new then
    insert into public.login_events (user_id, device_name, platform, device_id, kind, new_device, location)
    values (v_user, v_row.name, v_row.platform, v_row.device_id, 'sign-in', true, v_row.approx_location);
  end if;

  return v_row;
end $$;

-- Security events the app reports (password change, 2FA toggle). Device and location are
-- taken from the caller's registered session when it exists, never from the request.
create or replace function public.login_event_record(
  p_kind text,
  p_method text default null,
  p_device_id text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := public.my_profile_id();
  v_session public.device_sessions;
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'DS401';
  end if;
  if p_kind not in ('password-changed', 'two-factor-on', 'two-factor-off') then
    raise exception 'Unknown activity kind.' using errcode = 'DS400';
  end if;

  if p_device_id is not null then
    select * into v_session
      from public.device_sessions
     where user_id = v_user and device_id = p_device_id
     limit 1;
  end if;

  insert into public.login_events (user_id, device_name, platform, device_id, kind, method, location)
  values (
    v_user,
    v_session.name,
    v_session.platform,
    coalesce(v_session.device_id, p_device_id),
    p_kind,
    p_method,
    v_session.approx_location
  );
end $$;

-- Signing devices out ---------------------------------------------------------------

create or replace function public.device_session_sign_out(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := public.my_profile_id();
  v_updated int;
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'DS401';
  end if;
  update public.device_sessions
     set revoked_at = now()
   where id = p_id and user_id = v_user and revoked_at is null;
  get diagnostics v_updated = row_count;
  return v_updated > 0;
end $$;

-- Keeps the handset making the request; every other device of this customer is revoked.
create or replace function public.device_session_sign_out_others(p_keep_device_id text)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := public.my_profile_id();
  v_count int;
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'DS401';
  end if;
  update public.device_sessions
     set revoked_at = now()
   where user_id = v_user
     and revoked_at is null
     and (p_keep_device_id is null or device_id <> p_keep_device_id);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Whether the calling device has been signed out. Used by the API's session guard.
create or replace function public.device_session_revoked(p_user uuid, p_device_id text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.device_sessions
     where user_id = p_user
       and device_id = p_device_id
       and revoked_at is not null
  );
$$;

-- The API runs these as the service role (the device guard and the writes), and the app
-- calls the register/sign-out/report ones as the signed-in customer.
revoke all on function public.device_session_revoked(uuid, text) from public, anon, authenticated;
revoke all on function public.device_session_register(text, text, text, text, text, text) from public, anon;
revoke all on function public.login_event_record(text, text, text) from public, anon;
revoke all on function public.device_session_sign_out(uuid) from public, anon;
revoke all on function public.device_session_sign_out_others(text) from public, anon;

grant execute on function public.device_session_revoked(uuid, text) to service_role;
grant execute on function public.device_session_register(text, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.login_event_record(text, text, text) to authenticated, service_role;
grant execute on function public.device_session_sign_out(uuid) to authenticated, service_role;
grant execute on function public.device_session_sign_out_others(text) to authenticated, service_role;
