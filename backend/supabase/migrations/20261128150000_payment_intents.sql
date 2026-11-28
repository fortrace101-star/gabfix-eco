-- G1 — Payment intents and verified settlement.
--
-- Until now an in-app payment only reached `payments` after the phone said the
-- provider had approved it, so a pending or failed authorisation left no trace and a
-- webhook had nothing to settle. An intent is created before the customer is asked to
-- approve anything; the provider's reference is attached to it, and only a verified
-- gateway event (or a confirmed cash/direct entry) writes the ledger row.
--
-- Settlement is one service-role function so every path — fake adapter, provider
-- webhook, test replay — runs the same checks: the intent exists, the amount matches,
-- the intent is still open, and the booking's paid/balance totals come from payment
-- rows only.

create table public.payment_intents (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  customer_id uuid references public.profiles (id),
  created_by uuid references public.profiles (id),
  amount numeric(10, 2) not null check (amount > 0),
  method text not null check (method in ('mtn_momo', 'airtel_money', 'visa_card')),
  kind text not null default 'deposit' check (kind in ('deposit', 'balance')),
  status public.payment_status not null default 'pending',
  provider text not null,
  provider_reference text not null,
  idempotency_key text,
  failure_reason text,
  payment_id uuid references public.payments (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  settled_at timestamptz
);

-- One intent per provider reference: a replayed webhook resolves to the same row.
create unique index payment_intents_provider_reference_idx
  on public.payment_intents (provider, provider_reference);

-- A retried request with the same key returns the first intent instead of charging again.
create unique index payment_intents_idempotency_idx
  on public.payment_intents (booking_id, idempotency_key)
  where idempotency_key is not null;

create index payment_intents_booking_idx
  on public.payment_intents (booking_id, created_at desc);

comment on table public.payment_intents is
  'An app payment attempt before the gateway settles it. The payments row is written only on verified success.';

alter table public.payment_intents enable row level security;

-- The customer sees their own attempts; the desk sees every attempt so a stuck
-- pending payment can be answered on the phone.
create policy "payment intents read own or desk"
  on public.payment_intents for select to authenticated
  using (customer_id = public.my_profile_id() or public.is_desk());

-- Settlement ------------------------------------------------------------------

/**
 * Settles an open intent and writes the ledger row, once.
 *
 * Replay-safe: a second call for an already-paid intent returns the existing payment
 * and the booking's current totals instead of inserting another row. Returns the
 * payment plus the totals the client and desk should show.
 */
create or replace function public.payment_intent_settle(
  p_intent_id uuid,
  p_amount numeric,
  p_provider_reference text,
  p_paid_at timestamptz default null
)
returns table (
  payment_id uuid,
  already_settled boolean,
  paid numeric,
  balance numeric
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_intent public.payment_intents%rowtype;
  v_total numeric;
  v_paid numeric;
  v_payment_id uuid;
begin
  select * into v_intent
  from public.payment_intents
  where id = p_intent_id
  for update;

  if not found then
    raise exception 'Unknown payment intent' using errcode = 'P0002';
  end if;

  if p_provider_reference is null or btrim(p_provider_reference) = '' then
    raise exception 'A provider reference is required to settle a payment' using errcode = '22023';
  end if;

  if round(coalesce(p_amount, 0), 2) <> v_intent.amount then
    raise exception 'Payment amount does not match the intent'
      using errcode = '22023',
      detail = format('intent %s expected %s but the provider reported %s',
                      v_intent.id, v_intent.amount, p_amount);
  end if;

  select b.total_price into v_total from public.bookings b where b.id = v_intent.booking_id;

  if v_intent.status = 'paid' and v_intent.payment_id is not null then
    select coalesce(sum(p.amount), 0) into v_paid
    from public.payments p
    where p.booking_id = v_intent.booking_id and p.status = 'paid';

    return query select v_intent.payment_id, true, v_paid, greatest(coalesce(v_total, 0) - v_paid, 0);
    return;
  end if;

  if v_intent.status = 'failed' then
    raise exception 'This payment attempt already failed' using errcode = '22023';
  end if;

  if v_intent.status <> 'pending' then
    raise exception 'This payment attempt is already %', v_intent.status using errcode = '22023';
  end if;

  insert into public.payments (
    booking_id, amount, method, status, provider, provider_reference,
    recorded_by, paid_at, kind
  )
  values (
    v_intent.booking_id,
    v_intent.amount,
    'app',  -- intents are app payments; the exact method lives in `provider`
    'paid',
    v_intent.method,
    p_provider_reference,
    v_intent.created_by,
    coalesce(p_paid_at, now()),
    v_intent.kind
  )
  returning id into v_payment_id;

  update public.payment_intents
     set status = 'paid',
         payment_id = v_payment_id,
         provider_reference = p_provider_reference,
         settled_at = coalesce(p_paid_at, now()),
         failure_reason = null
   where id = v_intent.id;

  select coalesce(sum(p.amount), 0) into v_paid
  from public.payments p
  where p.booking_id = v_intent.booking_id and p.status = 'paid';

  return query select v_payment_id, false, v_paid, greatest(coalesce(v_total, 0) - v_paid, 0);
end;
$$;

revoke all on function public.payment_intent_settle(uuid, numeric, text, timestamptz) from public;
revoke all on function public.payment_intent_settle(uuid, numeric, text, timestamptz) from authenticated;
grant execute on function public.payment_intent_settle(uuid, numeric, text, timestamptz) to service_role;

/** Marks a pending attempt failed. A settled intent is never reopened. */
create or replace function public.payment_intent_fail(
  p_intent_id uuid,
  p_reason text default null
)
returns public.payment_intents
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_intent public.payment_intents%rowtype;
begin
  update public.payment_intents
     set status = 'failed',
         failure_reason = coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'The provider declined the payment')
   where id = p_intent_id
     and status = 'pending'
  returning * into v_intent;

  if not found then
    select * into v_intent from public.payment_intents where id = p_intent_id;
    if not found then
      raise exception 'Unknown payment intent' using errcode = 'P0002';
    end if;
  end if;

  return v_intent;
end;
$$;

revoke all on function public.payment_intent_fail(uuid, text) from public;
revoke all on function public.payment_intent_fail(uuid, text) from authenticated;
grant execute on function public.payment_intent_fail(uuid, text) to service_role;
