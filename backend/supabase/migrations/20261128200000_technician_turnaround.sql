-- Technician turnaround (K2).
--
-- The `job_assignments_no_overlap` constraint only blocks times that actually
-- overlap, so a desk could put a cleaner on a job that starts the moment the
-- previous one is due to finish. The rule is now a 30-minute turnaround: the
-- next job may start at or after `previous.scheduled_end + 30 minutes`, and the
-- job being assigned must finish at least 30 minutes before an existing one.
--
-- `assign_technician` is the authoritative gate because the desk assigns
-- through it. The API `/availability` and fixed-price booking capacity mirror
-- the same buffer (see TURNAROUND_MINUTES in functions/api/index.ts).
--
-- Cancelled bookings and removed assignments do not block. Seed data keeps its
-- historical back-to-back assignments: the rule applies to new assignments.

create or replace function public.technician_turnaround_interval()
returns interval
language sql
immutable
as $$ select interval '30 minutes' $$;

create or replace function public.technician_schedule_conflict(
  p_technician uuid,
  p_start timestamptz,
  p_end timestamptz,
  p_exclude_booking uuid default null
)
returns table (
  conflict_booking_id uuid,
  conflict_reference text,
  conflict_start timestamptz,
  conflict_end timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    b.id as conflict_booking_id,
    b.reference as conflict_reference,
    b.scheduled_start as conflict_start,
    b.scheduled_end as conflict_end
  from public.job_assignments ja
  join public.bookings b on b.id = ja.booking_id
  where ja.technician_id = p_technician
    and ja.status <> 'removed'
    and b.status <> 'cancelled'
    and (p_exclude_booking is null or b.id <> p_exclude_booking)
    and b.scheduled_start < p_end + public.technician_turnaround_interval()
    and b.scheduled_end > p_start - public.technician_turnaround_interval()
  order by b.scheduled_start
  limit 1;
$$;

revoke all on function public.technician_turnaround_interval() from public;
revoke all on function public.technician_schedule_conflict(uuid, timestamptz, timestamptz, uuid)
  from public;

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
begin
  if not public.has_capability('assign_jobs') then
    raise exception 'not allowed to assign technicians' using errcode = '42501';
  end if;

  select * into v_booking from public.bookings where id = p_booking;
  if v_booking.id is null then
    raise exception 'booking % not found', p_booking using errcode = 'P0002';
  end if;

  if not exists (
    select 1
    from public.technician_profiles tp
    join public.profiles p on p.id = tp.user_id
    where tp.user_id = p_technician and p.status = 'active'
  ) then
    raise exception 'technician % is not on the active roster', p_technician
      using errcode = 'P0002';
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
      'That technician is already booked on % (% to %) and needs 30 minutes between jobs.',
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
