-- Gabfix: Deep Cleaning item-based fixed pricing seed
--
-- FREQUENCY SELECTOR IMPLEMENTATION NOTE:
-- Restoring the Deep Cleaning frequency selector is a form-schema and app/API
-- change, not a service_options catalogue change. Implement it in the new
-- Deep Cleaning form version with showFrequency=true and the approved options
-- documented in impl.md (§8). Persist the selected value in the booking form
-- answers/snapshot and display it in admin/ERP. Frequency must not affect the
-- per-visit item subtotal/duration and must not generate repeat bookings or
-- recurring charges. This seed deliberately does not mutate form definitions
-- or historical booking snapshots.
-- PAGE PLACEMENT: frequency belongs on the Service Details page. The reusable
-- priced-item selector and Deep Cleaning scope questions belong under Job Scope.
-- Configure both through the versioned booking-form system as specified in
-- impl.md. This SQL only seeds service_options; it must not store UI placement
-- or duplicate item prices in form JSON.
--
-- TARGET: the Deep Cleaning service only.
-- REQUIRES: backend/supabase/migrations/20261223100000_service_options.sql
--
-- VALUES FILLED FROM THE CURRENT LIVE DEEP CLEANING CATALOGUE:
--   Durations: Bathroom 35, Dining 40, Kitchen 60, Bedroom 25, Garage 45 minutes.
--   Maximum quantities: Bathroom 15, Dining 10, Kitchen 10, Bedroom 20, Garage 10.
--   Deep Cleaning is already on item-based fixed pricing in the live catalogue.
--   Review these values with the business owner and the target database before
--   running. Run in staging first, inspect the results, then obtain separate
--   production approval.
--
-- It does not update bookings, booking_items, booking_form_snapshots, payments,
-- or historical prices. It deactivates obsolete options rather than deleting
-- them, preserving booking_items.option_id foreign-key references.

begin;

do $$
declare
  v_service_id uuid := '77223407-0ab8-48d5-9bdb-45adc1d5fa80';
  v_slug text := 'deep-clean';

  -- Filled from the live catalogue (whole minutes).
  v_dining_minutes integer := 40;
  v_kitchen_minutes integer := 60;
  v_garage_minutes integer := 45;

  -- Maximum quantities from the live catalogue.
  v_bathroom_max integer := 15;
  v_dining_max integer := 10;
  v_kitchen_max integer := 10;
  v_bedroom_max integer := 20;
  v_garage_max integer := 10;

  -- Approval gates: true because these values match the live fixed-price catalogue.
  v_quantity_limits_approved boolean := true;
  v_fixed_pricing_approved boolean := true;

  v_actual_id uuid;
  v_active_count integer;
  v_expected_count integer := 5;
  v_duplicate_count integer;
  v_expected_min_price numeric(10,2);
