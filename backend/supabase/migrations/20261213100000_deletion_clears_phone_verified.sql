-- Account deletion blanked `profiles.phone` but kept `phone_verified_at`.
-- The phone-verification constraint `profiles_verified_needs_phone`
-- (20261211120000) refuses a verified flag with no number, so deletion failed.
-- This replaces the routine and clears both columns together.

create or replace function public.finalise_customer_deletion(
  p_profile uuid,
  p_phone_code text,
  p_reason text default null,
  p_deleted_by uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_blockers jsonb;
  v_bookings integer;
  v_role public.app_role;
begin
  if not (
    coalesce(auth.role(), '') = 'service_role'
    or current_user in ('postgres', 'supabase_admin')
  ) then
    raise exception 'Account deletion is finalised by the API only' using errcode = '42501';
  end if;

  select role into v_role from public.profiles where id = p_profile;
  if v_role is null then
    raise exception 'No customer profile to delete' using errcode = 'P0002';
  end if;
  if v_role <> 'customer' then
    raise exception 'Staff accounts are deactivated, never deleted' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_phone_code, '')), '') is null then
    raise exception 'A phone code is required' using errcode = '22023';
  end if;

  -- Re-check inside the transaction: a booking may have been made after the screen
  -- loaded.
  v_blockers := public.account_deletion_blockers(p_profile);
  if not coalesce((v_blockers->>'canDelete')::boolean, false) then
    raise exception 'This account still has work to settle' using errcode = 'P0001';
  end if;

  select count(*) into v_bookings from public.bookings where customer_id = p_profile;

  insert into public.account_deletions (profile_id, phone_code, reason, bookings_kept, deleted_by)
  values (p_profile, p_phone_code, nullif(btrim(coalesce(p_reason, '')), ''), v_bookings, p_deleted_by);

  -- Blank personal identity. `auth_user_id` is nulled so the Auth user (and every
  -- session) can be removed without cascading into the retained bookings.
  -- `phone_verified_at` goes with the number: a verified flag needs a number.
  update public.profiles
  set full_name = 'Deleted customer',
      phone = null,
      phone_verified_at = null,
      auth_user_id = null,
      status = 'deactivated',
      deactivated_at = now(),
      deactivated_by = p_deleted_by
  where id = p_profile;

  delete from public.addresses where customer_id = p_profile;
  delete from public.booking_drafts where customer_id = p_profile;
  delete from public.notification_preferences where user_id = p_profile;
  delete from public.device_tokens where user_id = p_profile;
  delete from public.notifications where user_id = p_profile;

  -- Chat and ticket text authored by the customer; the other side's replies and the
  -- thread itself stay for support history.
  update public.support_messages
  set body = '[Removed with the deleted account]'
  where sender_id = p_profile;
  update public.support_conversations
  set subject = null
  where customer_id = p_profile;
  update public.booking_messages
  set body = '[Removed with the deleted account]'
  where sender_id = p_profile;

  -- The rating stays for the technician's and service's record; the customer's words go.
  update public.reviews set comment = null where customer_id = p_profile;

  -- Name/phone snapshotted onto old bookings are personal data too.
  update public.bookings
  set customer_name = 'Deleted customer', customer_phone = null
  where customer_id = p_profile;

  update public.referrals
  set invitee_phone = null
  where invitee_id = p_profile;

  return jsonb_build_object(
    'bookingsKept', v_bookings,
    'profileId', p_profile
  );
end;
$$;

revoke all on function public.finalise_customer_deletion(uuid, text, text, uuid) from public;
grant execute on function public.finalise_customer_deletion(uuid, text, text, uuid) to service_role;
