-- H1 / D18: laundry operator workspace.
--
-- D18 keeps laundry walk-in only: no client-app ordering surface, no guest link,
-- no VAT and no commission or job-cost coupling. This migration adds the shop-side
-- pieces the operator needs — order lines, a price list, stage history, an
-- independent LDY-00001 reference and server-computed totals — on top of the
-- laundry_orders / equipment / machine_logs / payments base from Phase 2.
--
-- Write rules: only the laundry_operator role writes laundry data. Manager and
-- admin keep read access (is_laundry_staff() still covers them for selects), and
-- every rule-bearing write goes through the security-definer functions below.

-- Order identity and workflow fields ------------------------------------------

alter table public.laundry_orders
  add column if not exists reference text,
  add column if not exists notes text,
  add column if not exists promised_at timestamptz,
  add column if not exists weight_kg numeric(8, 2)
    check (weight_kg is null or weight_kg >= 0),
  add column if not exists piece_count integer
    check (piece_count is null or piece_count >= 0),
  add column if not exists ready_notified_at timestamptz;

-- LDY-00001 is independent of booking references (GBX-…) and never reused.
create sequence if not exists public.laundry_order_ref_seq start 1;

create or replace function public.new_laundry_reference()
returns text
language sql volatile
set search_path = public, pg_temp
as $$
  select 'LDY-' || lpad(nextval('public.laundry_order_ref_seq')::text, 5, '0');
$$;

do $$
begin
  -- Backfill any pre-workspace rows before the column becomes required.
  if exists (select 1 from public.laundry_orders where reference is null) then
    update public.laundry_orders
    set reference = public.new_laundry_reference()
    where reference is null;
  end if;
end
$$;

alter table public.laundry_orders
  alter column reference set default public.new_laundry_reference(),
  alter column reference set not null;

create unique index if not exists laundry_orders_reference_idx
  on public.laundry_orders (reference);

create index if not exists laundry_orders_promised_idx
  on public.laundry_orders (promised_at)
  where status <> 'delivered';

-- Order lines -----------------------------------------------------------------
-- Prices are snapshotted on the order line, so a later price-list edit only
-- affects new orders.

create table if not exists public.laundry_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.laundry_orders (id) on delete cascade,
  description text not null check (length(btrim(description)) > 0),
  quantity numeric(10, 2) not null check (quantity > 0),
  unit text not null default 'item' check (unit in ('item', 'kg')),
  unit_price numeric(10, 2) not null check (unit_price >= 0),
  amount numeric(10, 2) not null check (amount >= 0),
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists laundry_order_lines_order_idx
  on public.laundry_order_lines (order_id, position);

-- Shop price list -------------------------------------------------------------

