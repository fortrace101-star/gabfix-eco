-- Booking.md Section 6.3: global default form owner.
--
-- A definition may now belong to no service and no category: the single global default
-- that a service falls back to when neither it nor its category owns a current form.

alter table public.service_form_definitions
  add column if not exists is_default boolean not null default false;

alter table public.service_form_definitions
  drop constraint if exists service_form_owner;
alter table public.service_form_definitions
  add constraint service_form_owner
  check (num_nonnulls(service_id, category_id) = 1 or (is_default and num_nonnulls(service_id, category_id) = 0));

create unique index if not exists service_form_current_default
  on public.service_form_definitions (is_default)
  where is_current and is_default;

-- Seed the default once, from the app's generic schema.
insert into public.service_form_definitions (is_default, version, is_current, schema)
select true, 1, true, jsonb_build_object(
  'id', 'default', 'version', 1,
  'heading', 'Tell us about the job',
  'mediaRequired', false,
  'mediaHint', 'Photos help us quote accurately.',
  'sections', jsonb_build_array(jsonb_build_object(
    'id', 'details', 'title', 'Job details',
    'fields', jsonb_build_array(
      jsonb_build_object('id','description','type','textarea','label','Describe the job','required',false),
      jsonb_build_object('id','size','type','select','label','Rough size','required',true,
        'options', jsonb_build_array(
          jsonb_build_object('id','small','label','Small'),
          jsonb_build_object('id','medium','label','Medium'),
          jsonb_build_object('id','large','label','Large'),
          jsonb_build_object('id','not_sure','label','Not sure','flagsQuote',true))),
      jsonb_build_object('id','urgency','type','select','label','How urgent?','required',false,
        'options', jsonb_build_array(
          jsonb_build_object('id','flexible','label','Flexible'),
          jsonb_build_object('id','this_week','label','This week'),
          jsonb_build_object('id','urgent','label','Urgent')))))),
  'booking', jsonb_build_object('details', jsonb_build_object(), 'extras', jsonb_build_object('enabled', false, 'items', jsonb_build_array()))
)
where not exists (select 1 from public.service_form_definitions where is_default and is_current);

-- A new category copies its parent category's form, else the default, automatically.
create or replace function public.seed_category_form() returns trigger
language plpgsql security definer set search_path = public as $$
declare source_schema jsonb;
begin
  select schema into source_schema
  from public.service_form_definitions
  where is_current
    and (category_id = new.parent_id or is_default)
  order by (category_id is not null) desc, version desc
  limit 1;

  if source_schema is not null then
    insert into public.service_form_definitions (category_id, version, is_current, schema)
    values (new.id, 1, true, jsonb_set(jsonb_set(source_schema, '{id}', to_jsonb(new.slug)), '{version}', '1'));
  end if;
  return new;
end $$;

drop trigger if exists categories_seed_form on public.categories;
create trigger categories_seed_form
  after insert on public.categories
  for each row execute function public.seed_category_form();

-- Backfill categories that have no current form today.
insert into public.service_form_definitions (category_id, version, is_current, schema)
select c.id, 1, true, jsonb_set(d.schema, '{id}', to_jsonb(c.slug))
from public.categories c
cross join lateral (
  select schema from public.service_form_definitions where is_default and is_current limit 1
) d
where not exists (
  select 1 from public.service_form_definitions f where f.category_id = c.id and f.is_current
);

grant select, insert, update on table public.service_form_definitions to service_role;
