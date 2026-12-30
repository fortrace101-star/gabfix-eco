-- GabFix Script B: run only AFTER the code release.
-- Needs: Script A, migration 20261231100000, the new API, admin web and app.
-- One transaction: applies completely or changes nothing.

begin;

do $$ begin
  if to_regprocedure('public.add_extra_hours(uuid,int)') is null then
    raise exception 'Apply migration 20261231100000 first. Nothing was changed.';
  end if;
end $$;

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


-- Replace one field (by id) with zero or more fields.
create function pg_temp.replace_field(p_schema jsonb, p_id text, p_new jsonb)
returns jsonb language plpgsql as $$
declare v jsonb;
begin
  if not exists (select 1 from jsonb_array_elements(p_schema->'sections') s,
                 jsonb_array_elements(s->'fields') f where f->>'id' = p_id) then
    raise exception 'Question % not found in form %. Nothing was changed.', p_id, p_schema->>'id';
  end if;
  select jsonb_set(p_schema, '{sections}', jsonb_agg(
           jsonb_set(sec, '{fields}', coalesce((
             select jsonb_agg(x.item order by m, k)
               from jsonb_array_elements(sec->'fields') with ordinality a(f, m),
                    lateral jsonb_array_elements(
                      case when f->>'id' = p_id then p_new else jsonb_build_array(f) end
                    ) with ordinality x(item, k)), '[]'::jsonb))
           order by n))
    into v
    from jsonb_array_elements(p_schema->'sections') with ordinality y(sec, n);
  return v;
end $$;

-- Single-choice question: [id, label, price] rows, then an optional quote band.
create function pg_temp.bands(p_id text, p_label text, p_rows jsonb, p_quote text default null)
returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'type', 'select', 'label', p_label, 'required', true,
    'options',
    (select jsonb_agg(jsonb_build_object('id', r->>0, 'label', r->>1, 'price', (r->>2)::int) order by n)
       from jsonb_array_elements(p_rows) with ordinality x(r, n))
    || case when p_quote is null then '[]'::jsonb
            else jsonb_build_array(jsonb_build_object('id','quote','label',p_quote,'flagsQuote',true)) end)
$$;

-- Insert items and return them as form options.
create function pg_temp.add_items(p_slug text, p_items jsonb)
returns jsonb language plpgsql as $$
declare v_service uuid; v_id uuid; v_out jsonb := '[]'; i jsonb; n int;
begin
  select id into strict v_service from public.services where slug = p_slug;
  select coalesce(max(display_order), 0) into n from public.service_options where service_id = v_service;
  for i in select * from jsonb_array_elements(p_items) loop
    n := n + 1;
    insert into public.service_options
      (service_id, name, price, duration_minutes, max_quantity, display_order, active)
    values (v_service, i->>'name', (i->>'price')::numeric, (i->>'minutes')::int,
            (i->>'max')::int, n, true)
    returning id into v_id;
    v_out := v_out || jsonb_build_object('id', v_id, 'label', i->>'name',
      'price', (i->>'price')::numeric, 'minutes', (i->>'minutes')::int,
      'maxQuantity', (i->>'max')::int);
  end loop;
  return v_out;
end $$;

create function pg_temp.selector(p_id text, p_label text, p_options jsonb, p_show jsonb default null)
returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('id', p_id, 'type', 'priced_item_selector',
    'label', p_label, 'required', true, 'showIf', p_show)) || jsonb_build_object('options', p_options)
$$;

create function pg_temp.with_technicians(p_schema jsonb)
returns jsonb language sql as $$
  select jsonb_set(p_schema, '{booking}',
    coalesce(p_schema->'booking', '{}'::jsonb) || jsonb_build_object('details',
      coalesce(p_schema#>'{booking,details}', '{}'::jsonb) || jsonb_build_object(
        'technicians', jsonb_build_object('enabled', true, 'max', 4, 'extraHourRate', 50000),
        'materialsHint', 'Parts are charged separately after the job.',
        'fixedPriceNote', 'Covers the first hour per technician. Extra hours are 50,000 each.')))
$$;

