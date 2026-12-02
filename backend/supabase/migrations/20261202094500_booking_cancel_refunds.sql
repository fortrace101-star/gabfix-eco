-- B2/B3 — Cancelling a booking on the server, with the refund the app promises.
--
-- Until now "Cancel booking" only flipped a local record: the desk still saw the job,
-- no refund row existed, and an unpaid hold never expired. This adds
--
--   1. `refunds` — the money due back to the customer, one row per cancellation,
--   2. `booking_cancel()` — the 24-hour policy the app's CancelSheet already shows
--      (free outside 24 h; inside 24 h the late fee equals the deposit, capped at what
--      was paid, and the rest is refunded),
--   3. `bookings_expire_unpaid()` — a failed authorisation holds a booking for 30
--      minutes, then the job is released.
--
-- The late fee for a booking with nothing paid digitally (cash / pay-after-service) is
-- returned to the caller so the app can show it on the account card; there is still no
-- server-side account-balance ledger (Open item 27).

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  payment_id uuid references public.payments (id) on delete set null,
  amount numeric(10, 2) not null check (amount > 0),
  method public.payment_method not null default 'app',
  reason text,
  status text not null default 'pending' check (status in ('pending', 'refunded', 'failed')),
  provider text,
  provider_reference text,
  created_at timestamptz not null default now(),
  refunded_at timestamptz
);

create index refunds_booking_idx on public.refunds (booking_id, created_at desc);

alter table public.refunds enable row level security;

-- The customer reads the refunds on their own bookings; the desk reads every one.
create policy "refunds read own or desk"
  on public.refunds for select to authenticated
  using (
    public.is_desk()
    or exists (
      select 1
      from public.bookings b
      join public.profiles p on p.id = b.customer_id
      where b.id = refunds.booking_id and p.auth_user_id = auth.uid()
    )
  );

/**
 * Cancels a booking as its customer (or the desk) and applies the cancellation policy.
 *
 * Policy, matching `src/lib/booking-policy.ts`:
 *   - 24 h or more before the start: every digitally paid amount is refunded.
 *   - Inside 24 h: the late fee is `max(30% of the total, UGX 20,000)` capped at what
 *     was paid; the remainder is refunded. When nothing was paid digitally the whole
 *     fee is owed on the account and `late_fee_due` says so.
 *
 * Repeat-safe: a second call returns the recorded refund instead of cancelling twice.
 */
create or replace function public.booking_cancel(
  p_booking_id uuid,
  p_reason text default null
)
returns table (
  booking_state text,
  refund_amount numeric,
  late_fee numeric,
  late_fee_due boolean,
  already_cancelled boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile uuid := public.my_profile_id();
  v_booking public.bookings;
  v_paid numeric := 0;
  v_refund numeric := 0;
  v_late numeric := 0;
  v_due boolean := false;
  v_min_deposit numeric;
  v_hours numeric;
  v_reason text;
begin
  select * into v_booking from public.bookings where id = p_booking_id;
  if not found then
    raise exception 'booking_not_found';
  end if;
  if v_booking.customer_id <> v_profile and not public.is_desk() then
    raise exception 'booking_forbidden';
  end if;

  if v_booking.status = 'cancelled' then
    return query
      select 'cancelled'::text,
             coalesce((select sum(r.amount) from public.refunds r where r.booking_id = p_booking_id), 0)::numeric,
             0::numeric,
             false,
             true;
    return;
  end if;

  if v_booking.status in ('on_the_way', 'in_progress', 'completed') then
    raise exception 'booking_not_cancellable';
  end if;

  select coalesce(sum(p.amount), 0) into v_paid
    from public.payments p
   where p.booking_id = p_booking_id
     and p.status = 'paid'
     and p.method = 'app';

  v_min_deposit := ceil(greatest(0.3 * v_booking.total_price, 20000));
  v_hours := extract(epoch from (v_booking.scheduled_start - now())) / 3600.0;

  if v_hours >= 24 then
    v_refund := v_paid;
    v_late := 0;
  elsif v_paid > 0 then
    v_late := least(v_paid, v_min_deposit);
    v_refund := greatest(v_paid - v_late, 0);
  else
    -- Nothing paid digitally: the fee is owed on the account instead.
    v_late := least(v_min_deposit, v_booking.total_price);
    v_due := true;
    v_refund := 0;
  end if;

  v_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Cancelled by the customer');

  update public.bookings
     set status = 'cancelled',
         cancel_reason = v_reason,
         updated_at = now()
   where id = p_booking_id;

  insert into public.booking_status_history (booking_id, from_status, to_status, changed_by, note)
  values (p_booking_id, v_booking.status, 'cancelled', v_profile, v_reason);

  if v_refund > 0 then
    insert into public.refunds (booking_id, amount, method, reason, status)
    values (p_booking_id, v_refund, 'app', v_reason, 'pending');

    -- Only a full refund flips the ledger rows; a partial refund keeps the payment
    -- intact and the refund row carries the amount that goes back.
    if v_refund >= v_paid then
      update public.payments
         set status = 'refunded'
       where booking_id = p_booking_id
         and status = 'paid'
         and method = 'app';
    end if;
  end if;

  return query select 'cancelled'::text, v_refund, v_late, v_due, false;
end;
$$;

revoke all on function public.booking_cancel(uuid, text) from public, anon;
grant execute on function public.booking_cancel(uuid, text) to authenticated, service_role;

/**
 * Releases unpaid holds: a booking whose only payment attempts failed and whose last
 * attempt was more than 30 minutes ago is cancelled. Called lazily by `GET /bookings`
 * and `GET /bookings/{id}` so a hold cannot outlive the window even with no scheduler.
 */
create or replace function public.bookings_expire_unpaid()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
begin
  with expired as (
    select b.id
      from public.bookings b
     where b.status in ('requested', 'awaiting_confirmation', 'confirmed', 'scheduled')
       and b.created_at < now() - interval '30 minutes'
       and not exists (
         select 1 from public.payments p
          where p.booking_id = b.id and p.status = 'paid'
       )
       and exists (
         select 1 from public.payment_intents i
          where i.booking_id = b.id
            and i.status = 'failed'
            and i.created_at < now() - interval '30 minutes'
       )
  )
  select coalesce(array_agg(id), '{}') into v_ids from expired;

  if array_length(v_ids, 1) is null then
    return 0;
  end if;

  update public.bookings
     set status = 'cancelled',
         cancel_reason = 'Payment not completed',
         updated_at = now()
   where id = any (v_ids);

  insert into public.booking_status_history (booking_id, from_status, to_status, note)
  select id, 'confirmed'::public.booking_status, 'cancelled'::public.booking_status,
         'Payment not completed within 30 minutes'
    from unnest(v_ids) as id;

  return array_length(v_ids, 1);
end;
$$;

revoke all on function public.bookings_expire_unpaid() from public, anon;
grant execute on function public.bookings_expire_unpaid() to authenticated, service_role;
