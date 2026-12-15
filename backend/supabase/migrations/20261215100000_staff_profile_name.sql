-- The Team page now shows only a person's name and role, and the rest of the
-- account sits in a profile dialog. That dialog lets the owner correct a name, but
-- there was no write path: `profiles.full_name` could only be set when the account
-- was created, so a typo on an invite stayed forever.
--
-- A technician also has `technician_profiles.display_name`, which is what the
-- customer sees on a booking (`technician_label` prefers it). Both are updated in
-- one call so the roster and the customer view never disagree.

create or replace function public.set_staff_name(
  p_profile uuid,
  p_full_name text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text := btrim(coalesce(p_full_name, ''));
  v_before text;
begin
  if not public.has_capability('manage_staff') then
    raise exception 'not allowed to change staff names' using errcode = '42501';
  end if;

  if length(v_name) < 2 or length(v_name) > 80 then
    raise exception 'a name must be between 2 and 80 characters' using errcode = '22023';
  end if;

  select p.full_name into v_before
  from public.profiles p
  where p.id = p_profile;

  if not found then
    raise exception 'profile % not found', p_profile using errcode = 'P0002';
  end if;

  update public.profiles
  set full_name = v_name
  where id = p_profile;

  update public.technician_profiles
  set display_name = v_name
  where user_id = p_profile;

  insert into public.audit_log (actor_id, action, table_name, record_id, old_value, new_value)
  values (
    public.my_profile_id(),
    'update',
    'profiles',
    p_profile::text,
    jsonb_build_object('full_name', v_before),
    jsonb_build_object('full_name', v_name)
  );

  return v_name;
end;
$$;

revoke all on function public.set_staff_name(uuid, text) from public;
grant execute on function public.set_staff_name(uuid, text) to authenticated;

comment on function public.set_staff_name(uuid, text) is
  'Owner: correct a staff member''s name. Also updates the technician display name the customer sees.';
