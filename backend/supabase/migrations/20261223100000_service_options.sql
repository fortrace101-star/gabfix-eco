-- Size-based fixed pricing (item-based fixed pricing), 23 Dec 2026.
--
-- A fixed-price service can be priced by a list of items (sizes, types or units).
-- The customer picks items and quantities; the total is the sum of item price x
-- quantity, plus add-ons, minus promo. Hourly and quote services are unchanged,
-- and so are fixed services with no items.
--
-- Additive only: no existing row changes until the desk adds items to a service.

create table public.service_options (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services (id) on delete cascade,
  name text not null,
  description text,
  price numeric(10, 2) not null check (price >= 0),
  duration_minutes int not null check (duration_minutes > 0),
  max_quantity int not null default 10 check (max_quantity > 0),
  display_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index service_options_service_active_idx
  on public.service_options (service_id, active, display_order);

-- Step title the customer app shows for the items step, e.g. "Choose your mattress size".
alter table public.services add column if not exists items_title text;

-- A booking line keeps the item name and unit price it was made with. The FK is
-- `on delete restrict` so an item used by a booking can never be deleted; the desk
-- deactivates it instead.
alter table public.booking_items
  add column if not exists option_id uuid references public.service_options (id) on delete restrict,
  add column if not exists option_name text;

alter table public.service_options enable row level security;

create policy "service options read" on public.service_options
  for select to authenticated using (true);

create policy "service options write" on public.service_options
  for all to authenticated
  using (public.has_capability('manage_catalogue'))
  with check (public.has_capability('manage_catalogue'));

grant select, insert, update, delete on table public.service_options to authenticated;

-- `services.price` mirrors the cheapest active item on a fixed service, so older
-- screens and cards stay sensible. When no active item remains, the price stays
-- as it is: the service falls back to its single price without a data loss.
create or replace function public.sync_service_price_from_options()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_service uuid;
begin
  foreach v_service in array array[
    (case when tg_op in ('INSERT', 'UPDATE') then new.service_id end),
    (case when tg_op in ('UPDATE', 'DELETE') then old.service_id end)
  ] loop
    if v_service is null then
      continue;
    end if;

    if (select pricing_type from public.services where id = v_service) = 'fixed' then
      update public.services s
         set price = (
           select min(o.price)
             from public.service_options o
            where o.service_id = v_service
              and o.active
         )
       where s.id = v_service
         and exists (
           select 1
             from public.service_options o
            where o.service_id = v_service
              and o.active
         );
    end if;
  end loop;

  return coalesce(new, old);
end;
$$;

revoke all on function public.sync_service_price_from_options() from public;

drop trigger if exists service_options_sync_price on public.service_options;
create trigger service_options_sync_price
  after insert or update or delete on public.service_options
  for each row execute function public.sync_service_price_from_options();
