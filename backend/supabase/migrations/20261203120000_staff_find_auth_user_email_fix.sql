-- `staff_find_auth_user` was written against an `email_of(uuid)` helper that this
-- project does not have, so every call raised `function email_of(uuid) does not
-- exist` and staff sign-in failed with a 500. Profiles carry no email column, so
-- the address has to come from auth.users; the function stays security definer and
-- is still executable only by service_role.

begin;

create or replace function public.staff_find_auth_user(p_email text)
returns uuid
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  select p.auth_user_id
  from public.profiles p
  join auth.users u on u.id = p.auth_user_id
  where lower(u.email) = lower(p_email)
  limit 1;
$$;

revoke all on function public.staff_find_auth_user(text) from public, anon, authenticated;
grant execute on function public.staff_find_auth_user(text) to service_role;

commit;
