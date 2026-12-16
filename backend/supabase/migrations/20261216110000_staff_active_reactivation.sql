-- Phase 5 (Notifs & State §9.3 admin Staff tab): the owner can turn a staff
-- account on or off, and can answer a reactivation request. Profiles stay
-- protected by RLS, so both actions go through security-definer functions.

create or replace function public.set_staff_active(
  p_profile uuid,
  p_active boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status public.profile_status;
begin
  if not public.has_capability('manage_staff') then
    raise exception 'not allowed to change staff access' using errcode = '42501';
  end if;
  if p_profile = public.my_profile_id() then
    raise exception 'you cannot deactivate your own account' using errcode = '22023';
  end if;

  select status into v_status from public.profiles where id = p_profile;
  if v_status is null then
    raise exception 'profile % not found', p_profile using errcode = 'P0002';
  end if;

  update public.profiles
  set status = (case when p_active then 'active' else 'deactivated' end)::public.profile_status,
      deactivated_at = case when p_active then null else now() end,
      deactivated_by = case when p_active then null else public.my_profile_id() end
  where id = p_profile;

  -- Keep the dispatch roster in step with account access.
  update public.technician_profiles
  set active = p_active
  where user_id = p_profile;
end;
$$;

create or replace function public.decide_reactivation_request(
  p_request uuid,
  p_approve boolean
)
returns public.reactivation_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.reactivation_requests;
begin
  if not public.has_capability('manage_staff') then
    raise exception 'not allowed to decide reactivation requests' using errcode = '42501';
  end if;

  select * into v_row from public.reactivation_requests where id = p_request for update;
  if v_row.id is null then
    raise exception 'reactivation request % not found', p_request using errcode = 'P0002';
  end if;
  if v_row.status <> 'pending' then
    return v_row;
  end if;

  update public.reactivation_requests
  set status = (case when p_approve then 'approved' else 'declined' end)::public.request_status,
      decided_by = public.my_profile_id(),
      decided_at = now()
  where id = p_request
  returning * into v_row;

  if p_approve then
    update public.profiles
    set status = 'active',
        deactivated_at = null,
        deactivated_by = null
    where id = v_row.profile_id;
  end if;

  return v_row;
end;
$$;

revoke all on function public.set_staff_active(uuid, boolean) from public;
revoke all on function public.decide_reactivation_request(uuid, boolean) from public;
grant execute on function public.set_staff_active(uuid, boolean) to authenticated;
grant execute on function public.decide_reactivation_request(uuid, boolean) to authenticated;