create table if not exists public.laundry_price_list (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  unit text not null default 'item' check (unit in ('item', 'kg')),
  unit_price numeric(10, 2) not null check (unit_price >= 0),
  active boolean not null default true,
  sort_order integer not null default 100,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists laundry_price_list_active_idx
  on public.laundry_price_list (active, sort_order, name);

drop trigger if exists laundry_price_list_touch_updated_at on public.laundry_price_list;
create trigger laundry_price_list_touch_updated_at
  before update on public.laundry_price_list
  for each row execute function public.touch_updated_at();

-- Stage history ---------------------------------------------------------------

create table if not exists public.laundry_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.laundry_orders (id) on delete cascade,
  status public.laundry_status not null,
  note text,
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists laundry_order_events_order_idx
  on public.laundry_order_events (order_id, created_at);

-- Local/dev price list. Real shops edit this in the app; the seed only saves
-- the operator from typing a starting list on a fresh database.
insert into public.laundry_price_list (name, unit, unit_price, sort_order)
select seed.name, seed.unit, seed.unit_price, seed.sort_order
from (values
  ('Shirt', 'item', 3000::numeric, 10),
  ('Trouser', 'item', 4000::numeric, 20),
  ('Dress', 'item', 5000::numeric, 30),
  ('Bedsheet', 'item', 6000::numeric, 40),
  ('Duvet', 'item', 10000::numeric, 50),
  ('Wash and fold', 'kg', 5000::numeric, 60)
) as seed(name, unit, unit_price, sort_order)
where not exists (select 1 from public.laundry_price_list);

-- Summary view ----------------------------------------------------------------
-- Totals only ever come from stored lines and payment rows. The view is owned by
-- the migration role and therefore bypasses RLS, so the role gate below is the
-- access control; do not drop it.

create or replace view public.laundry_order_summary as
select
  o.id,
  o.reference,
  o.status,
  o.customer_id,
  o.walk_in_name,
  o.walk_in_phone,
  coalesce(p.full_name, o.walk_in_name, 'Walk-in customer') as customer_name,
  coalesce(p.phone, o.walk_in_phone) as customer_phone,
  o.notes,
  o.promised_at,
  o.weight_kg,
  o.piece_count,
  o.ready_notified_at,
  o.created_by,
  o.picked_up_at,
  o.delivered_at,
  o.created_at,
  o.updated_at,
  coalesce(lines.total, 0)::numeric(10, 2) as total,
  coalesce(lines.line_count, 0)::integer as line_count,
  coalesce(paid.paid, 0)::numeric(10, 2) as paid,
  greatest(coalesce(lines.total, 0) - coalesce(paid.paid, 0), 0)::numeric(10, 2) as balance,
  (
    coalesce(paid.paid, 0) > 0
    and coalesce(paid.paid, 0) < coalesce(lines.total, 0)
  ) as part_paid
from public.laundry_orders o
left join public.profiles p on p.id = o.customer_id
left join lateral (
  select sum(l.amount) as total, count(*) as line_count
  from public.laundry_order_lines l
  where l.order_id = o.id
) lines on true
left join lateral (
  select sum(pm.amount) as paid
  from public.payments pm
  where pm.laundry_order_id = o.id
    and pm.status = 'paid'
) paid on true
where public.is_laundry_staff() or public.is_desk();

grant select on public.laundry_order_summary to authenticated;

-- RLS -------------------------------------------------------------------------

alter table public.laundry_order_lines enable row level security;
alter table public.laundry_price_list enable row level security;
alter table public.laundry_order_events enable row level security;

drop policy if exists "laundry orders write staff" on public.laundry_orders;
drop policy if exists "laundry orders insert operator" on public.laundry_orders;
create policy "laundry orders insert operator" on public.laundry_orders
  for insert to authenticated
  with check (public.auth_role() = 'laundry_operator');

drop policy if exists "laundry orders update operator" on public.laundry_orders;
create policy "laundry orders update operator" on public.laundry_orders
  for update to authenticated
  using (public.auth_role() = 'laundry_operator')
  with check (public.auth_role() = 'laundry_operator');

drop policy if exists "equipment write laundry" on public.equipment;
create policy "equipment write operator" on public.equipment
  for all to authenticated
  using (public.auth_role() = 'laundry_operator')
  with check (public.auth_role() = 'laundry_operator');

drop policy if exists "machine logs write" on public.machine_logs;
create policy "machine logs write operator" on public.machine_logs
  for all to authenticated
  using (public.auth_role() = 'laundry_operator')
  with check (public.auth_role() = 'laundry_operator');

drop policy if exists "payments insert laundry" on public.payments;
create policy "payments insert laundry" on public.payments
  for insert to authenticated
  with check (
    laundry_order_id is not null
    and recorded_by = public.my_profile_id()
    and public.auth_role() = 'laundry_operator'
  );

drop policy if exists "laundry lines read staff" on public.laundry_order_lines;
create policy "laundry lines read staff" on public.laundry_order_lines
  for select to authenticated
  using (public.is_laundry_staff() or public.is_desk());

drop policy if exists "laundry lines write operator" on public.laundry_order_lines;
create policy "laundry lines write operator" on public.laundry_order_lines
  for all to authenticated
  using (public.auth_role() = 'laundry_operator')
  with check (public.auth_role() = 'laundry_operator');

drop policy if exists "laundry price list read staff" on public.laundry_price_list;
create policy "laundry price list read staff" on public.laundry_price_list
  for select to authenticated
  using (public.is_laundry_staff() or public.is_desk());

drop policy if exists "laundry price list write operator" on public.laundry_price_list;
create policy "laundry price list write operator" on public.laundry_price_list
  for all to authenticated
  using (public.auth_role() = 'laundry_operator')
  with check (public.auth_role() = 'laundry_operator');

drop policy if exists "laundry events read staff" on public.laundry_order_events;
create policy "laundry events read staff" on public.laundry_order_events
  for select to authenticated
  using (public.is_laundry_staff() or public.is_desk());

drop policy if exists "laundry events write operator" on public.laundry_order_events;
create policy "laundry events write operator" on public.laundry_order_events
  for all to authenticated
  using (public.auth_role() = 'laundry_operator')
  with check (public.auth_role() = 'laundry_operator');

grant select, insert, update, delete on public.laundry_order_lines to authenticated;
grant select, insert, update, delete on public.laundry_price_list to authenticated;
grant select, insert, update, delete on public.laundry_order_events to authenticated;
grant usage, select on sequence public.laundry_order_ref_seq to authenticated;

-- Server operations -----------------------------------------------------------

-- Shared guard: only the shop operator writes laundry data.
create or replace function public.require_laundry_operator()
returns void
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if public.auth_role() is distinct from 'laundry_operator' then
    raise exception 'Only the laundry operator can change laundry records'
      using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.require_laundry_operator() from public;
grant execute on function public.require_laundry_operator() to authenticated;

-- Internal helpers ------------------------------------------------------------

create or replace function public.laundry_total(p_order uuid)
returns numeric
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(l.amount), 0)::numeric(10, 2)
  from public.laundry_order_lines l
  where l.order_id = p_order;
