-- A customer should see who is coming. `technician_profiles.photo_path` existed
-- but nothing ever wrote it, so every crew member showed up as initials.
--
-- The photo is attached when the desk issues a technician invite (carried on the
-- code, applied when the profile is created) and can be replaced from the roster.
-- The bucket is public: the customer app loads the photo straight from storage.

alter table public.staff_access_codes
  add column if not exists photo_path text;

comment on column public.staff_access_codes.photo_path is
  'Technician photo granted when this invite is redeemed; ignored for other roles.';

-- The bucket was created private in `20261123120400_portal_storage.sql`, but a
-- roster photo has to load in the customer app (and on the guest link) without a
-- signed URL, so it becomes public. Its customers' own avatars were never wired up.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'technician-photos',
  'technician-photos',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set public = true;

-- Public buckets serve reads without a policy; only the desk writes. Managers run
-- dispatch, so `assign_jobs` is enough alongside the owner's `manage_staff`.
drop policy if exists "technician photos insert" on storage.objects;
create policy "technician photos insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'technician-photos'
    and (public.has_capability('manage_staff') or public.has_capability('assign_jobs'))
  );

drop policy if exists "technician photos update" on storage.objects;
create policy "technician photos update"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'technician-photos'
    and (public.has_capability('manage_staff') or public.has_capability('assign_jobs'))
  )
  with check (
    bucket_id = 'technician-photos'
    and (public.has_capability('manage_staff') or public.has_capability('assign_jobs'))
  );

drop policy if exists "technician photos delete" on storage.objects;
create policy "technician photos delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'technician-photos'
    and (public.has_capability('manage_staff') or public.has_capability('assign_jobs'))
  );

-- One write path for the roster, so the console and the invite flow agree on what
-- a valid path is and the change lands in the technician audit trail.
create or replace function public.set_technician_photo(
  p_technician uuid,
  p_path text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_path text := nullif(btrim(p_path), '');
begin
  if not (public.has_capability('manage_staff') or public.has_capability('assign_jobs')) then
    raise exception 'not allowed to change technician photos' using errcode = '42501';
  end if;

  if v_path is not null
    and (v_path like '%..%' or v_path not like 'technicians/%' or length(v_path) > 300)
  then
    raise exception 'that photo path is not valid' using errcode = '22023';
  end if;

  update public.technician_profiles
  set photo_path = v_path
  where user_id = p_technician;

  if not found then
    raise exception 'technician % not found', p_technician using errcode = 'P0002';
  end if;

  return v_path;
end;
$$;

revoke all on function public.set_technician_photo(uuid, text) from public;
grant execute on function public.set_technician_photo(uuid, text) to authenticated;

comment on function public.set_technician_photo(uuid, text) is
  'Desk: set or clear the roster photo shown to the customer. Paths live in the public technician-photos bucket.';
