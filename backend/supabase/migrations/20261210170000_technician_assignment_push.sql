-- The customer hears about an assignment (20261210150000) but the cleaner did
-- not: dispatch could put a job on a technician's list in silence and it only
-- surfaced when they next opened the portal.
--
-- Same once-per-new-commitment rule as the customer side: a fresh assignment
-- row, or someone returning from `removed`/`declined`, notifies the technician
-- with an in-app row and an Expo push. Re-saving an existing crew stays quiet.

create or replace function public.notify_assignment_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking public.bookings;
  v_name text;
  v_customer text;
  v_services text;
  v_when text;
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

  v_when := to_char(v_booking.scheduled_start at time zone 'Africa/Kampala', 'DD Mon HH24:MI');

  -- Customer side (unchanged from 20261210150000).
  insert into public.notifications (user_id, title, body, type)
  values (
    v_booking.customer_id,
    'Your cleaner is assigned',
    format(
      '%s will handle %s on %s.',
      coalesce(v_name, 'A Gabfix cleaner'),
      coalesce(v_booking.reference, 'your booking'),
      v_when
    ),
    'booking'
  );

  perform public.queue_expo_push(
    v_booking.customer_id,
    'Your cleaner is assigned',
    format(
      '%s will handle %s on %s.',
      coalesce(v_name, 'A Gabfix cleaner'),
      coalesce(v_booking.reference, 'your booking'),
      v_when
    ),
    jsonb_build_object(
      'type', 'booking',
      'bookingId', v_booking.id,
      'reference', v_booking.reference,
      'technicianId', new.technician_id
    )
  );

  -- Technician side. `job_assignments.technician_id` is the profile id.
  select nullif(btrim(coalesce(v_booking.customer_name, p.full_name)), '')
    into v_customer
  from public.profiles p
  where p.id = v_booking.customer_id;

  select string_agg(distinct s.name, ', ' order by s.name)
    into v_services
  from public.booking_items bi
  join public.services s on s.id = bi.service_id
  where bi.booking_id = v_booking.id;

  insert into public.notifications (user_id, title, body, type)
  values (
    new.technician_id,
    'New job assigned',
    format(
      '%s %s on %s%s.',
      coalesce(nullif(v_services, ''), 'A Gabfix job'),
      coalesce(v_booking.reference, ''),
      v_when,
      case when v_customer is not null then ' for ' || v_customer else '' end
    ),
    'booking'
  );

  perform public.queue_expo_push(
    new.technician_id,
    'New job assigned',
    format(
      '%s %s on %s%s.',
      coalesce(nullif(v_services, ''), 'A Gabfix job'),
      coalesce(v_booking.reference, ''),
      v_when,
      case when v_customer is not null then ' for ' || v_customer else '' end
    ),
    jsonb_build_object(
      'type', 'booking',
      'bookingId', v_booking.id,
      'reference', v_booking.reference
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_assignment_change() from public;
