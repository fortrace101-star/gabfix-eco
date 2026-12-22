-- L1 / S-2: revoke a guest link. No revoke route existed before.
create or replace function public.guest_link_revoke(p_booking uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  update public.guest_links
  set revoked_at = now()
  where booking_id = p_booking and revoked_at is null;
  if not found then
    -- allow revoke even if already revoked (idempotent) but fail if no link exists
    if not exists (select 1 from public.guest_links where booking_id = p_booking) then
      raise exception 'No guest link exists for this booking.' using errcode = 'GL002';
    end if;
  end if;
end;
$$;

revoke all on function public.guest_link_revoke(uuid) from public;
grant execute on function public.guest_link_revoke(uuid) to service_role;
