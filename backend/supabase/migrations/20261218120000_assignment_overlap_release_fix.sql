-- Fix assignment failures from `job_assignments_no_overlap`.
--
-- The dispatch conflict check already ignores finished work (`done`) and
-- cancelled bookings, but the exclusion constraint still counted those rows.
-- Completing or cancelling a job therefore left a hidden overlap that made a
-- later valid assignment fail with a raw exclusion-constraint error.
--
-- 1. Drop the old constraint so history rows can be released first.
-- 2. Mark completed jobs' assignments `done` and cancelled jobs' assignments
--    `removed`, including rows that predate this migration.
-- 3. Recreate the constraint so `removed` and `done` rows do not block.
-- 4. Release cancelled jobs in the booking trigger too, not only completed jobs.
-- 5. Keep assignment times equal to the booking times when a job is rescheduled.

alter table public.job_assignments
  drop constraint if exists job_assignments_no_overlap;

update public.job_assignments ja
set status = 'done',
    completed_at = coalesce(ja.completed_at, now())
from public.bookings b
where b.id = ja.booking_id
  and b.status = 'completed'
  and ja.status not in ('removed', 'done');

update public.job_assignments ja
set status = 'removed'
from public.bookings b
where b.id = ja.booking_id
  and b.status = 'cancelled'
  and ja.status <> 'removed';

alter table public.job_assignments
  add constraint job_assignments_no_overlap exclude using gist (
    technician_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (
    status not in ('removed'::public.assignment_status, 'done'::public.assignment_status)
  );

create or replace function public.release_completed_job_assignments()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    update public.job_assignments
    set status = 'done',
        completed_at = coalesce(completed_at, now())
    where booking_id = new.id
      and status not in ('removed', 'done');
  elsif new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.job_assignments
    set status = 'removed'
    where booking_id = new.id
      and status <> 'removed';
  end if;
  return new;
end;
$$;

revoke all on function public.release_completed_job_assignments() from public;

drop trigger if exists bookings_release_assignments on public.bookings;
create trigger bookings_release_assignments
  after update of status on public.bookings
  for each row execute function public.release_completed_job_assignments();

create or replace function public.sync_booking_assignment_times()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.scheduled_start is distinct from old.scheduled_start
    or new.scheduled_end is distinct from old.scheduled_end then
    update public.job_assignments
    set starts_at = new.scheduled_start,
        ends_at = new.scheduled_end
    where booking_id = new.id
      and status not in ('removed', 'done')
      and (
        starts_at is distinct from new.scheduled_start
        or ends_at is distinct from new.scheduled_end
      );
  end if;
  return new;
end;
$$;

revoke all on function public.sync_booking_assignment_times() from public;

drop trigger if exists bookings_sync_assignment_times on public.bookings;
create trigger bookings_sync_assignment_times
  after update of scheduled_start, scheduled_end on public.bookings
  for each row execute function public.sync_booking_assignment_times();
