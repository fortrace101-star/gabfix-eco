-- GabFix Script A: changes that need no code.
-- Carpet, Mattress, Sofas, Dining Chairs, Curtains (priced items),
-- Move-In / Move-Out (size pricing + extras), Handyman & Repairs + TV Installation.
--
-- Built from the export of 2026-12-30. Runs as ONE transaction: it either applies
-- completely or changes nothing. It stops if any of these forms changed since the
-- export, so running it twice does nothing the second time.
-- Run in the Supabase SQL editor.

begin;

-- Publish a new form version, but only on top of the version that was exported.
create function pg_temp.publish(p_slug text, p_expected int, p_schema jsonb)
returns void language plpgsql as $$
declare v_service uuid; v_form uuid; v_version int;
begin
  select id into strict v_service from public.services where slug = p_slug;
  select id, version into v_form, v_version
    from public.service_form_definitions
   where service_id = v_service and is_current
   for update;
  if v_form is null or v_version <> p_expected then
    raise exception 'Form for % is version %, expected %. Nothing was changed.',
      p_slug, v_version, p_expected;
  end if;
  update public.service_form_definitions set is_current = false where id = v_form;
  insert into public.service_form_definitions (service_id, version, is_current, schema)
  values (v_service, v_version + 1, true,
          jsonb_set(p_schema, '{version}', to_jsonb(v_version + 1)));
end $$;

create function pg_temp.current_schema_of(p_slug text)
returns jsonb language sql as $$
  select f.schema from public.service_form_definitions f
  join public.services s on s.id = f.service_id
  where s.slug = p_slug and f.is_current
$$;

-- Remove some fields, then put one new field at the top of the first section.
create function pg_temp.swap_fields(p_schema jsonb, p_remove text[], p_new jsonb)
returns jsonb language sql as $$
  select jsonb_set(p_schema, '{sections}', (
    select jsonb_agg(
             jsonb_set(sec, '{fields}',
               (case when n = 1 then jsonb_build_array(p_new) else '[]'::jsonb end) ||
               coalesce((select jsonb_agg(f order by m)
                           from jsonb_array_elements(sec->'fields') with ordinality x(f, m)
                          where not (f->>'id' = any(p_remove))), '[]'::jsonb))
             order by n)
      from jsonb_array_elements(p_schema->'sections') with ordinality y(sec, n)))
$$;

-- Add priced items, make the service fixed, and publish the matching form.
create function pg_temp.to_items(
  p_slug text, p_expected int, p_title text, p_remove text[], p_items jsonb)
returns void language plpgsql as $$
declare v_service uuid; v_options jsonb;
begin
  select id into strict v_service from public.services where slug = p_slug;
  if exists (select 1 from public.service_options where service_id = v_service and active) then
    raise exception '% already has active priced items. Nothing was changed.', p_slug;
  end if;

  if (select count(*)
        from jsonb_array_elements(pg_temp.current_schema_of(p_slug)->'sections') sec,
             jsonb_array_elements(sec->'fields') f
       where f->>'id' = any(p_remove)) <> cardinality(p_remove) then
    raise exception 'A question to replace on % was not found. Nothing was changed.', p_slug;
  end if;

  update public.services set pricing_type = 'fixed', items_title = p_title
   where id = v_service;

  insert into public.service_options
    (service_id, name, price, duration_minutes, max_quantity, display_order, active)
  select v_service, i->>'name', (i->>'price')::numeric, (i->>'minutes')::int,
         (i->>'max')::int, n, true
    from jsonb_array_elements(p_items) with ordinality x(i, n);

  select jsonb_agg(jsonb_build_object(
           'id', id, 'label', name, 'price', price,
           'minutes', duration_minutes, 'maxQuantity', max_quantity)
           order by display_order)
    into v_options
    from public.service_options where service_id = v_service and active;

  perform pg_temp.publish(p_slug, p_expected, pg_temp.swap_fields(
    pg_temp.current_schema_of(p_slug), p_remove,
    jsonb_build_object('id', 'items', 'type', 'priced_item_selector',
      'label', p_title, 'required', true, 'options', v_options)));
end $$;

select pg_temp.to_items('carpet-clean', 10, 'Choose your carpet sizes', array['rugs'], '[
  {"name":"Small carpet","price":30000,"minutes":30,"max":10},
  {"name":"Medium carpet","price":50000,"minutes":45,"max":10},
  {"name":"Large carpet","price":70000,"minutes":60,"max":10},
  {"name":"Extra large carpet","price":100000,"minutes":90,"max":10}]');

