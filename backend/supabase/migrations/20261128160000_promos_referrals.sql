-- K1: promo and referral server workflows.
-- D11 (promo/referral business rules) is still open, so this migration records
-- configurable codes/redemptions and a referral credit ledger rather than inventing
-- a payout rail. Reward amounts are stored on rows; no cash is moved automatically.

-- Promo codes -----------------------------------------------------------------

create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  title text not null,
  caption text not null default '',
  kind text not null check (kind in ('percent', 'fixed')),
  value numeric(10, 2) not null check (value > 0),
  service_slug text,
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  per_customer_limit integer not null default 1 check (per_customer_limit > 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  active boolean not null default true,
  -- The app home carousel and promo page only show codes the desk has surfaced.
  show_on_dashboard boolean not null default false,
  sort_order integer not null default 100,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint promo_codes_code_upper check (code = upper(code)),
  constraint promo_codes_percent_range check (kind <> 'percent' or value <= 100)
);

create unique index if not exists promo_codes_code_idx on public.promo_codes (code);
create index if not exists promo_codes_dashboard_idx
  on public.promo_codes (show_on_dashboard, active, sort_order, expires_at);

drop trigger if exists promo_codes_updated_at on public.promo_codes;
create trigger promo_codes_updated_at
  before update on public.promo_codes
  for each row execute function public.touch_updated_at();

-- One promo per booking; the booking is the redemption unit.
create table if not exists public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  promo_id uuid not null references public.promo_codes (id) on delete restrict,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  amount_discounted numeric(10, 2) not null check (amount_discounted >= 0),
  created_at timestamptz not null default now(),
  constraint promo_redemptions_booking_unique unique (booking_id)
);

create index if not exists promo_redemptions_promo_idx
  on public.promo_redemptions (promo_id, created_at desc);
create index if not exists promo_redemptions_customer_idx
  on public.promo_redemptions (customer_id, created_at desc);

-- Stable referral code per profile (the invite code a customer shares).
alter table public.profiles
  add column if not exists referral_code text;

update public.profiles
set referral_code = 'GABFIX' || upper(right(regexp_replace(coalesce(phone, id::text), '[^a-z0-9]', '', 'gi'), 4))
where referral_code is null;

-- Guarantee uniqueness even when the phone tail collides.
with ranked as (
  select id, referral_code,
         row_number() over (partition by referral_code order by created_at, id) as rn
  from public.profiles
  where referral_code is not null
)
update public.profiles p
set referral_code = r.referral_code || r.rn::text
from ranked r
where p.id = r.id and r.rn > 1;

alter table public.profiles
  alter column referral_code set not null;

create unique index if not exists profiles_referral_code_idx
  on public.profiles (referral_code);

-- Referral credit ledger. A reward is recorded here; actual cash payout is a
-- manual desk decision until D11 settles the payout rail.
create table if not exists public.referral_credits (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  referral_id uuid references public.referrals (id) on delete set null,
  amount numeric(10, 2) not null check (amount >= 0),
  kind text not null default 'reward' check (kind in ('reward', 'adjustment')),
  note text,
  created_at timestamptz not null default now()
);

create index if not exists referral_credits_profile_idx
  on public.referral_credits (profile_id, created_at desc);

-- RLS -------------------------------------------------------------------------

alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;
alter table public.referral_credits enable row level security;

-- Anyone (including anon, for the landing/app carousel before sign-in) can read
-- active dashboard promos. The desk reads every promo through the same table.
drop policy if exists "promo codes read" on public.promo_codes;
create policy "promo codes read" on public.promo_codes for select
  using (show_on_dashboard = true or public.is_desk());

drop policy if exists "promo codes desk write" on public.promo_codes;
create policy "promo codes desk write" on public.promo_codes for insert to authenticated
  with check (public.has_capability('manage_catalogue'));

drop policy if exists "promo codes desk update" on public.promo_codes;
create policy "promo codes desk update" on public.promo_codes for update to authenticated
  using (public.has_capability('manage_catalogue'))
  with check (public.has_capability('manage_catalogue'));

drop policy if exists "promo codes desk delete" on public.promo_codes;
create policy "promo codes desk delete" on public.promo_codes for delete to authenticated
  using (public.has_capability('manage_catalogue'));

drop policy if exists "promo redemptions read own or desk" on public.promo_redemptions;
create policy "promo redemptions read own or desk" on public.promo_redemptions for select to authenticated
  using (customer_id = public.my_profile_id() or public.is_desk());

-- Redemptions are written by the service-role booking path, not by clients.

drop policy if exists "referral credits read own or desk" on public.referral_credits;
create policy "referral credits read own or desk" on public.referral_credits for select to authenticated
  using (profile_id = public.my_profile_id() or public.is_desk());

-- A customer may record their own invite; the desk manages status/rewards.
drop policy if exists "referrals read own or desk" on public.referrals;
create policy "referrals read own or desk" on public.referrals for select to authenticated
  using (referrer_id = public.my_profile_id() or invitee_id = public.my_profile_id() or public.is_desk());

drop policy if exists "referrals insert own" on public.referrals;
create policy "referrals insert own" on public.referrals for insert to authenticated
  with check (referrer_id = public.my_profile_id());

drop policy if exists "referrals desk update" on public.referrals;
create policy "referrals desk update" on public.referrals for update to authenticated
  using (public.is_desk())
  with check (public.is_desk());

-- Seed the codes the client already knows so existing promo flows keep working.
insert into public.promo_codes (code, title, caption, kind, value, service_slug, max_redemptions, per_customer_limit, starts_at, expires_at, active, show_on_dashboard, sort_order)
values
  ('WELCOME20', '20% off your first home clean', 'New customers · one booking', 'percent', 20, 'home-clean', 500, 1, now(), '2026-12-31T23:59:59Z', true, true, 10),
  ('CLEAN10', '10% off a deep clean', 'Any home · one booking', 'percent', 10, 'deep-clean', 500, 1, now(), '2027-01-31T23:59:59Z', true, true, 20)
on conflict (code) do update set
  title = excluded.title,
  caption = excluded.caption,
  kind = excluded.kind,
  value = excluded.value,
  service_slug = excluded.service_slug,
  max_redemptions = excluded.max_redemptions,
  per_customer_limit = excluded.per_customer_limit,
  expires_at = excluded.expires_at,
  active = excluded.active,
  show_on_dashboard = excluded.show_on_dashboard,
  sort_order = excluded.sort_order;

