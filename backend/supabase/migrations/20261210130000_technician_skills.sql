-- Technician skills: the owner picks skills when issuing a technician invite, and
-- can change them later as someone learns a new trade.
--
-- `skills`, `technician_skills` and `services.required_skill_id` already existed, and
-- the assignment paths already enforce them: `eligible_technicians`,
-- `assign_technician` and `assign_booking_team` all refuse a technician who is
-- missing a skill the booked services require. What was missing was a way to give
-- the technician those skills — an invite carried no skills, so a new technician
-- profile was created with none and could not be assigned to anything.

alter table public.staff_access_codes
  add column if not exists skill_ids uuid[] not null default '{}'::uuid[];

comment on column public.staff_access_codes.skill_ids is
  'Skills granted to the technician profile when this invite is redeemed. Ignored for other roles.';

-- Replace a technician's skills in one call. Empty input is allowed (the desk may
-- clear a set) but the technician then has no cap from `enforce_daily_hours_cap` for
-- a new assignment, so the console shows the empty state plainly.
create or replace function public.set_technician_skills(
  p_technician uuid,
  p_skill_ids uuid[]
)
returns table (skill_id uuid, skill_name text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[] := coalesce(p_skill_ids, '{}'::uuid[]);
  v_before uuid[];
begin
  if not public.has_capability('manage_staff') then
    raise exception 'not allowed to change technician skills' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.technician_profiles tp where tp.user_id = p_technician
  ) then
    raise exception 'technician % not found', p_technician using errcode = 'P0002';
  end if;

  if exists (
    select 1 from unnest(v_ids) as u(id)
    where not exists (select 1 from public.skills s where s.id = u.id)
  ) then
    raise exception 'one or more skills are not in the catalogue' using errcode = '22023';
  end if;

  select coalesce(array_agg(ts.skill_id order by ts.skill_id), '{}'::uuid[])
    into v_before
  from public.technician_skills ts
  where ts.technician_id = p_technician;

  delete from public.technician_skills ts
  where ts.technician_id = p_technician
    and not (ts.skill_id = any(v_ids));

  insert into public.technician_skills (technician_id, skill_id)
  select p_technician, u.id
  from unnest(v_ids) as u(id)
  on conflict do nothing;

  insert into public.audit_log (actor_id, action, table_name, record_id, old_value, new_value)
  values (
    public.my_profile_id(),
    'update',
    'technician_skills',
    p_technician::text,
    jsonb_build_object('skill_ids', v_before),
    jsonb_build_object('skill_ids', v_ids)
  );

  return query
  select s.id, s.name
  from public.technician_skills ts
  join public.skills s on s.id = ts.skill_id
  where ts.technician_id = p_technician
  order by s.name;
end;
$$;

revoke all on function public.set_technician_skills(uuid, uuid[]) from public;
grant execute on function public.set_technician_skills(uuid, uuid[]) to authenticated;

comment on function public.set_technician_skills(uuid, uuid[]) is
  'Owner: replace a technician''s skills. Assignment already requires every skill the booked services ask for.';