-- 1. Deep Cleaning ---------------------------------------------------------
do $$
declare v_service uuid; v_apartment jsonb; v_bungalow jsonb; s jsonb;
begin
  select id into strict v_service from public.services where slug = 'deep-clean';
  update public.service_options set active = false where service_id = v_service and active;
  v_apartment := pg_temp.add_items('deep-clean', '[
    {"name":"Bathroom","price":40000,"minutes":35,"max":15},
    {"name":"Dining","price":60000,"minutes":40,"max":10},
    {"name":"Kitchen","price":80000,"minutes":60,"max":10},
    {"name":"Bedroom","price":80000,"minutes":25,"max":20},
    {"name":"Boys Quarter Room","price":30000,"minutes":30,"max":5},
    {"name":"Garage","price":20000,"minutes":45,"max":10}]');
  v_bungalow := pg_temp.add_items('deep-clean', '[
    {"name":"Bathroom","price":30000,"minutes":35,"max":15},
    {"name":"Dining","price":50000,"minutes":40,"max":10},
    {"name":"Kitchen","price":50000,"minutes":60,"max":10},
    {"name":"Bedroom","price":50000,"minutes":25,"max":20},
    {"name":"Boys Quarter Room","price":30000,"minutes":30,"max":5},
    {"name":"Garage","price":20000,"minutes":45,"max":10}]');
  s := pg_temp.replace_field(pg_temp.current_schema_of('deep-clean'), 'property', '[{
    "id":"property","type":"select","label":"Type of property","required":true,
    "options":[{"id":"apartment","label":"Apartment"},{"id":"bungalow","label":"Bungalow"},
               {"id":"other","label":"Other"}]}]');
  s := pg_temp.replace_field(s, 'priced_item_selector_1', jsonb_build_array(
    pg_temp.selector('rooms-apartment', 'Rooms to deep clean', v_apartment,
      '{"fieldId":"property","op":"in","value":["apartment","other"]}'),
    pg_temp.selector('rooms-bungalow', 'Rooms to deep clean', v_bungalow,
      '{"fieldId":"property","op":"eq","value":"bungalow"}')));
  perform pg_temp.publish('deep-clean', 10, s);
end $$;

-- 2. Basic and Office Cleaning need no data change: the rates (30,000 and
--    45,000 per hour, per cleaner) are already on the services.

-- 3. Sofas: the extra seat, only together with a bracket.
do $$
declare v_extra jsonb; v_brackets jsonb; s jsonb;
begin
  s := pg_temp.current_schema_of('sofa-clean');
  select f->'options' into strict v_brackets
    from jsonb_array_elements(s->'sections') sec, jsonb_array_elements(sec->'fields') f
   where f->>'id' = 'items';
  v_extra := pg_temp.add_items('sofa-clean', '[{"name":"Extra seat","price":25000,"minutes":20,"max":20}]');
  v_extra := jsonb_set(v_extra, '{0,requires}', (select jsonb_agg(o->'id') from jsonb_array_elements(v_brackets) o));
  update public.service_options set is_addon = true where id = (v_extra->0->>'id')::uuid;
  s := pg_temp.replace_field(s, 'items', jsonb_build_array(
    pg_temp.selector('items', 'Choose your sofa size', v_brackets || v_extra)));
  perform pg_temp.publish('sofa-clean', 3, s);
end $$;

