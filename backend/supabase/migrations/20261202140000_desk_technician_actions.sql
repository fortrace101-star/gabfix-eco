-- Real desk actions on a technician: availability and identity verification.
--
-- The console's two cleaner toggles were React state only, and both were mapped to
-- `technician_profiles.active`, so "off duty" and "verified" were the same flag.
-- Verification now has its own stamp, and availability writes the roster flag the
-- assignment RPC already checks (`assign_technician` refuses an inactive roster).

-- `verified_by` intentionally has no foreign key: a second FK from this table to
-- `profiles` makes PostgREST embeds (`technician_profiles → profiles`) ambiguous and
-- broke `/home`. The audit log still records the actor.
alter table public.technician_profiles
  add column verified_at timestamptz,
  add column verified_by uuid;

-- The console used to draw "Verified" from `active`, so keep that display truthful
-- for technicians already on the roster; a later check-in can still clear it.
update public.technician_profiles
set verified_at = now()
where active;

-- `audit_row()` keys on `id`, but a technician profile is keyed by `user_id`, so
-- this table needs its own audit trigger.
create or replace function public.audit_technician_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.audit_log (actor_id, action, table_name, record_id, old_value, new_value)
  values (
    public.my_profile_id(),
    tg_op,
    tg_table_name,
    coalesce(
      case when tg_op <> 'DELETE' then new.user_id::text else old.user_id::text end,
      null
    ),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger technician_profiles_audit
  after insert or update or delete on public.technician_profiles
  for each row execute function public.audit_technician_profile();

-- Availability / on-roster flag. `assign_technician` already refuses anyone who
-- is not on the active roster, so this is the flag that actually stops dispatch.
-- Dispatch work belongs to `assign_jobs` (owner and operations), not `manage_staff`.
create or replace function public.set_technician_active(
  p_technician uuid,
  p_active boolean
)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_capability('assign_jobs') then
    raise exception 'not allowed to change availability' using errcode = '42501';
  end if;

  update public.technician_profiles
  set active = p_active
  where user_id = p_technician;

  if not found then
    raise exception 'technician % not found', p_technician using errcode = 'P0002';
  end if;
end;
$$;

-- "Verify identity" stamps who checked the technician in; there is no unverify UI,
-- so a repeat press only refreshes the stamp.
create or replace function public.verify_technician(p_technician uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_capability('manage_staff') then
    raise exception 'not allowed to verify technicians' using errcode = '42501';
  end if;

  update public.technician_profiles
  set verified_at = now(),
      verified_by = public.my_profile_id()
  where user_id = p_technician;

  if not found then
    raise exception 'technician % not found', p_technician using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.set_technician_active(uuid, boolean) from public;
revoke all on function public.verify_technician(uuid) from public;
grant execute on function public.set_technician_active(uuid, boolean) to authenticated;
grant execute on function public.verify_technician(uuid) to authenticated;
