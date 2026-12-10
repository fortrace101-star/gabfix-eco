-- Dispatch could put a cleaner on a job without the customer hearing about it:
-- booking status changes push (`notify_booking_status_change`), but an assignment
-- wrote `job_assignments` directly, so the phone stayed silent until the cleaner
-- pressed "On the way".
--
-- One push (and one in-app row) per newly assigned person. Re-saving a crew keeps
-- existing members' rows, so only a new row or someone coming back from `removed`
-- is announced — editing a team does not spam the customer.

create or replace function public.notify_assignment_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking public.bookings;
  v_name text;
  v_title text;
  v_body text;
begin
  if new.status not in ('assigned', 'accepted') then
    return new;
  end if;

  -- Only a new commitment counts: a fresh row, or someone removed/declined coming back.
  if tg_op = 'UPDATE' and old.status not in ('removed', 'declined') then
    return new;
  end if;

  select * into v_booking from public.bookings where id = new.booking_id;
  if v_booking.id is null or v_booking.status in ('completed', 'cancelled') then
    return new;
  end if;

  select nullif(btrim(tp.display_name), '') into v_name
  from public.technician_profiles tp
  where tp.user_id = new.technician_id;

  v_title := 'Your cleaner is assigned';
  v_body := format(
    '%s will handle %s on %s.',
    coalesce(v_name, 'A Gabfix cleaner'),
    coalesce(v_booking.reference, 'your booking'),
    to_char(v_booking.scheduled_start at time zone 'Africa/Kampala', 'DD Mon HH24:MI')
  );

  insert into public.notifications (user_id, title, body, type)
  values (v_booking.customer_id, v_title, v_body, 'booking');

  perform public.queue_expo_push(
    v_booking.customer_id,
    v_title,
    v_body,
    jsonb_build_object(
      'type', 'booking',
      'bookingId', v_booking.id,
      'reference', v_booking.reference,
      'technicianId', new.technician_id
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_assignment_change() from public;

drop trigger if exists job_assignments_notify_customer on public.job_assignments;
create trigger job_assignments_notify_customer
  after insert or update of status on public.job_assignments
  for each row execute function public.notify_assignment_change();
