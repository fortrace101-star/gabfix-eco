-- delete-non-customer-accounts.sql
-- Deletes every staff/technician/admin account while preserving customer accounts.
--
-- Scope: deletes profiles whose role <> 'customer' (admin, manager, technician,
-- customer_relations, sales_operator, laundry_operator, ...). Customer profiles
-- and everything that belongs to them are left untouched.
--
-- Strategy:
--   1. Remove rows that are NOT NULL FK references to a departing profile
--      (messages sent by staff, job costs entered by staff, etc.).
--   2. NULL out nullable FK references so historical records keep their data.
--   3. Delete the non-customer profiles (CASCADE takes care of technician_profiles,
--      device_tokens, notifications, support_conversations owned by staff, ...).
--   4. Delete the matching auth.users so the accounts can no longer sign in.
--
-- Run with:
--   psql "$DATABASE_URL" -f backend/scripts/delete-non-customer-accounts.sql
--
-- WARNING: destructive. Back up first. Run inside a transaction (this script does).

\set ON_ERROR_STOP on

begin;

-- 0. Stash the departing profile ids + their auth user ids.
create temporary table _departing as
  select id, auth_user_id
  from public.profiles
  where role::text <> 'customer';

-- 1. Delete rows whose FK to profiles is NOT NULL + NO ACTION.
delete from public.account_deletions
  where profile_id in (select id from _departing);
delete from public.booking_messages
  where sender_id in (select id from _departing);
delete from public.cancellation_requests
  where requested_by in (select id from _departing);
delete from public.job_costs
  where entered_by in (select id from _departing);
-- technician_profiles is removed by CASCADE from profiles, but these three FKs to it are
-- NO ACTION, so the cascade aborts with "violates foreign key constraint
-- job_assignments_technician_id_fkey". Clear them first.
delete from public.job_assignments
  where technician_id in (select id from _departing);
delete from public.cash_handovers
  where technician_id in (select id from _departing);
delete from public.cash_disputes
  where technician_id in (select id from _departing);
delete from public.staff_access_codes
  where created_by in (select id from _departing);
delete from public.support_messages
  where sender_id in (select id from _departing);
delete from public.support_ticket_messages
  where sender_id in (select id from _departing);

-- 2. NULL out nullable FK references.
update public.account_deletions set deleted_by = null where deleted_by in (select id from _departing);
update public.booking_drafts set followed_up_by = null where followed_up_by in (select id from _departing);
update public.booking_status_history set changed_by = null where changed_by in (select id from _departing);
update public.bookings set confirmed_by = null where confirmed_by in (select id from _departing);
update public.bookings set created_by = null where created_by in (select id from _departing);
update public.cancellation_requests set decided_by = null where decided_by in (select id from _departing);
update public.cash_disputes set resolved_by = null where resolved_by in (select id from _departing);
update public.cash_handovers set confirmed_by = null where confirmed_by in (select id from _departing);
update public.inspection_addenda set author_id = null where author_id in (select id from _departing);
update public.inspection_media set uploaded_by = null where uploaded_by in (select id from _departing);
update public.inspections set inspector_id = null where inspector_id in (select id from _departing);
update public.inspections set required_by = null where required_by in (select id from _departing);
update public.inspections set withdrawn_by = null where withdrawn_by in (select id from _departing);
update public.job_assignments set assigned_by = null where assigned_by in (select id from _departing);
update public.job_costs set approved_by = null where approved_by in (select id from _departing);
update public.job_photos set uploaded_by = null where uploaded_by in (select id from _departing);
update public.laundry_orders set created_by = null where created_by in (select id from _departing);
update public.machine_logs set operator_id = null where operator_id in (select id from _departing);
update public.operations_settings set updated_by = null where updated_by in (select id from _departing);
update public.owner_access_codes set redeemed_by_staff_id = null where redeemed_by_staff_id in (select id from _departing);
update public.owner_access_codes set released_by_staff_id = null where released_by_staff_id in (select id from _departing);
update public.owner_access_codes set revoked_by_staff_id = null where revoked_by_staff_id in (select id from _departing);
update public.payment_intents set created_by = null where created_by in (select id from _departing);
update public.payments set recorded_by = null where recorded_by in (select id from _departing);
update public.profiles set deactivated_by = null where deactivated_by in (select id from _departing);
update public.quotes set prepared_by = null where prepared_by in (select id from _departing);
update public.quotes set requested_by = null where requested_by in (select id from _departing);
update public.rate_card set updated_by = null where updated_by in (select id from _departing);
update public.reactivation_requests set decided_by = null where decided_by in (select id from _departing);
update public.receipts set issued_to = null where issued_to in (select id from _departing);
update public.service_form_definitions set created_by = null where created_by in (select id from _departing);
update public.staff_access_codes set consumed_by = null where consumed_by in (select id from _departing);
update public.staff_invites set created_by = null where created_by in (select id from _departing);
update public.staff_access_codes set created_by = null where created_by in (select id from _departing);

-- 3. Delete the non-customer profiles (CASCADE handles technician_profiles, etc.).
delete from public.profiles
  where id in (select id from _departing);

-- 4. Delete matching auth users so they can no longer sign in.
delete from auth.users
  where id in (select auth_user_id from _departing where auth_user_id is not null);

drop table _departing;

commit;

\echo
\echo Done. Remaining profiles by role:
select role::text, count(*) from public.profiles group by role;
