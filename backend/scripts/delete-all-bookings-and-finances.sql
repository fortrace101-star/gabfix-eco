-- delete-all-bookings-and-finances.sql
-- Deletes every booking and all finances tied to it (payments, payment intents,
-- refunds, receipts, job costs, inspections, quotes, cancellation requests, ...)
-- including debts owed to the company (cash disputes on those payments).
--
-- Customer profiles, services, catalogues, technicians, laundry orders that are
-- NOT tied to a booking, and standalone (non-booking) payments are preserved.
--
-- Strategy:
--   1. Delete cash_disputes on payments that belong to bookings (NO ACTION FK).
--   2. Delete booking_drafts linked to bookings.
--   3. Delete bookings (CASCADE takes care of the rest).
--
-- Run with:
--   psql "$DATABASE_URL" -f backend/scripts/delete-all-bookings-and-finances.sql
--
-- WARNING: destructive. Back up first. Run inside a transaction (this script does).

\set ON_ERROR_STOP on

begin;

-- 0. Stash booking ids for reporting/audit.
create temporary table _bookings as
  select id from public.bookings;

-- 1. Debts owed to the company: cash disputes on booking payments.
delete from public.cash_disputes
  where payment_id in (
    select id from public.payments where booking_id in (select id from _bookings)
  );

-- 2. Booking drafts that converted into (or were linked to) a booking.
delete from public.booking_drafts
  where booking_id in (select id from _bookings);

-- 3. Delete bookings; CASCADE removes payments, payment_intents, refunds,
--    receipts, job_costs, job_assignments, job_photos, inspections, quotes,
--    cancellation_requests, booking_*, guest_links, promo_redemptions, reviews,
--    technician_locations, etc. Support tickets/messages keep their row with
--    booking_id set to NULL.
delete from public.bookings
  where id in (select id from _bookings);

drop table _bookings;

commit;

\echo
\echo Done. Remaining bookings:
select count(*) as bookings_remaining from public.bookings;
\echo Remaining booking-linked payments:
select count(*) as payments_with_booking from public.payments where booking_id is not null;
