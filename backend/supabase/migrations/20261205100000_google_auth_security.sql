-- Google Sign-In security: Custom Access Token hook (S2) and unlink helper (S1).
-- Auth hook: customers may use Google; staff may not (their second factor is the phone OTP).

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  is_staff boolean;
begin
  if event ->> 'authentication_method' = 'oauth' then
    select (p.role <> 'customer') into is_staff
    from public.profiles p
    where p.auth_user_id = (event ->> 'user_id')::uuid;

    if coalesce(is_staff, false) then
      return jsonb_build_object(
        'error', jsonb_build_object(
          'http_code', 403,
          'message', 'Staff accounts sign in with their access code and phone verification.'
        )
      );
    end if;
  end if;
  return event;
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;

-- Used by /auth/google/exchange to undo a Google link into a pre-existing password account (S1).
create or replace function public.google_unlink_identity(p_user_id uuid)
returns void
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  delete from auth.identities where user_id = p_user_id and provider = 'google';
$$;

revoke all on function public.google_unlink_identity(uuid) from public, anon, authenticated;
grant execute on function public.google_unlink_identity(uuid) to service_role;
