-- A service can require more than one skill.
--
-- `services.required_skill_id` held one skill, so a job that genuinely needs two
-- trades (say electrical and handyman) could only ask for one, and dispatch would
-- happily send someone holding just that one. The join table below is the single
-- source of truth; the three assignment paths read it.

create table public.service_skills (
  service_id uuid not null references public.services (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  primary key (service_id, skill_id)
);

create index service_skills_skill_idx on public.service_skills (skill_id);

-- Keep every existing single requirement.
insert into public.service_skills (service_id, skill_id)
select s.id, s.required_skill_id
from public.services s
where s.required_skill_id is not null
on conflict do nothing;

alter table public.service_skills enable row level security;

create policy "service skills read" on public.service_skills
  for select to authenticated using (true);

create policy "service skills write" on public.service_skills
  for all to authenticated
  using (public.has_capability('manage_catalogue'))
  with check (public.has_capability('manage_catalogue'));

grant select, insert, update, delete on table public.service_skills to authenticated;

-- The copies below are the newest definitions of these functions with one change:
-- required skills come from `service_skills` instead of the dropped column.

-- F6 + F7: assignment errors name the technician, and the desk can ask which
-- technicians would pass the rules before showing the picker.
--
-- `eligible_technicians` reuses `technician_schedule_conflict()` (the same
-- 30-minute turnaround gate the assign RPCs use), so the picker and the save
-- cannot disagree. `assign_booking_team` and `assign_technician` are re-issued
-- from their newest definitions (20261129090000 and 20261128200000) with only
-- the error text changed, plus the skill requirement the picker shows.

-- A technician's name for use in error text, never their id.
create or replace function public.technician_label(p_id uuid)
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select tp.display_name from public.technician_profiles tp where tp.user_id = p_id),
    'That technician'
  );
$$;

