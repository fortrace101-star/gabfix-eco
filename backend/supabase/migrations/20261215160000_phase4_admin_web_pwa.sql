-- Notifs & State — Phase 4: Admin Web realtime gap and Web Push subscriptions.
--
-- 1. `booking_items` joins the Realtime publication (Admin Web listens to it)
--    with replica identity full so UPDATE/DELETE payloads carry old values.
-- 2. `web_push_subscriptions` stores one row per staff user and browser; RLS
--    keeps a row readable and writable only by its owner. Two security-definer
--    RPCs register and remove the caller's subscription; registration takes
--    over an endpoint held by a previous account on the same browser.

do $$
begin
  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'booking_items'
  ) then
    execute 'alter publication supabase_realtime add table public.booking_items';
  end if;
end;
$$;

alter table public.booking_items replica identity full;

create table if not exists public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists web_push_subscriptions_user_idx
  on public.web_push_subscriptions (user_id);

alter table public.web_push_subscriptions enable row level security;

drop policy if exists "web push own" on public.web_push_subscriptions;
create policy "web push own" on public.web_push_subscriptions
  for all to authenticated
  using (user_id = public.my_profile_id())
  with check (user_id = public.my_profile_id());

create or replace function public.register_web_push(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns public.web_push_subscriptions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := public.my_profile_id();
  v_endpoint text := btrim(coalesce(p_endpoint, ''));
  v_p256dh text := btrim(coalesce(p_p256dh, ''));
  v_auth text := btrim(coalesce(p_auth, ''));
  v_row public.web_push_subscriptions;
begin
  if v_me is null then
    raise exception 'Sign in before registering a browser.' using errcode = '42501';
  end if;
  if v_endpoint = '' or v_p256dh = '' or v_auth = '' then
    raise exception 'A push subscription is required.' using errcode = '22023';
  end if;

  delete from public.web_push_subscriptions
   where endpoint = v_endpoint
     and user_id <> v_me;

  insert into public.web_push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, last_seen_at)
  values (
    v_me,
    v_endpoint,
    v_p256dh,
    v_auth,
    left(nullif(btrim(coalesce(p_user_agent, '')), ''), 300),
    now()
  )
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        last_seen_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.unregister_web_push(p_endpoint text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := public.my_profile_id();
  v_removed integer;
begin
  if v_me is null then
    return false;
  end if;

  delete from public.web_push_subscriptions
   where endpoint = btrim(coalesce(p_endpoint, ''))
     and user_id = v_me;
  get diagnostics v_removed = row_count;
  return v_removed > 0;
end;
$$;

revoke all on function public.register_web_push(text, text, text, text) from public, anon;
revoke all on function public.unregister_web_push(text) from public, anon;
grant execute on function public.register_web_push(text, text, text, text) to authenticated;
grant execute on function public.unregister_web_push(text) to authenticated;
