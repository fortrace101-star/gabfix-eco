-- Pesapal hosted checkout (doc: "Gabfix Pesapal Payments Integration").
--
-- Pesapal collects card and mobile money on its own page and sends the customer
-- back to a redirect URL, so an intent needs somewhere to remember that page.
-- Its IPN is unsigned and carries no payment status; the API therefore asks
-- Pesapal for the real status before anything settles. The IPN id it assigns is
-- per provider, environment and URL — sandbox and live ids do not overlap — so it
-- is stored against all three rather than in one env var.

alter table public.payment_intents
  add column if not exists checkout_url text;

comment on column public.payment_intents.checkout_url is
  'Hosted provider page the customer is sent to; null for providers that settle in-app.';

create table if not exists public.payment_gateway_ipn (
  provider text not null,
  environment text not null,
  url text not null,
  ipn_id text not null,
  created_at timestamptz not null default now(),
  primary key (provider, environment, url)
);

comment on table public.payment_gateway_ipn is
  'Provider IPN registrations, keyed by environment and callback URL so sandbox and live ids never mix.';

-- Service-role only: the api function reads and writes this; no client ever does.
alter table public.payment_gateway_ipn enable row level security;
revoke all on table public.payment_gateway_ipn from anon, authenticated;
grant all on table public.payment_gateway_ipn to service_role;
