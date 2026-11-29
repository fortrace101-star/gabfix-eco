-- Team size: `technicians_needed` is what the customer booked, so a crew smaller than
-- that is an under-staffed job, not a valid save. More people than requested stays
-- allowed — the desk can add a hand to a heavy job without changing the booking.
-- Everything else is unchanged from 20261128203000_assign_booking_team.sql.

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

  -- Validate every technician and turnaround before writing anything.
  foreach v_member in array v_members loop
    if not exists (
      select 1
      from public.technician_profiles tp
      join public.profiles p on p.id = tp.user_id
      where tp.user_id = v_member
        and p.status = 'active'
    ) then
      raise exception 'Technician % is not available for assignment', v_member;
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
          'That technician is already booked on %s (%s to %s) and needs 30 minutes between jobs.',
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
  'Replace a booking crew with one lead and helpers. Every member is checked against the 30-minute turnaround, the crew must reach technicians_needed, and members omitted from the team are removed.';
