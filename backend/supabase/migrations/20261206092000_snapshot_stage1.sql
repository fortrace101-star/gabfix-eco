-- Booking.md Section 8.2: Snapshot stage1 columns
-- Adds details and extras columns to booking_form_snapshots for Stage 1 data

alter table public.booking_form_snapshots
  add column if not exists details jsonb,
  add column if not exists extras jsonb;

comment on column public.booking_form_snapshots.details is 'Frozen Stage 1 details: frequency, cleaners, hours, materials, instructions';
comment on column public.booking_form_snapshots.extras is 'Frozen Stage 1 extras: array of {name, minutes, price} objects';

grant update on table public.booking_form_snapshots to service_role;
