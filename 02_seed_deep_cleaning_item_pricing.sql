-- 02_seed_deep_cleaning_item_pricing.sql
-- Deep Cleaning item-based fixed pricing seed (BLOCKED until business approval).
--
-- DO NOT RUN in production without explicit approval.
-- This script is transactional and refuses to run while approval values are missing.

begin;

do $$
declare
  v_service_id uuid := '77223407-0ab8-48d5-9bdb-45adc1d5fa80';
  v_slug text := 'deep-clean';
  v_items_title text := 'Choose the rooms to deep clean';

  -- APPROVAL REQUIRED: fill these before running.
  v_dining_minutes int := null;
  v_kitchen_minutes int := null;
  v_garage_minutes int := null;

  -- APPROVAL REQUIRED: confirm/amend these max quantities before running.
  v_bathroom_max int := 15;
  v_dining_max int := 10;
  v_kitchen_max int := 10;
  v_bedroom_max int := 20;
  v_garage_max int := 10;

  v_service record;
begin
  if v_dining_minutes is null or v_kitchen_minutes is null or v_garage_minutes is null then
    raise exception
      'BLOCKED: set approved Dining/Kitchen/Garage durations before running this seed.';
  end if;

  select id, slug, pricing_type
    into v_service
    from public.services
   where id = v_service_id
   for update;

  if not found then
    raise exception 'Deep Cleaning service not found for id %', v_service_id;
  end if;
  if v_service.slug is distinct from v_slug then
    raise exception 'Deep Cleaning service slug mismatch: expected %, got %', v_slug, v_service.slug;
  end if;

  -- Upsert the five approved options by name for this service.
  with approved(display_order, name, description, price, duration_minutes, max_quantity) as (
    values
      (1, 'Bathroom', null, 40000::numeric(10,2), 35, v_bathroom_max),
      (2, 'Dining',   null, 60000::numeric(10,2), v_dining_minutes, v_dining_max),
      (3, 'Kitchen',  null, 80000::numeric(10,2), v_kitchen_minutes, v_kitchen_max),
      (4, 'Bedroom',  null, 50000::numeric(10,2), 25, v_bedroom_max),
      (5, 'Garage',   null, 20000::numeric(10,2), v_garage_minutes, v_garage_max)
  ),
  updated as (
    update public.service_options o
       set description = a.description,
           price = a.price,
           duration_minutes = a.duration_minutes,
           max_quantity = a.max_quantity,
           display_order = a.display_order,
           active = true
      from approved a
     where o.service_id = v_service_id
       and lower(o.name) = lower(a.name)
     returning o.id
  ),
  inserted as (
    insert into public.service_options (
      service_id, name, description, price, duration_minutes, max_quantity, display_order, active
    )
    select v_service_id, a.name, a.description, a.price, a.duration_minutes, a.max_quantity, a.display_order, true
      from approved a
     where not exists (
       select 1 from public.service_options o
        where o.service_id = v_service_id and lower(o.name) = lower(a.name)
     )
    returning id
  )
  update public.service_options
     set active = false
   where service_id = v_service_id
     and id not in (select id from updated union select id from inserted);

  update public.services
     set pricing_type = 'fixed',
         items_title = v_items_title
   where id = v_service_id;
end $$;

-- Verification (run after the block is removed and values are approved):
select s.slug, s.pricing_type, s.items_title, s.price
  from public.services s
 where s.id = '77223407-0ab8-48d5-9bdb-45adc1d5fa80';

select name, price, duration_minutes, max_quantity, display_order, active
  from public.service_options
 where service_id = '77223407-0ab8-48d5-9bdb-45adc1d5fa80'
 order by display_order, name;

commit;
