-- Live technician tracking (Maps & Places §6.1).
-- One row per technician, overwritten on every ping: only the latest position is
-- kept, and it is deleted the moment the job stops being trackable.

create table if not exists public.technician_locations (
  technician_id uuid primary key references public.technician_profiles (user_id) on delete cascade,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy_m real,
  heading real,
  speed_mps real,
  captured_at timestamptz not null,
  received_at timestamptz not null default now(),
  -- Phase 6 (optional route cache); unused until the Routes API is enabled.
  route_polyline text,
  route_eta_seconds integer,
  route_updated_at timestamptz
);

create index if not exists technician_locations_booking on public.technician_locations (booking_id);

alter table public.technician_locations enable row level security;

-- No customer or technician policies on purpose: the API writes and reads this
-- table with the service role after checking assignment/ownership. The desk may
-- read it directly.
drop policy if exists "technician_locations desk read" on public.technician_locations;
create policy "technician_locations desk read" on public.technician_locations
  for select to authenticated using (public.is_desk());

-- Stop sharing the moment a job ends: the row is the whole "history", so a delete
-- is the privacy guarantee. Covers a desk completion and a customer cancellation.
create or replace function public.clear_technician_location()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status in ('completed', 'cancelled') and old.status is distinct from new.status then
    delete from public.technician_locations where booking_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists bookings_clear_technician_location on public.bookings;
create trigger bookings_clear_technician_location
  after update of status on public.bookings
  for each row execute function public.clear_technician_location();