$$;

create or replace function public.laundry_paid(p_order uuid)
returns numeric
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(p.amount), 0)::numeric(10, 2)
  from public.payments p
  where p.laundry_order_id = p_order
    and p.status = 'paid';
$$;

revoke all on function public.laundry_total(uuid) from public;
revoke all on function public.laundry_paid(uuid) from public;
grant execute on function public.laundry_total(uuid) to authenticated;
grant execute on function public.laundry_paid(uuid) to authenticated;

-- Replace every line on an order from the submitted JSON array. The server is
-- the only writer of `amount`; a client-sent total is ignored.
create or replace function public.laundry_replace_lines(p_order uuid, p_lines jsonb)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_line jsonb;
  v_position integer := 0;
  v_description text;
  v_quantity numeric;
  v_unit text;
  v_unit_price numeric;
begin
  delete from public.laundry_order_lines where order_id = p_order;

  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb))
  loop
    v_description := btrim(coalesce(v_line ->> 'description', ''));
    v_quantity := (v_line ->> 'quantity')::numeric;
    v_unit := coalesce(v_line ->> 'unit', 'item');
    v_unit_price := coalesce((v_line ->> 'unit_price')::numeric, 0);

    if v_description = '' then
      raise exception 'Every laundry line needs a description' using errcode = '22023';
    end if;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Laundry line quantity must be greater than zero' using errcode = '22023';
    end if;
    if v_unit not in ('item', 'kg') then
      raise exception 'Laundry line unit must be item or kg' using errcode = '22023';
    end if;
    if v_unit_price < 0 then
      raise exception 'Laundry line price cannot be negative' using errcode = '22023';
    end if;

    insert into public.laundry_order_lines
      (order_id, description, quantity, unit, unit_price, amount, position)
    values
      (p_order, v_description, v_quantity, v_unit, v_unit_price,
       round(v_quantity * v_unit_price, 2), v_position);
    v_position := v_position + 1;
  end loop;
end;
$$;

revoke all on function public.laundry_replace_lines(uuid, jsonb) from public;