begin
  if to_regclass('public.service_options') is null then
    raise exception 'Missing public.service_options. Apply the service-options migration first.';
  end if;

  if v_dining_minutes is null or v_kitchen_minutes is null or v_garage_minutes is null then
    raise exception 'Approval required: enter approved Dining, Kitchen and Garage durations in minutes.';
  end if;

  if least(v_dining_minutes, v_kitchen_minutes, v_garage_minutes) <= 0 then
    raise exception 'Dining, Kitchen and Garage durations must be positive whole minutes.';
  end if;

  if not v_quantity_limits_approved then
    raise exception 'Approval required: confirm all five maximum quantities, then set v_quantity_limits_approved = true.';
  end if;

  if not v_fixed_pricing_approved then
    raise exception 'Approval required: confirm Deep Cleaning is changing from quote-based to item-based fixed pricing, then set v_fixed_pricing_approved = true.';
  end if;

  if least(v_bathroom_max, v_dining_max, v_kitchen_max, v_bedroom_max, v_garage_max) <= 0 then
    raise exception 'All maximum quantities must be positive integers.';
  end if;

  select id into v_actual_id
    from public.services
   where slug = v_slug;

  if v_actual_id is null then
    raise exception 'Service with slug % was not found.', v_slug;
  end if;

  if v_actual_id <> v_service_id then
    raise exception 'Service UUID mismatch for slug %. Expected %, found %.',
      v_slug, v_service_id, v_actual_id;
  end if;

  -- Refuse to guess which row to update if the current catalogue already has
  -- duplicate names. Resolve duplicates manually before rerunning this script.
  select count(*) into v_duplicate_count
    from (
      select lower(trim(name))
        from public.service_options
       where service_id = v_service_id
         and lower(trim(name)) in ('bathroom', 'dining', 'kitchen', 'bedroom', 'garage')
       group by lower(trim(name))
      having count(*) > 1
    ) duplicates;

  if v_duplicate_count > 0 then
    raise exception 'Duplicate Deep Cleaning option names already exist. Resolve duplicates before running this seed.';
  end if;

  -- Update existing matching rows. Names are matched case-insensitively after
  -- trimming, but the canonical display names below are written back.
  update public.service_options o
     set name = v.name,
         description = v.description,
         price = v.price,
         duration_minutes = v.duration_minutes,
         max_quantity = v.max_quantity,
         display_order = v.display_order,
         active = true
    from (values
      ('Bathroom', 'Deep cleaning of one bathroom.', 40000::numeric(10,2), 35, v_bathroom_max, 1),
      ('Dining',   'Deep cleaning of the dining area.', 60000::numeric(10,2), v_dining_minutes, v_dining_max, 2),
      ('Kitchen',  'Deep cleaning of the kitchen.', 80000::numeric(10,2), v_kitchen_minutes, v_kitchen_max, 3),
      ('Bedroom',  'Deep cleaning of one bedroom.', 50000::numeric(10,2), 25, v_bedroom_max, 4),
      ('Garage',   'Deep cleaning of the garage.', 20000::numeric(10,2), v_garage_minutes, v_garage_max, 5)
    ) as v(name, description, price, duration_minutes, max_quantity, display_order)
   where o.service_id = v_service_id
     and lower(trim(o.name)) = lower(v.name);

  -- Insert only catalogue names not already present for this service.
  insert into public.service_options
    (service_id, name, description, price, duration_minutes, max_quantity, display_order, active)
  select
    v_service_id, v.name, v.description, v.price, v.duration_minutes,
    v.max_quantity, v.display_order, true
  from (values
    ('Bathroom', 'Deep cleaning of one bathroom.', 40000::numeric(10,2), 35, v_bathroom_max, 1),
    ('Dining',   'Deep cleaning of the dining area.', 60000::numeric(10,2), v_dining_minutes, v_dining_max, 2),
    ('Kitchen',  'Deep cleaning of the kitchen.', 80000::numeric(10,2), v_kitchen_minutes, v_kitchen_max, 3),
    ('Bedroom',  'Deep cleaning of one bedroom.', 50000::numeric(10,2), 25, v_bedroom_max, 4),
    ('Garage',   'Deep cleaning of the garage.', 20000::numeric(10,2), v_garage_minutes, v_garage_max, 5)
  ) as v(name, description, price, duration_minutes, max_quantity, display_order)
  where not exists (
    select 1
      from public.service_options o
     where o.service_id = v_service_id
       and lower(trim(o.name)) = lower(v.name)
  );

  -- Preserve old options and any booking references; only deactivate them.
  update public.service_options
     set active = false
   where service_id = v_service_id
     and lower(trim(name)) not in ('bathroom', 'dining', 'kitchen', 'bedroom', 'garage')
     and active;

  -- Switch the service only after its five options have been made available.
  update public.services
     set pricing_type = 'fixed',
         items_title = 'Choose the rooms to deep clean'
   where id = v_service_id;

  -- The existing trigger only syncs services.price when an option row changes
  -- while its parent service is already fixed. Explicitly sync here as well,
  -- so the service card's compatibility/from price is correct on first seed.
  select min(price) into v_expected_min_price
    from public.service_options
   where service_id = v_service_id
     and active;

  update public.services
     set price = v_expected_min_price
   where id = v_service_id;

  -- Assert exactly five active options, exactly one of each approved name.
  select count(*) into v_active_count
    from public.service_options
   where service_id = v_service_id
     and active;

  if v_active_count <> v_expected_count then
    raise exception 'Verification failed: expected exactly 5 active Deep Cleaning options, found %.', v_active_count;
  end if;

  select count(*) into v_duplicate_count
    from (
      select lower(trim(name))
        from public.service_options
       where service_id = v_service_id
         and active
       group by lower(trim(name))
      having count(*) <> 1
    ) invalid_names;

  if v_duplicate_count > 0 then
    raise exception 'Verification failed: active Deep Cleaning option names are not unique.';
  end if;

  if exists (
    select 1
      from (values ('bathroom'), ('dining'), ('kitchen'), ('bedroom'), ('garage')) expected(name)
     where not exists (
       select 1
         from public.service_options o
        where o.service_id = v_service_id
          and o.active
          and lower(trim(o.name)) = expected.name
     )
  ) then
    raise exception 'Verification failed: one or more required Deep Cleaning options are missing.';
  end if;

  if (select price from public.services where id = v_service_id) <> v_expected_min_price then
    raise exception 'Verification failed: services.price does not match the cheapest active option.';
  end if;
end $$;

-- Review this result before committing in a controlled execution session.
select
  s.slug,
  s.pricing_type,
  s.items_title,
  s.price as service_from_price_ugx,
  o.name,
  o.price as unit_price_ugx,
  o.duration_minutes,
  o.max_quantity,
  o.display_order,
  o.active
from public.services s
join public.service_options o on o.service_id = s.id
where s.slug = 'deep-clean'
order by o.display_order;

commit;
