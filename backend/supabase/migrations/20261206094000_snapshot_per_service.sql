-- Booking.md Section 8.2 / G5+G10: one snapshot per service on a booking.
--
-- The original table carried `booking_id uuid not null unique`, so a multi-service
-- booking could only keep the first service's answers. Snapshots also had no
-- `service_id`, so the drawer could not tell which service an answer belonged to.

alter table public.booking_form_snapshots
  add column if not exists service_id uuid references public.services (id) on delete cascade;

alter table public.booking_form_snapshots
  drop constraint if exists booking_form_snapshots_booking_id_key;

create index if not exists booking_form_snapshots_booking
  on public.booking_form_snapshots (booking_id);

-- One snapshot per service; older single-snapshot rows have service_id null and are
-- left alone so historic bookings keep rendering.
create unique index if not exists booking_form_snapshots_booking_service
  on public.booking_form_snapshots (booking_id, service_id)
  where service_id is not null;

grant select, insert, update on table public.booking_form_snapshots to service_role;