create or replace function public.laundry_create_order(
  p_walk_in_name text default null,
  p_walk_in_phone text default null,
  p_customer_id uuid default null,
  p_notes text default null,
  p_promised_at timestamptz default null,
  p_weight_kg numeric default null,
  p_piece_count integer default null,
  p_lines jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.laundry_orders;
begin
  perform public.require_laundry_operator();

  if nullif(btrim(coalesce(p_walk_in_name, '')), '') is null
     and nullif(btrim(coalesce(p_walk_in_phone, '')), '') is null
     and p_customer_id is null then
    raise exception 'A walk-in name, phone or linked customer is required'
      using errcode = '22023';
  end if;

  if p_weight_kg is not null and p_weight_kg < 0 then
    raise exception 'Weight cannot be negative' using errcode = '22023';
  end if;
  if p_piece_count is not null and p_piece_count < 0 then
    raise exception 'Piece count cannot be negative' using errcode = '22023';
  end if;

  insert into public.laundry_orders
    (customer_id, walk_in_name, walk_in_phone, notes, promised_at,
     weight_kg, piece_count, created_by)
  values
    (p_customer_id, nullif(btrim(coalesce(p_walk_in_name, '')), ''),
     nullif(btrim(coalesce(p_walk_in_phone, '')), ''),
     nullif(btrim(coalesce(p_notes, '')), ''), p_promised_at,
     p_weight_kg, p_piece_count, public.my_profile_id())
  returning * into v_order;

  perform public.laundry_replace_lines(v_order.id, p_lines);

  insert into public.laundry_order_events (order_id, status, note, actor_id)
  values (v_order.id, 'received', 'Order created', public.my_profile_id());

  return jsonb_build_object(
    'id', v_order.id,
    'reference', v_order.reference,
    'total', public.laundry_total(v_order.id),
    'paid', public.laundry_paid(v_order.id),
    'balance', greatest(public.laundry_total(v_order.id) - public.laundry_paid(v_order.id), 0)
  );
end;
$$;

revoke all on function public.laundry_create_order(text, text, uuid, text, timestamptz, numeric, integer, jsonb) from public;
grant execute on function public.laundry_create_order(text, text, uuid, text, timestamptz, numeric, integer, jsonb) to authenticated;

create or replace function public.laundry_update_order(
  p_order uuid,
  p_walk_in_name text default null,
  p_walk_in_phone text default null,
  p_customer_id uuid default null,
  p_notes text default null,
  p_promised_at timestamptz default null,
  p_weight_kg numeric default null,
  p_piece_count integer default null,
  p_lines jsonb default null
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.laundry_orders;
begin
  perform public.require_laundry_operator();

  select * into v_order from public.laundry_orders where id = p_order for update;
  if not found then
    raise exception 'Laundry order not found' using errcode = 'P0002';
  end if;
  if v_order.status = 'delivered' then
    raise exception 'A delivered laundry order cannot be edited' using errcode = '22023';
  end if;

  update public.laundry_orders
  set
    customer_id = p_customer_id,
    walk_in_name = nullif(btrim(coalesce(p_walk_in_name, '')), ''),
    walk_in_phone = nullif(btrim(coalesce(p_walk_in_phone, '')), ''),
    notes = nullif(btrim(coalesce(p_notes, '')), ''),
    promised_at = p_promised_at,
    weight_kg = p_weight_kg,
    piece_count = p_piece_count
  where id = p_order;

  if p_lines is not null then
    perform public.laundry_replace_lines(p_order, p_lines);
  end if;

  return jsonb_build_object(
    'id', p_order,
    'reference', v_order.reference,
    'total', public.laundry_total(p_order),
    'paid', public.laundry_paid(p_order),
    'balance', greatest(public.laundry_total(p_order) - public.laundry_paid(p_order), 0)
  );
end;
$$;

revoke all on function public.laundry_update_order(uuid, text, text, uuid, text, timestamptz, numeric, integer, jsonb) from public;
grant execute on function public.laundry_update_order(uuid, text, text, uuid, text, timestamptz, numeric, integer, jsonb) to authenticated;

create or replace function public.laundry_set_stage(
  p_order uuid,
  p_status public.laundry_status,
  p_note text default null
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.laundry_orders;
  v_from integer;
  v_to integer;
begin
  perform public.require_laundry_operator();

  select * into v_order from public.laundry_orders where id = p_order for update;
  if not found then
    raise exception 'Laundry order not found' using errcode = 'P0002';
  end if;
  if v_order.status = 'delivered' then
    raise exception 'Delivered is the final laundry stage' using errcode = '22023';
  end if;

  v_from := case v_order.status
    when 'received' then 1 when 'washing' then 2 when 'drying' then 3
    when 'ready' then 4 when 'delivered' then 5 end;
  v_to := case p_status
    when 'received' then 1 when 'washing' then 2 when 'drying' then 3
    when 'ready' then 4 when 'delivered' then 5 end;

  if v_to <> v_from + 1 then
    raise exception 'Laundry stages move forward one step at a time'
      using errcode = '22023';
  end if;

  update public.laundry_orders
  set
    status = p_status,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end
  where id = p_order;

  insert into public.laundry_order_events (order_id, status, note, actor_id)
  values (p_order, p_status, nullif(btrim(coalesce(p_note, '')), ''), public.my_profile_id());

  return jsonb_build_object(
    'id', p_order,
    'reference', v_order.reference,
    'status', p_status,
    'total', public.laundry_total(p_order),
    'paid', public.laundry_paid(p_order),
    'balance', greatest(public.laundry_total(p_order) - public.laundry_paid(p_order), 0)
  );
end;
$$;

revoke all on function public.laundry_set_stage(uuid, public.laundry_status, text) from public;
grant execute on function public.laundry_set_stage(uuid, public.laundry_status, text) to authenticated;

create or replace function public.laundry_mark_ready_notified(p_order uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.laundry_orders;
begin
  perform public.require_laundry_operator();

  select * into v_order from public.laundry_orders where id = p_order for update;
  if not found then
    raise exception 'Laundry order not found' using errcode = 'P0002';
  end if;
  if v_order.status not in ('ready', 'delivered') then
    raise exception 'The order is not ready yet' using errcode = '22023';
  end if;

  update public.laundry_orders
  set ready_notified_at = coalesce(ready_notified_at, now())
  where id = p_order;

  return jsonb_build_object('id', p_order, 'ready_notified_at', coalesce(v_order.ready_notified_at, now()));
end;
$$;

revoke all on function public.laundry_mark_ready_notified(uuid) from public;
grant execute on function public.laundry_mark_ready_notified(uuid) to authenticated;

create or replace function public.laundry_record_payment(
  p_order uuid,
  p_amount numeric,
  p_method public.payment_method,
  p_note text default null
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.laundry_orders;
  v_total numeric;
  v_paid numeric;
  v_balance numeric;
begin
  perform public.require_laundry_operator();

  select * into v_order from public.laundry_orders where id = p_order for update;
  if not found then
    raise exception 'Laundry order not found' using errcode = 'P0002';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be greater than zero' using errcode = '22023';
  end if;

  v_total := public.laundry_total(p_order);
  v_paid := public.laundry_paid(p_order);
  v_balance := greatest(v_total - v_paid, 0);

  if p_amount > v_balance then
    raise exception 'Payment exceeds the outstanding laundry balance'
      using errcode = '22023';
  end if;

  insert into public.payments
    (booking_id, laundry_order_id, amount, method, status, recorded_by, paid_at)
  values
    (null, p_order, p_amount, p_method, 'paid', public.my_profile_id(), now());

  insert into public.laundry_order_events (order_id, status, note, actor_id)
  values (p_order, v_order.status,
    concat('Payment ', p_method::text, coalesce(': ' || nullif(btrim(p_note), ''), '')),
    public.my_profile_id());

  return jsonb_build_object(
    'id', p_order,
    'reference', v_order.reference,
    'total', v_total,
    'paid', v_paid + p_amount,
    'balance', greatest(v_total - v_paid - p_amount, 0),
    'status', v_order.status
  );
end;
$$;

revoke all on function public.laundry_record_payment(uuid, numeric, public.payment_method, text) from public;
grant execute on function public.laundry_record_payment(uuid, numeric, public.payment_method, text) to authenticated;

-- Ticket payload. Deliberately has no VAT, technician, booking or guest fields.
create or replace function public.laundry_ticket(p_order uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.laundry_order_summary;
  v_lines jsonb;
begin
  if not (public.is_laundry_staff() or public.is_desk()) then
    raise exception 'Not allowed to read this laundry ticket' using errcode = '42501';
  end if;

  select * into v_row from public.laundry_order_summary where id = p_order;
  if not found then
    raise exception 'Laundry order not found' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'description', l.description,
    'quantity', l.quantity,
    'unit', l.unit,
    'unit_price', l.unit_price,
    'amount', l.amount
  ) order by l.position), '[]'::jsonb)
  into v_lines
  from public.laundry_order_lines l
  where l.order_id = p_order;

  return jsonb_build_object(
    'shop', jsonb_build_object(
      'name', 'Gabfix Laundry',
      'phone', '+256 787 000 000'
    ),
    'reference', v_row.reference,
    'customer_name', v_row.customer_name,
    'customer_phone', v_row.customer_phone,
    'created_at', v_row.created_at,
    'promised_at', v_row.promised_at,
    'notes', v_row.notes,
    'status', v_row.status,
    'lines', v_lines,
    'total', v_row.total,
    'paid', v_row.paid,
    'balance', v_row.balance,
    'part_paid', v_row.part_paid
  );
end;
$$;

revoke all on function public.laundry_ticket(uuid) from public;
grant execute on function public.laundry_ticket(uuid) to authenticated;

comment on table public.laundry_order_lines is
  'Snapshotted laundry order lines. Total is derived from amount, never stored on the order.';
comment on column public.laundry_orders.reference is
  'Shop-facing LDY-00001 reference, independent of booking references.';