-- Who may be put on a booking, and why not for everyone else.
create or replace function public.eligible_technicians(
  p_booking uuid,
  p_strict boolean default false      -- true: also exclude anyone holding ANY other open job
)
returns table (
  technician_id uuid,
  display_name  text,
  phone         text,
  active        boolean,
  qualified     boolean,
  busy_with     text,                  -- reference of the overlapping booking, if any
  eligible      boolean,
  reason        text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking  public.bookings;
  v_required uuid[];
begin
  if not public.has_capability('assign_jobs') then
    raise exception 'not allowed to assign technicians' using errcode = '42501';
  end if;

  select * into v_booking from public.bookings where id = p_booking;
  if v_booking.id is null then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;

  -- Skills required by every service on the booking (services with none add nothing).
  select coalesce(array_agg(distinct ss.skill_id), '{}'::uuid[])
    into v_required
  from public.booking_items bi
  join public.service_skills ss on ss.service_id = bi.service_id
  where bi.booking_id = p_booking;

  return query
  select
    tp.user_id,
    tp.display_name,
    p.phone,
    (tp.active and p.status = 'active')                                        as active,
    (cardinality(v_required) = 0 or not exists (                               -- holds EVERY required skill
        select 1 from unnest(v_required) r(skill_id)
        where not exists (
          select 1 from public.technician_skills ts
          where ts.technician_id = tp.user_id and ts.skill_id = r.skill_id)
    ))                                                                         as qualified,
    c.conflict_reference                                                       as busy_with,
    ( tp.active and p.status = 'active'
      and (cardinality(v_required) = 0 or not exists (
            select 1 from unnest(v_required) r(skill_id)
            where not exists (
              select 1 from public.technician_skills ts
              where ts.technician_id = tp.user_id and ts.skill_id = r.skill_id)))
      and c.conflict_reference is null
      and (not p_strict or o.other_open is null)
    )                                                                          as eligible,
    case
      when not (tp.active and p.status = 'active') then 'Off the active roster'
      when cardinality(v_required) > 0 and exists (
             select 1 from unnest(v_required) r(skill_id)
             where not exists (
               select 1 from public.technician_skills ts
               where ts.technician_id = tp.user_id and ts.skill_id = r.skill_id))
                                                  then 'Missing a required skill'
      when c.conflict_reference is not null       then 'Booked on ' || c.conflict_reference
      when p_strict and o.other_open is not null  then 'Has another open job'
      else null
    end                                                                        as reason
  from public.technician_profiles tp
  join public.profiles p on p.id = tp.user_id
  left join lateral public.technician_schedule_conflict(
    tp.user_id, v_booking.scheduled_start, v_booking.scheduled_end, p_booking
  ) c on true
  left join lateral (
    select ja.id as other_open
    from public.job_assignments ja
    join public.bookings bk on bk.id = ja.booking_id
    where ja.technician_id = tp.user_id
      and ja.status <> 'removed'
      and bk.id <> p_booking
      and bk.status not in ('completed', 'cancelled')
    limit 1
  ) o on true
  order by tp.display_name;
end;
$$;

revoke all on function public.technician_label(uuid) from public;
revoke all on function public.eligible_technicians(uuid, boolean) from public;
grant execute on function public.technician_label(uuid) to authenticated;
grant execute on function public.eligible_technicians(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- assign_booking_team: copied from 20261129090000_team_size_minimum.sql.
-- Changes: error text uses technician_label(), and every member must hold the
-- skills the booking's services require.
-- ---------------------------------------------------------------------------

create or replace function public.assign_booking_team(
  p_booking uuid,
  p_lead_technician uuid,
  p_helper_technicians uuid[] default '{}'::uuid[]
)
returns setof public.job_assignments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings;
  v_actor uuid := public.my_profile_id();
  v_member uuid;
  v_members uuid[];
  v_required uuid[];
  v_conflict record;
  v_row public.job_assignments;
begin
  if not public.has_capability('assign_jobs') then
    raise exception 'Not allowed to assign jobs';
  end if;

  select * into v_booking from public.bookings where id = p_booking for update;
  if not found then
    raise exception 'Booking not found';
  end if;
  if v_booking.scheduled_start is null or v_booking.scheduled_end is null then
    raise exception 'Booking must have a schedule before assignment';
  end if;
  if p_lead_technician is null then
    raise exception 'A team lead is required';
  end if;

  -- Normalise: lead first, unique helpers, no lead in helpers.
  v_members := array[p_lead_technician];
  foreach v_member in array coalesce(p_helper_technicians, '{}'::uuid[]) loop
    if v_member is not null
      and v_member <> p_lead_technician
      and not (v_member = any(v_members)) then
      v_members := v_members || v_member;
    end if;
  end loop;

  -- The customer booked this many people; a smaller crew cannot do the job as priced.
  if v_booking.technicians_needed is not null
    and coalesce(array_length(v_members, 1), 0) < v_booking.technicians_needed then
    raise exception using
      errcode = '23514',
      message = format(
        'This job needs %s technician%s; %s selected.',
        v_booking.technicians_needed,
        case when v_booking.technicians_needed = 1 then '' else 's' end,
        coalesce(array_length(v_members, 1), 0)
      );
  end if;

  -- Skills required by every service on this booking.
  select coalesce(array_agg(distinct ss.skill_id), '{}'::uuid[])
    into v_required
  from public.booking_items bi
  join public.service_skills ss on ss.service_id = bi.service_id
  where bi.booking_id = p_booking;

  -- Validate every technician and turnaround before writing anything.
  foreach v_member in array v_members loop
    if not exists (
      select 1
      from public.technician_profiles tp
      join public.profiles p on p.id = tp.user_id
      where tp.user_id = v_member
        and p.status = 'active'
    ) then
      raise exception '% is not available for assignment', public.technician_label(v_member);
    end if;

    if cardinality(v_required) > 0 and exists (
      select 1
      from unnest(v_required) r(skill_id)
      where not exists (
        select 1 from public.technician_skills ts
        where ts.technician_id = v_member and ts.skill_id = r.skill_id
      )
    ) then
      raise exception '% is not qualified for this service', public.technician_label(v_member)
        using errcode = '23514';
    end if;

    select * into v_conflict
    from public.technician_schedule_conflict(
      v_member,
      v_booking.scheduled_start,
      v_booking.scheduled_end,
      p_booking
    );
    if found then
      raise exception using
        errcode = '23514',
        message = format(
          '%s is already booked on %s (%s to %s) and needs 30 minutes between jobs.',
          public.technician_label(v_member),
          v_conflict.conflict_reference,
          to_char(v_conflict.conflict_start at time zone 'Africa/Kampala', 'DD Mon HH24:MI'),
          to_char(v_conflict.conflict_end at time zone 'Africa/Kampala', 'HH24:MI')
        );
    end if;
  end loop;

  -- Remove anyone no longer on the team.
  update public.job_assignments
  set status = 'removed'
  where booking_id = p_booking
    and status <> 'removed'
    and not (technician_id = any(v_members));

  -- Demote any current lead not selected as lead (before promoting new lead).
  update public.job_assignments
  set crew_role = 'helper'
  where booking_id = p_booking
    and technician_id <> p_lead_technician
    and crew_role = 'lead'
    and status <> 'removed';

  -- Upsert lead.
  select * into v_row
  from public.job_assignments
  where booking_id = p_booking and technician_id = p_lead_technician;

  if found then
    update public.job_assignments
    set crew_role = 'lead',
        status = case
          when status in ('removed', 'declined') then 'assigned'::public.assignment_status
          else status
        end,
        assigned_by = v_actor,
        starts_at = v_booking.scheduled_start,
        ends_at = v_booking.scheduled_end
    where id = v_row.id
    returning * into v_row;
  else
    insert into public.job_assignments (
      booking_id, technician_id, crew_role, assigned_by, status, starts_at, ends_at
    ) values (
      p_booking, p_lead_technician, 'lead', v_actor, 'assigned',
      v_booking.scheduled_start, v_booking.scheduled_end
    )
    returning * into v_row;
  end if;

  -- Upsert helpers.
  foreach v_member in array coalesce(p_helper_technicians, '{}'::uuid[]) loop
    if v_member is null or v_member = p_lead_technician then
      continue;
    end if;
    -- Skip duplicates (already normalised, but safe).
    if exists (
      select 1 from public.job_assignments
      where booking_id = p_booking and technician_id = v_member and crew_role = 'helper' and status <> 'removed'
    ) then
      update public.job_assignments
      set status = case
            when status in ('removed', 'declined') then 'assigned'::public.assignment_status
            else status
          end,
          assigned_by = v_actor,
          starts_at = v_booking.scheduled_start,
          ends_at = v_booking.scheduled_end
      where booking_id = p_booking and technician_id = v_member;
      continue;
    end if;

    select * into v_row
    from public.job_assignments
    where booking_id = p_booking and technician_id = v_member;
    if found then
      update public.job_assignments
      set crew_role = 'helper',
          status = case
            when status in ('removed', 'declined') then 'assigned'::public.assignment_status
            else status
          end,
          assigned_by = v_actor,
          starts_at = v_booking.scheduled_start,
          ends_at = v_booking.scheduled_end
      where id = v_row.id;
    else
      insert into public.job_assignments (
        booking_id, technician_id, crew_role, assigned_by, status, starts_at, ends_at
      ) values (
        p_booking, v_member, 'helper', v_actor, 'assigned',
        v_booking.scheduled_start, v_booking.scheduled_end
      );
    end if;
  end loop;

  -- Return the live team.
  return query
  select *
  from public.job_assignments
  where booking_id = p_booking
    and status <> 'removed'
  order by (crew_role = 'lead') desc, created_at asc;
end;
$$;

revoke all on function public.assign_booking_team(uuid, uuid, uuid[]) from public;
grant execute on function public.assign_booking_team(uuid, uuid, uuid[]) to authenticated;

comment on function public.assign_booking_team(uuid, uuid, uuid[]) is
  'Replace a booking crew with one lead and helpers. Every member is checked against the 30-minute turnaround and the services'' required skills, the crew must reach technicians_needed, and members omitted from the team are removed.';

-- ---------------------------------------------------------------------------
-- assign_technician: copied from 20261128200000_technician_turnaround.sql.
-- Changes: error text uses technician_label(), and the technician must hold the
-- skills the booking's services require.
-- ---------------------------------------------------------------------------

create or replace function public.assign_technician(
  p_booking uuid,
  p_technician uuid,
  p_crew_role public.crew_role default 'helper'
)
returns public.job_assignments
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking public.bookings;
  v_row public.job_assignments;
  v_conflict record;
  v_required uuid[];
begin
  if not public.has_capability('assign_jobs') then
    raise exception 'not allowed to assign technicians' using errcode = '42501';
  end if;

  select * into v_booking from public.bookings where id = p_booking;
  if v_booking.id is null then
    raise exception 'That booking no longer exists' using errcode = 'P0002';
  end if;

  if not exists (
    select 1
    from public.technician_profiles tp
    join public.profiles p on p.id = tp.user_id
    where tp.user_id = p_technician and p.status = 'active'
  ) then
    raise exception '% is not on the active roster', public.technician_label(p_technician)
      using errcode = 'P0002';
  end if;

  select coalesce(array_agg(distinct ss.skill_id), '{}'::uuid[])
    into v_required
  from public.booking_items bi
  join public.service_skills ss on ss.service_id = bi.service_id
  where bi.booking_id = p_booking;

  if cardinality(v_required) > 0 and exists (
    select 1
    from unnest(v_required) r(skill_id)
    where not exists (
      select 1 from public.technician_skills ts
      where ts.technician_id = p_technician and ts.skill_id = r.skill_id
    )
  ) then
    raise exception '% is not qualified for this service', public.technician_label(p_technician)
      using errcode = '23514';
  end if;

  -- 30-minute turnaround. The booking being assigned is excluded so a repeat
  -- assignment (or a crew-role change) does not block itself.
  select * into v_conflict
  from public.technician_schedule_conflict(
    p_technician,
    v_booking.scheduled_start,
    v_booking.scheduled_end,
    p_booking
  )
  limit 1;

  if found then
    raise exception
      '%s is already booked on % (% to %) and needs 30 minutes between jobs.',
      public.technician_label(p_technician),
      v_conflict.conflict_reference,
      to_char(v_conflict.conflict_start at time zone 'Africa/Kampala', 'DD Mon HH24:MI'),
      to_char(v_conflict.conflict_end at time zone 'Africa/Kampala', 'HH24:MI')
      using errcode = '23514';
  end if;

  select * into v_row
  from public.job_assignments
  where booking_id = p_booking and technician_id = p_technician
  for update;

  -- One lead per booking: a new lead takes over from the current one.
  if p_crew_role = 'lead'
    and (v_row.id is null or v_row.crew_role <> 'lead' or v_row.status = 'removed')
  then
    update public.job_assignments
    set crew_role = 'helper',
        status = case
          when status = 'assigned' then 'removed'::public.assignment_status
          else status
        end
    where booking_id = p_booking
      and crew_role = 'lead'
      and status <> 'removed'
      and technician_id <> p_technician;
  end if;

  if v_row.id is null then
    insert into public.job_assignments (
      booking_id, technician_id, crew_role, assigned_by, starts_at, ends_at
    ) values (
      p_booking, p_technician, p_crew_role, public.my_profile_id(),
      v_booking.scheduled_start, v_booking.scheduled_end
    )
    returning * into v_row;
  else
    update public.job_assignments
    set crew_role = p_crew_role,
        status = case
          when status = 'removed' then 'assigned'::public.assignment_status
          else status
        end,
        assigned_by = public.my_profile_id(),
        starts_at = v_booking.scheduled_start,
        ends_at = v_booking.scheduled_end
    where id = v_row.id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke all on function public.assign_technician(uuid, uuid, public.crew_role) from public;
grant execute on function public.assign_technician(uuid, uuid, public.crew_role) to authenticated;

comment on function public.assign_technician(uuid, uuid, public.crew_role) is
  'Assign one technician. The technician must be on the active roster, hold every skill the booking services require, and be free under the 30-minute turnaround.';

-- One source of truth from here on.
alter table public.services drop column if exists required_skill_id;
