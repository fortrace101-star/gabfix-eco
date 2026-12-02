-- Desk console settings and rate card.
--
-- Both were React state in `admin-web` and reset on every reload, so a support
-- number change or a rate edit never reached the next shift. Two singleton rows
-- keep the access rules honest: only an owner may change support/cash settings
-- (the Settings page is owner-only), while operations may edit the rate card
-- (Services & pricing is open to managers).

create table public.operations_settings (
  id boolean primary key default true check (id),
  support_phone text not null,
  support_whatsapp text not null,
  support_email text not null,
  support_hours text not null,
  cash_reminder_hours int not null default 24
    check (cash_reminder_hours between 1 and 72),
  auto_assign boolean not null default true,
  notify_unassigned boolean not null default true,
  notify_failed_payment boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);

insert into public.operations_settings (
  support_phone, support_whatsapp, support_email, support_hours
) values (
  '+256 793 195 401',
  '+256 752 777 773',
  'gabfixuganda@gmail.com',
  'Open 7 days · 7:00 am – 9:00 pm'
);

-- The rate card mirrors `client-app/src/config/pricing.ts`. It is stored as one
-- JSON document because the tier list and add-on map change shape with pricing
-- work; the console validates the fields before saving (`Services.tsx`) and the
-- bundled pricing config stays the fallback when the row is absent.
create table public.rate_card (
  id boolean primary key default true check (id),
  card jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);

insert into public.rate_card (id, card) values (true, $rate_card$
{"tiers": [{"name": "standard-home-clean", "label": "Standard home clean", "minutes": 120, "price": 45000}, {"name": "deep-clean", "label": "Deep clean", "minutes": 240, "price": 65000}, {"name": "move-in-move-out", "label": "Move-in / move-out", "minutes": 180, "price": 55000}], "addons": {"extra_room": {"label": "Extra room", "price": 8000}, "pet_friendly": {"label": "Pet-friendly add-on", "price": 12000}, "eco_products": {"label": "Eco-friendly products", "price": 5000}}, "currency": "UGX"}
$rate_card$);


alter table public.operations_settings enable row level security;
alter table public.rate_card enable row level security;

-- Any desk account reads operations_settings; customers and technicians never see
-- them directly. The public support contact details are exposed through the
-- Hono route `GET /api/support/contacts` instead.
create policy "operations settings read"
  on public.operations_settings for select to authenticated
  using (public.is_desk());

create policy "operations settings write"
  on public.operations_settings for all to authenticated
  using (public.auth_role() = 'admin')
  with check (public.auth_role() = 'admin');

-- Any desk account reads the rate card; customers and technicians never see it
-- directly. The card is exposed to the app through the Hono route `GET /api/rate-card/card`
-- instead.
create policy "rate card read"
  on public.rate_card for select to authenticated
  using (public.is_desk());

create policy "rate card write"
  on public.rate_card for all to authenticated
  using (public.auth_role() in ('admin', 'manager'))
  with check (public.auth_role() in ('admin', 'manager'));

-- Who changed a support number or a rate is exactly the kind of thing the audit
-- log exists for.
create trigger operations_settings_audit
  after insert or update or delete on public.operations_settings
  for each row execute function public.audit_row();

create trigger rate_card_audit
  after insert or update or delete on public.rate_card
  for each row execute function public.audit_row();

-- Record the authenticated profile on every update so the row itself carries the
-- actor (tests 17/18 assert updated_by is set after an owner/manager write).
create function public.set_updated_by() returns trigger
  language plpgsql security definer set search_path to 'public', 'pg_temp'
  as $$ begin
    if tg_op = 'UPDATE' then
      new.updated_at := now();
      new.updated_by := public.my_profile_id();
    end if;
    return new;
  end; $$;

create trigger operations_settings_set_updated_by
  before update on public.operations_settings
  for each row execute function public.set_updated_by();

create trigger rate_card_set_updated_by
  before update on public.rate_card
  for each row execute function public.set_updated_by();
