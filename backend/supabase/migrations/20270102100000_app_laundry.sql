-- App laundry ordering (reverses the walk-in-only rule, D18). Safe to run twice.
-- Nothing changes for customers until the Laundry service is created.

alter table public.services
  add column if not exists booking_mode text not null default 'visit'
    check (booking_mode in ('visit','pickup')),
  add column if not exists express_percent int not null default 0
    check (express_percent between 0 and 100);

alter table public.service_options add column if not exists group_name text;

alter table public.laundry_orders
  add column if not exists booking_id uuid unique references public.bookings (id) on delete set null;

-- 1. Every app laundry booking appears in the operator's workspace.
create or replace function public.laundry_mirror_booking_item()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_booking public.bookings; v_order uuid;
begin
  if not exists (select 1 from public.services s
                  where s.id = new.service_id and s.booking_mode = 'pickup') then
    return new;
  end if;
  select * into v_booking from public.bookings where id = new.booking_id;

  select id into v_order from public.laundry_orders where booking_id = new.booking_id;
  if v_order is null then
    insert into public.laundry_orders (customer_id, booking_id, notes)
    values (v_booking.customer_id, v_booking.id, 'App order: awaiting pickup')
    returning id into v_order;
    insert into public.laundry_order_events (order_id, status, note)
    values (v_order, 'received', 'Ordered in the app');
  end if;

  perform set_config('gabfix.laundry_sync', 'on', true);
  insert into public.laundry_order_lines
    (order_id, description, quantity, unit, unit_price, amount, position)
  values (v_order, coalesce(new.option_name, 'Laundry'), new.quantity, 'item', new.price,
          new.quantity * new.price,
          (select count(*) from public.laundry_order_lines where order_id = v_order));
  perform set_config('gabfix.laundry_sync', 'off', true);
  return new;
end $$;

drop trigger if exists booking_items_laundry on public.booking_items;
create trigger booking_items_laundry after insert on public.booking_items
  for each row execute function public.laundry_mirror_booking_item();

-- 2. App order prices come from the booking; the shop cannot rewrite them.
create or replace function public.laundry_guard_app_lines()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if current_setting('gabfix.laundry_sync', true) is distinct from 'on'
     and exists (select 1 from public.laundry_orders o
                  where o.id = coalesce(new.order_id, old.order_id) and o.booking_id is not null) then
    raise exception 'Items on an app order cannot be changed here' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists laundry_lines_guard on public.laundry_order_lines;
create trigger laundry_lines_guard before insert or update or delete on public.laundry_order_lines
  for each row execute function public.laundry_guard_app_lines();

-- 3. App orders are paid on the booking, never a second time on the laundry order.
create or replace function public.laundry_guard_app_payment()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.laundry_order_id is not null and exists (
       select 1 from public.laundry_orders o
        where o.id = new.laundry_order_id and o.booking_id is not null) then
    raise exception 'App order: collect any balance on the booking' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists payments_laundry_app on public.payments;
create trigger payments_laundry_app before insert on public.payments
  for each row execute function public.laundry_guard_app_payment();

-- 4. A cancelled booking removes its order if washing has not started.
create or replace function public.laundry_cancel_app_order()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'cancelled' and old.status is distinct from new.status then
    perform set_config('gabfix.laundry_sync', 'on', true);
    delete from public.laundry_orders where booking_id = new.id and status = 'received';
    perform set_config('gabfix.laundry_sync', 'off', true);
  end if;
  return new;
end $$;

drop trigger if exists bookings_laundry_cancel on public.bookings;
create trigger bookings_laundry_cancel after update of status on public.bookings
  for each row execute function public.laundry_cancel_app_order();

-- 5. The operator sees what the customer has already paid on the booking.
create or replace view public.laundry_order_summary as
select
  o.id, o.reference, o.status, o.customer_id, o.walk_in_name, o.walk_in_phone,
  coalesce(p.full_name, o.walk_in_name, 'Walk-in customer') as customer_name,
  coalesce(p.phone, o.walk_in_phone) as customer_phone,
  o.notes, o.promised_at, o.weight_kg, o.piece_count, o.ready_notified_at,
  o.created_by, o.picked_up_at, o.delivered_at, o.created_at, o.updated_at,
  coalesce(lines.total, 0)::numeric(10, 2) as total,
  coalesce(lines.line_count, 0)::integer as line_count,
  coalesce(paid.paid, 0)::numeric(10, 2) as paid,
  greatest(coalesce(lines.total, 0) - coalesce(paid.paid, 0), 0)::numeric(10, 2) as balance,
  (coalesce(paid.paid, 0) > 0 and coalesce(paid.paid, 0) < coalesce(lines.total, 0)) as part_paid,
  o.booking_id
from public.laundry_orders o
left join public.profiles p on p.id = o.customer_id
left join lateral (
  select sum(l.amount) as total, count(*) as line_count
  from public.laundry_order_lines l where l.order_id = o.id
) lines on true
left join lateral (
  select sum(pm.amount) as paid from public.payments pm
  where (pm.laundry_order_id = o.id or pm.booking_id = o.booking_id) and pm.status = 'paid'
) paid on true
where public.is_laundry_staff() or public.is_desk();

grant select on public.laundry_order_summary to authenticated;