select pg_temp.to_items('mattress-cleaning', 2, 'Choose your mattress sizes', array['mattresses','size'], '[
  {"name":"4x4 mattress","price":30000,"minutes":45,"max":10},
  {"name":"5x6 mattress","price":50000,"minutes":60,"max":10},
  {"name":"6x6 mattress","price":80000,"minutes":60,"max":10},
  {"name":"Bedframe & Headboard","price":50000,"minutes":45,"max":10}]');

select pg_temp.to_items('sofa-clean', 2, 'Choose your sofa size', array['sofas'], '[
  {"name":"1-6 seater","price":150000,"minutes":120,"max":5},
  {"name":"7-12 seater","price":250000,"minutes":240,"max":5}]');
-- The 25,000 extra seat comes in Script B: without a code rule, customers could
-- book it on its own and pay less than the 1-6 bracket.

select pg_temp.to_items('dining-chairs-clean', 2, 'Choose your dining set', array['chairs'], '[
  {"name":"1-4 chairs","price":50000,"minutes":45,"max":5},
  {"name":"5-8 chairs","price":60000,"minutes":60,"max":5},
  {"name":"9-12 chairs","price":90000,"minutes":90,"max":5}]');

select pg_temp.to_items('curtains-cleaning', 2, 'Choose your curtains', array['panels'], '[
  {"name":"Large curtain","price":20000,"minutes":30,"max":50},
  {"name":"Medium curtain","price":15000,"minutes":25,"max":50},
  {"name":"Net","price":10000,"minutes":20,"max":50}]');

-- Move-In / Move-Out: the chosen size sets the price.
-- Office and Double Storey (quote) come in Script B, after the code change.
update public.services set pricing_type = 'fixed', price = 450000
 where slug = 'move-out-clean';

select pg_temp.publish('move-out-clean', 2,
  jsonb_set(
    -- size question replaces the bedroom counter, just after "Moving in or out?"
    jsonb_set(s, '{sections,0,fields}', (
      select jsonb_agg(
               case when f->>'id' = 'bedrooms' then '{
                 "id":"property-size","type":"select","label":"Property size","required":true,
                 "options":[
                   {"id":"1-bed","label":"1 Bedroom House","price":450000},
                   {"id":"2-bed","label":"2 Bedroom House","price":650000},
                   {"id":"3-bed","label":"3 Bedroom House","price":900000},
                   {"id":"4-bed","label":"4 Bedroom House","price":1200000},
                   {"id":"5-bed","label":"5 Bedroom House","price":1600000}]}'::jsonb
               else f end order by n)
        from jsonb_array_elements(s->'sections'->0->'fields') with ordinality x(f, n))),
    '{booking,extras}', coalesce(s#>'{booking,extras}', '{}'::jsonb) || '{
      "enabled": true,
      "items": [
        {"id":"handyman-services","icon":"wrench","name":"Handyman Services","description":"Small fixes during your move","price":80000,"minutes":60,"active":true},
        {"id":"home-deep-clean","icon":"sparkles","name":"Home Deep Clean","description":"A deep clean of the home","price":200000,"minutes":240,"active":true},
        {"id":"furniture-cleaning","icon":"sofa","name":"Furniture Cleaning","description":"Cleaning of sofas and other furniture","price":100000,"minutes":90,"active":true},
        {"id":"pest-control","icon":"bug","name":"Pest Control","description":"Treatment against household pests","price":100000,"minutes":60,"active":true}
      ]}'::jsonb))
from (select pg_temp.current_schema_of('move-out-clean') as s) q;

-- Handyman & Repairs: reuse the hidden "repairs" category and move TV Installation.
do $$
declare v_category uuid;
begin
  update public.categories set name = 'Handyman & Repairs', active = true
   where slug = 'repairs' returning id into v_category;
  if v_category is null then
    raise exception 'Category "repairs" not found. Nothing was changed.';
  end if;
  update public.services set category_id = v_category, price = 80000
   where slug = 'electrical-works' and name ilike 'TV %';
  if not found then
    raise exception 'TV Installation service not found. Nothing was changed.';
  end if;
end $$;

commit;

-- Check the result.
select c.name as category, s.name as service, s.pricing_type, s.price, f.version as form_version,
       coalesce((select string_agg(o.name || ' = ' || o.price::bigint, ', ' order by o.display_order)
                   from public.service_options o
                  where o.service_id = s.id and o.active), '') as items
  from public.services s
  join public.categories c on c.id = s.category_id
  join public.service_form_definitions f on f.service_id = s.id and f.is_current
 where s.slug in ('carpet-clean','mattress-cleaning','sofa-clean','dining-chairs-clean',
                  'curtains-cleaning','move-out-clean','electrical-works')
 order by 1, 2;
