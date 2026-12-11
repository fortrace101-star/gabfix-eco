-- Push registration for the staff app.
--
-- `device_tokens.expo_push_token` is unique, so a handset that changes account
-- (a shop phone shared by two technicians) hit the unique constraint and the
-- client's upsert failed against the old row, which RLS hides. Registration
-- then failed silently and that phone never received another push. The customer
-- app already reassigns the token in the API (`POST /device-tokens`); the staff
-- app writes straight through the anon client, so it needs the same behaviour
-- here.

create or replace function public.register_device_token(p_token text, p_platform text)
returns public.device_tokens
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.my_profile_id();
  v_token text := btrim(coalesce(p_token, ''));
  v_row public.device_tokens;
begin
  if v_me is null then
    raise exception 'Sign in before registering a device.' using errcode = '42501';
  end if;
  if v_token = '' then
    raise exception 'A push token is required.' using errcode = '22023';
  end if;
  if p_platform is null or p_platform not in ('ios', 'android') then
    raise exception 'Platform must be ios or android.' using errcode = '22023';
  end if;

  delete from public.device_tokens
   where expo_push_token = v_token
     and user_id <> v_me;

  insert into public.device_tokens (user_id, expo_push_token, platform, last_seen_at)
  values (v_me, v_token, p_platform, now())
  on conflict (expo_push_token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        last_seen_at = excluded.last_seen_at
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.register_device_token(text, text) from public;
grant execute on function public.register_device_token(text, text) to authenticated;