-- 4. Area / size bands (were quote). Prices are PLACEHOLDERS.
update public.services set pricing_type = 'fixed', price = 300000 where slug = 'post-construction-clean';
select pg_temp.publish('post-construction-clean', 2, pg_temp.replace_field(
  pg_temp.current_schema_of('post-construction-clean'), 'area', jsonb_build_array(pg_temp.bands(
    'area-band', 'Floor area', '[["0-100","0 to 100 sqm",300000],["101-200","101 to 200 sqm",500000],
    ["201-350","201 to 350 sqm",800000]]', 'Above 350 sqm (request a quote)'))));

update public.services set pricing_type = 'fixed', price = 100000 where slug = 'pavers-clean';
select pg_temp.publish('pavers-clean', 2, pg_temp.replace_field(
  pg_temp.current_schema_of('pavers-clean'), 'area', jsonb_build_array(pg_temp.bands(
    'area-band', 'Area to clean', '[["0-50","0 to 50 sqm",100000],["51-150","51 to 150 sqm",200000],
    ["151-300","151 to 300 sqm",350000]]', 'Above 300 sqm (request a quote)'))));

update public.services set pricing_type = 'fixed', price = 80000 where slug = 'gutter-clean';
select pg_temp.publish('gutter-clean', 2, pg_temp.replace_field(
  pg_temp.current_schema_of('gutter-clean'), 'length', jsonb_build_array(pg_temp.bands(
    'length-band', 'Gutter length', '[["0-20","0 to 20 m",80000],["21-40","21 to 40 m",120000],
    ["41-60","41 to 60 m",160000],["61-100","61 to 100 m",220000]]', 'Above 100 m (request a quote)'))));

update public.services set pricing_type = 'fixed', price = 200000 where slug = 'pavers-laying';
select pg_temp.publish('pavers-laying', 2, pg_temp.replace_field(
  pg_temp.current_schema_of('pavers-laying'), 'area', jsonb_build_array(pg_temp.bands(
    'area-band', 'Roof area', '[["0-100","0 to 100 sqm",200000],["101-150","101 to 150 sqm",280000],
    ["151-200","151 to 200 sqm",360000]]', 'Above 200 sqm (request a quote)'))));

update public.services set pricing_type = 'fixed', price = 150000 where slug = 'swimming-pool-clean';
select pg_temp.publish('swimming-pool-clean', 2, pg_temp.replace_field(
  pg_temp.current_schema_of('swimming-pool-clean'), 'size', jsonb_build_array(pg_temp.bands(
    'size-band', 'Pool size', '[["0-50","0 to 50 sqm",150000],["51-100","51 to 100 sqm",220000],
    ["101-200","101 to 200 sqm",350000]]', 'Above 200 sqm (request a quote)'))));

-- 5. Fumigation --------------------------------------------------------------
do $$
declare v_in jsonb; v_out jsonb; s jsonb; i int;
  sizes text[] := array['Single Room','Double Room','2 Bedroom','3 Bedroom','4 Bedroom','5 Bedroom','6 Bedroom'];
  inside int[] := array[100000,150000,200000,250000,300000,350000,400000];
  outside int[] := array[0,0,100000,100000,100000,100000,100000];
  a jsonb := '[]'; b jsonb := '[]';
begin
  for i in 1..7 loop
    a := a || jsonb_build_object('name', sizes[i] || ' (inside)', 'price', inside[i], 'minutes', 60 + 15*i, 'max', 1);
    b := b || jsonb_build_object('name', sizes[i] || ' (outside)', 'price', outside[i], 'minutes', 30, 'max', 1);
  end loop;
  update public.services set pricing_type = 'fixed', items_title = 'Choose your property size'
   where slug = 'fumigation';
  v_in  := pg_temp.add_items('fumigation', a);
  v_out := pg_temp.add_items('fumigation', b);
  update public.service_options set is_addon = true
   where id in (select (o->>'id')::uuid from jsonb_array_elements(v_out) o where (o->>'price')::numeric = 0);
  -- Free outside treatment only comes with the same size inside.
  for i in 0..1 loop
    v_out := jsonb_set(v_out, array[i::text, 'requires'], jsonb_build_array(v_in->i->'id'));
  end loop;

  s := pg_temp.replace_field(pg_temp.current_schema_of('fumigation'), 'rooms', jsonb_build_array(
    '{"id":"property-type","type":"select","label":"Type of property","required":true,"options":[
       {"id":"home","label":"Home"},
       {"id":"large-house","label":"Large House (request a quote)","flagsQuote":true},
       {"id":"public","label":"Office / School / Public Facility (quote)","flagsQuote":true},
       {"id":"warehouse","label":"Warehouse (request a quote)","flagsQuote":true}]}'::jsonb,
    '{"id":"areas","type":"multiselect","label":"Where should we fumigate?","required":true,
      "showIf":{"fieldId":"property-type","op":"eq","value":"home"},
      "options":[{"id":"inside","label":"Inside"},{"id":"outside","label":"Outside"}]}'::jsonb,
    pg_temp.selector('size-inside', 'Inside: property size', v_in,
      '{"fieldId":"areas","op":"in","value":["inside"]}'),
    pg_temp.selector('size-outside', 'Outside: property size', v_out,
      '{"fieldId":"areas","op":"in","value":["outside"]}')));
  -- "Severe" would now force a quote; only the property types above should.
  s := pg_temp.replace_field(s, 'severity', (
    select jsonb_build_array(jsonb_set(f, '{options}',
             (select jsonb_agg(o - 'flagsQuote' order by n)
                from jsonb_array_elements(f->'options') with ordinality x(o, n))))
      from jsonb_array_elements(s->'sections') sec, jsonb_array_elements(sec->'fields') f
     where f->>'id' = 'severity'));
  s := jsonb_set(s, '{booking,extras}', coalesce(s#>'{booking,extras}', '{}'::jsonb) || '{"enabled":true,"items":[
    {"id":"basic-cleaning","icon":"sparkles","name":"Basic Cleaning","description":"A routine clean","price":100000,"minutes":120,"active":true},
    {"id":"deep-cleaning","icon":"sparkles","name":"Deep Cleaning","description":"A thorough clean","price":200000,"minutes":240,"active":true}]}'::jsonb);
  perform pg_temp.publish('fumigation', 4, s);
  update public.services set price = 100000 where slug = 'fumigation';
end $$;

-- 6. Move-In / Move-Out: add the two quote choices.
select pg_temp.publish('move-out-clean', 3, pg_temp.replace_field(
  pg_temp.current_schema_of('move-out-clean'), 'property-size', (
    select jsonb_build_array(jsonb_set(f, '{options}', f->'options' || '[
      {"id":"office","label":"Office (request a quote)","flagsQuote":true},
      {"id":"double-storey","label":"Double Storey (request a quote)","flagsQuote":true}]'::jsonb))
      from jsonb_array_elements(pg_temp.current_schema_of('move-out-clean')->'sections') sec,
           jsonb_array_elements(sec->'fields') f
     where f->>'id' = 'property-size')));

-- 7. Electrical and plumbing at the handyman rate, with technicians.
update public.services set pricing_type = 'fixed', price = 80000
 where slug in ('light-installation','plumbing-works','handyman-works','electrical-works',
                'leakage-repair','tap-mixer-repairs','toilet-repair');

select pg_temp.publish('light-installation', 2, pg_temp.with_technicians(pg_temp.current_schema_of('light-installation')));
select pg_temp.publish('handyman-works',     2, pg_temp.with_technicians(pg_temp.current_schema_of('handyman-works')));
select pg_temp.publish('electrical-works',   2, pg_temp.with_technicians(pg_temp.current_schema_of('electrical-works')));
select pg_temp.publish('leakage-repair',     2, pg_temp.with_technicians(pg_temp.current_schema_of('leakage-repair')));
select pg_temp.publish('tap-mixer-repairs',  2, pg_temp.with_technicians(pg_temp.current_schema_of('tap-mixer-repairs')));
select pg_temp.publish('toilet-repair',      2, pg_temp.with_technicians(pg_temp.current_schema_of('toilet-repair')));
select pg_temp.publish('plumbing-works', 2, pg_temp.with_technicians(pg_temp.replace_field(
  pg_temp.current_schema_of('plumbing-works'), 'circuits', '[{
    "id":"circuits","type":"select","label":"Number of circuits","required":true,"options":[
    {"id":"up-to-6","label":"Up to 6"},{"id":"7-to-12","label":"7 to 12"},
    {"id":"more-than-12","label":"More than 12"},{"id":"not-sure","label":"Not sure"}]}]')));

-- 8. New handyman services.
do $$
declare v_category uuid; v_id uuid; r record;
begin
  select id into strict v_category from public.categories where slug = 'repairs';
  for r in select * from (values
      ('furniture-installation','Furniture Installation','Assembling and fitting furniture.'),
      ('drilling-wall-hanging','Drilling and Wall Hanging','Drilling and hanging items on your walls.'),
      ('curtains-blinds-installation','Curtains and Blinds Installation','Fitting curtain rails, curtains and blinds.'),
      ('door-lock-installation','Door Lock Installation','Fitting or replacing door locks.')
    ) t(slug, name, description) loop
    insert into public.services
      (category_id, slug, name, description, pricing_type, price, duration_minutes, active, hero_icon)
    values (v_category, r.slug, r.name, r.description, 'fixed', 80000, 60, true, 'wrench')
    returning id into v_id;

    insert into public.service_skills (service_id, skill_id)
    select v_id, ss.skill_id from public.service_skills ss
      join public.services s on s.id = ss.service_id
      join public.skills k on k.id = ss.skill_id
     where s.slug = 'handyman-works' and k.name = 'handyman';

    insert into public.service_form_definitions (service_id, version, is_current, schema)
    values (v_id, 1, true, pg_temp.with_technicians(jsonb_build_object(
      'id', r.slug, 'version', 1, 'heading', 'About the job', 'layout', 'single',
      'mediaRequired', false, 'mediaHint', 'Add clear photos of the area or item.',
      'booking', '{"details":{"showFrequency":false,"showMaterials":false},"extras":{"enabled":false,"items":[]}}'::jsonb,
      'sections', jsonb_build_array(jsonb_build_object('id','job','title','The job','fields', jsonb_build_array(
        jsonb_build_object('id','describe','type','textarea','label','What needs doing?','required',true),
        jsonb_build_object('id','photos','type','media-slot','label','Photos','required',false,'maxMedia',5)))))));
  end loop;
end $$;

commit;

select c.name as category, s.name as service, s.pricing_type, s.price, f.version as form_version
  from public.services s
  join public.categories c on c.id = s.category_id
  join public.service_form_definitions f on f.service_id = s.id and f.is_current
 order by 1, 2;
