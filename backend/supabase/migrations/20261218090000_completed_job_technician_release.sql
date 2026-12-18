-- Release technicians when a job is completed.
--
-- 1. `technician_schedule_conflict()` ignored completed bookings, so a finished
--    job still blocked its crew for the whole old time window. Completed
--    bookings and done/removed assignments no longer conflict.
-- 2. `enforce_daily_hours_cap()` counted completed jobs against the daily cap.
--    It now counts only open jobs, so the crew can take other jobs that day.
-- 3. A trigger marks every assignment on a completed booking as `done`, so all
--    crew members are released even when only the lead pressed "Complete job".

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
    and ja.status not in ('removed', 'done')
    and b.status not in ('cancelled', 'completed')
    and (p_exclude_booking is null or b.id <> p_exclude_booking)
    and b.scheduled_start < p_end + public.technician_turnaround_interval()
    and b.scheduled_end > p_start - public.technician_turnaround_interval()
  order by b.scheduled_start
  limit 1;
$$;

revoke all on function public.technician_schedule_conflict(uuid, timestamptz, timestamptz, uuid)
  from public;

create or replace function public.enforce_daily_hours_cap()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cap numeric;
  v_job_hours numeric;
  v_booked numeric;
  v_day_start timestamptz;
begin
  if new.starts_at is null or new.ends_at is null then
    return new;
  end if;

  select min(s.max_daily_hours) into v_cap
  from public.technician_skills ts
  join public.skills s on s.id = ts.skill_id
  where ts.technician_id = new.technician_id;

  if v_cap is null then
    raise exception 'technician % has no skills, so cannot be assigned', new.technician_id
      using errcode = '23514';
  end if;

  select extract(epoch from (b.scheduled_end - b.scheduled_start)) / 3600
    into v_job_hours
  from public.bookings b where b.id = new.booking_id;

  v_day_start := date_trunc('day', new.starts_at);

  select coalesce(sum(extract(epoch from (b.scheduled_end - b.scheduled_start)) / 3600), 0)
    into v_booked
  from public.job_assignments ja
  join public.bookings b on b.id = ja.booking_id
  where ja.technician_id = new.technician_id
    and ja.id <> new.id
    and ja.status not in ('removed', 'done')
    and b.status not in ('completed', 'cancelled')
    and b.scheduled_start >= v_day_start
    and b.scheduled_start < v_day_start + interval '1 day';

  if v_booked + v_job_hours > v_cap then
    raise exception 'daily hours cap exceeded: % booked + % new > % cap',
      round(v_booked, 2), round(v_job_hours, 2), v_cap
      using errcode = '23514';
  end if;

  return new;
end;
$$;

-- Release the crew already on jobs that were completed before this migration.
-- The assignment rows stay on the booking as history, but they are no longer
-- open work, so the technician can take a new booking.
update public.job_assignments ja
set status = 'done',
    completed_at = coalesce(ja.completed_at, now())
from public.bookings b
where b.id = ja.booking_id
  and b.status = 'completed'
  and ja.status not in ('removed', 'done');

-- Every crew member is released when the booking reaches completed.
create or replace function public.release_completed_job_assignments()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'completed' and (old.status is distinct from 'completed') then
    update public.job_assignments
    set status = 'done',
        completed_at = coalesce(completed_at, now())
    where booking_id = new.id
      and status not in ('removed', 'done');
  end if;
  return new;
end;
$$;

revoke all on function public.release_completed_job_assignments() from public;

drop trigger if exists bookings_release_assignments on public.bookings;
create trigger bookings_release_assignments
  after update of status on public.bookings
  for each row execute function public.release_completed_job_assignments();
