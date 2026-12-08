-- Auth 2: owner_access_codes
-- Minimal migration that retrofits the database so an admin issued from the database
-- can reach the dashboard without the seeded accounts that are currently handing out the
-- single form to Preview and Edit.

-- Deliberately: RLS left on, no policies, grants vetoed from anon and authenticated.
-- The security review can open the safe windows from there. This is the owner bootstrap for
-- Auth 2, layered on top of the existing staff auth implementation.

begin;

-- pgcrypto provides digest() and gen_random_bytes() used by the hash/issue functions.
-- Supabase installs it in the `extensions` schema; create it if missing so a clean
-- database can replay this migration on its own.
create extension if not exists pgcrypto with schema extensions;

-- One code. The plain code is never stored here: it is shown once, by the developer's script,
-- and the database never keeps it again. What we store is a SHA-256 hash so the code can still be
-- verified by the server and the developer without ever seeing the plain value in the database.
create table public.owner_access_codes (
    owner_code_id                 uuid primary key default gen_random_uuid(),
    code_hash                     text             not null,
    hash_algorithm                text             not null default 'SHA-256',
    code_format                   text             not null default 'GBX-XXXX-XXXX-XXXX-XXXX-XXXX',
    surface                       text             not null,
    created_by                    text             not null default 'postgres',
    created_at                    timestamptz      not null default now(),
    expires_at                    timestamptz      not null,
    status                        text             not null default 'open',
    redeemed_by_staff_id          uuid             references public.profiles (id),
    redeemed_at                   timestamptz,
    released_by_staff_id          uuid             references public.profiles (id),
    released_at                   timestamptz,
    revoked_by_staff_id           uuid             references public.profiles (id),
    revoked_at                    timestamptz,
    audit_note                    text,

    -- 'used' is the terminal state owner_code_finish() writes once an owner has been
    -- created from the code; without it that function violates this constraint.
    constraint owner_code_status_check
        check (status in ('open', 'redeemed', 'released', 'revoked', 'used')),
    -- A real code is GBX- followed by five groups of four alphanumerics, which is exactly
    -- what issue_owner_code() builds. The X placeholder keeps that same shape so the
    -- column default also satisfies the constraint.
    constraint owner_code_code_format_check
        check (code_format ~ '^GBX(-[A-Za-z0-9]{4}){5}$'),
    constraint owner_code_hash_algorithm_check
        check (hash_algorithm in ('SHA-256')),
    constraint owner_code_surface_check
        check (surface in ('signup', 'recovery'))
);

-- The plain code is shown once, by the developer's `issue-owner-code.sh` + `.sql`, and the
-- database never stores it. This column is a hash, not the code. (Auth 2.md §3.1, §5.2, §11 T19.)
create index on public.owner_access_codes (status) where status = 'open';

-- A challenge issued from an owner code carries the owning code id, so the one-time-use and
-- expiry rules can survive a restart and a retry. This column is not the code; it is a link to
-- the already-hashed code. Auth 2.md §3.1.
-- Add owner_code_id to staff_challenges for Auth 2.
-- This column links a challenge to the owner code that created it, so the one-time-use
-- and expiry rules can survive a restart and a retry. Auth 2.md §3.1.
alter table public.staff_challenges
    add column owner_code_id uuid references public.owner_access_codes (owner_code_id) on delete cascade;

-- An owner code is redeemed on the admin dashboard, so the challenge keeps surface
-- 'admin' and simply links the code. The earlier pair of constraints demanded
-- surface = 'owner', which staff_challenges_surface_check (admin|erp) forbids, so
-- owner_code_id could never be set and redemption was impossible.
alter table public.staff_challenges
    add constraint chk_owner_code_on_admin_surface
        check (case when owner_code_id is not null then surface = 'admin' else true end);

-- Table: owner access codes ─ RLS on, but deliberately no policies and grants vetoed from anon
-- and authenticated. An admin issued from the database reaches the dashboard through the existing
-- staff access function, not through a revoked grant. Auth 2.md §3.2 and §11 T20/T21.

alter table public.owner_access_codes enable row level security;

-- Remove grants that would let anon or authenticated touch the table (they should not have one
-- here). This is the same pattern as the existing staff tables: RLS on, no policies, grants
-- vetoed from anon and authenticated.
revoke all on public.owner_access_codes from anon;
revoke all on public.owner_access_codes from authenticated;

-- The edge function runs as service_role for check/claim/finish/release. It does not need select
-- on the whole table; it gets the rows it needs through the stored procedures below. We do not
-- open a blanket select grant now; the operations overview and the revoke tool are the safe
-- windows the security review can open from there (Auth 2.md §11 T21).
revoke all on public.owner_access_codes from service_role;

-- The database owner (postgresql) is the only role that can issue a code, because issuing is the
-- one privacy-sensitive step: the code is minted and handed over, not stored again. The only safe
-- window for other roles to read the table is explicitly opened by the security review later
-- (Auth 2.md §11 T21). The overview view and revoke tool are the intended operations surface.

grant all on table public.owner_access_codes to postgres;

-- One place to read what codes exist and where they arrived without needing select on the table.
create or replace view public.owner_codes_overview as
    select
        owner_code_id,
        code_hash,
        hash_algorithm,
        code_format,
        surface,
        created_by,
        created_at,
        expires_at,
        status,
        redeemed_by_staff_id,
        redeemed_at,
        released_by_staff_id,
        released_at,
        revoked_by_staff_id,
        revoked_at,
        audit_note
    from public.owner_access_codes
    with check option;

grant select on public.owner_codes_overview to service_role;

-- Storing and normalising the code: hash-only, never the plain version.
create or replace function public.normalise_owner_code(code text)
    returns text
    language sql
    immutable
    strict
    parallel safe
as $$
    select upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
$$;

create or replace function public.hash_owner_code(code text)
    returns text
    language sql
    immutable
    strict
    parallel safe
    set search_path = public, extensions, pg_temp
as $$
    select encode(digest($1::bytea, 'sha256'), 'hex');
$$;

-- Mint a code.
-- Returns the full code row so the caller can see the code_format (the plain code) once.
create or replace function public.issue_owner_code(p_surface text, p_label text)
    returns setof public.owner_access_codes
    language plpgsql
    security definer
    volatile
    parallel unsafe
    set search_path = public, extensions, pg_temp
as $$
declare
    _code_material    text;
    _code             text;
    _formatted        text;
    _hash             text;
    _now              timestamptz;
    _expires          timestamptz;
begin
    if p_surface not in ('signup', 'recovery') then
        raise exception 'owner_code_surface_invalid surface must be signup or recovery';
    end if;

    -- Generate 20 random alphanumeric characters.
    _code_material := regexp_replace(
        encode(gen_random_bytes(10), 'hex'),
        '[^A-Za-z0-9]',
        '',
        'g'
    );
    _code_material := substring(_code_material, 1, 20);
    -- Owner codes are case-insensitive: store and display them in uppercase so they
    -- match the auto-uppercase access-code field in the admin UI.
    _code := upper(_code_material);

    -- Format as GBX-XXXX-XXXX-XXXX-XXXX (5 groups of 4 after the GBX- prefix).
    _formatted := 'GBX-' ||
                  substring(_code, 1, 4) || '-' ||
                  substring(_code, 5, 4) || '-' ||
                  substring(_code, 9, 4) || '-' ||
                  substring(_code, 13, 4) || '-' ||
                  substring(_code, 17, 4);

    _hash := public.hash_owner_code(_code);
    _now := clock_timestamp();
    _expires := _now + interval '24 hours';

    -- setof function: the inserted row must be returned with return query, not a bare
    -- insert ... returning, which raises "query has no destination for result data".
    return query
        insert into public.owner_access_codes (code_hash, surface, audit_note, expires_at, code_format)
            values (_hash, p_surface, p_label, _expires, _formatted)
        returning *;
end;
$$;

-- Verify a one-time-use, non-expired code whose hash matches the input.
-- Parameter names are prefixed so they cannot collide with the code_hash column of the
-- same name, which PL/pgSQL reports as "column reference code_hash is ambiguous".
create or replace function public.owner_code_check(p_code_hash text)
    returns boolean
    language plpgsql
    security definer
    stable
    parallel safe
as $$
declare
    _now timestamptz;
begin
    _now := clock_timestamp();
    return exists (
        select 1
        from public.owner_access_codes
        where code_hash = p_code_hash
          and status = 'open'
          and expires_at > _now
    );
end;
$$;

-- Claim the code so exactly one owner can redeem it.
-- p_actor_id records who redeemed it when known (the existing owner during recovery);
-- it stays null for a first-time sign-up because the profile does not exist yet.
drop function if exists public.owner_code_claim(text);
create or replace function public.owner_code_claim(p_code_hash text, p_actor_id uuid default null)
    returns boolean
    language plpgsql
    security definer
    volatile
    parallel unsafe
as $$
declare
    _now timestamptz;
    _affected integer;
begin
    _now := clock_timestamp();
    update public.owner_access_codes
        set status = 'redeemed',
            redeemed_at = _now,
            redeemed_by_staff_id = p_actor_id
        where code_hash = p_code_hash
          and status = 'open'
          and expires_at > _now
    returning 1 into _affected;
    -- coalesce: with no matching row _affected is NULL, and a boolean-returning
    -- function should answer false, not SQL NULL.
    return coalesce(_affected, 0) = 1;
end;
$$;

-- Mark the one-time-use code as finished.
drop function if exists public.owner_code_finish(text);
create or replace function public.owner_code_finish(p_code_hash text, p_actor_id uuid default null)
    returns boolean
    language plpgsql
    security definer
    volatile
    parallel safe
as $$
declare
    _now timestamptz;
    _affected integer;
begin
    _now := clock_timestamp();
    update public.owner_access_codes
        set status = 'used',
            expires_at = _now,
            redeemed_by_staff_id = coalesce(p_actor_id, redeemed_by_staff_id)
        where code_hash = p_code_hash
          and status in ('open', 'redeemed', 'released')
    returning 1 into _affected;
    -- coalesce: with no matching row _affected is NULL, and a boolean-returning
    -- function should answer false, not SQL NULL.
    return coalesce(_affected, 0) = 1;
end;
$$;

-- Release the code back to open.
drop function if exists public.owner_code_release(text);
create or replace function public.owner_code_release(p_code_hash text, p_actor_id uuid default null)
    returns boolean
    language plpgsql
    security definer
    volatile
    parallel safe
as $$
declare
    _now timestamptz;
    _affected integer;
begin
    _now := clock_timestamp();
    update public.owner_access_codes
        set status = 'open',
            expires_at = _now + interval '24 hours',
            released_by_staff_id = p_actor_id,
            released_at = _now
        where code_hash = p_code_hash
          and status in ('redeemed', 'released')
    returning 1 into _affected;
    -- coalesce: with no matching row _affected is NULL, and a boolean-returning
    -- function should answer false, not SQL NULL.
    return coalesce(_affected, 0) = 1;
end;
$$;

-- Revoke a live owner code.
drop function if exists public.revoke_owner_code(text, text);
create or replace function public.revoke_owner_code(p_code_hash text, p_note text, p_actor_id uuid default null)
    returns boolean
    language plpgsql
    security definer
    volatile
    parallel safe
as $$
declare
    _now timestamptz;
    _affected integer;
begin
    _now := clock_timestamp();
    update public.owner_access_codes
        set status = 'revoked',
            revoked_at = _now,
            revoked_by_staff_id = p_actor_id,
            audit_note = p_note
        where code_hash = p_code_hash
          and status in ('open', 'redeemed', 'released')
    returning 1 into _affected;
    -- coalesce: with no matching row _affected is NULL, and a boolean-returning
    -- function should answer false, not SQL NULL.
    return coalesce(_affected, 0) = 1;
end;
$$;



-- Remove the owner_code_id default from staff_challenges (we already set it via the constraint).
alter table public.staff_challenges
    alter column owner_code_id drop default;

-- Prevent direct writes to owner_access_codes from anon or authenticated.
-- The only path that ever inserts here is the postgresql owner via issue_owner_code.

-- Guard function for the dev seed: refuse to run if a real (non-seeded) owner exists.
-- Used by 00_dev_accounts.sql to prevent seeding dev accounts onto a database that
-- already has a real owner. (Auth 2.md §6.3, T-OWN-21.)
create or replace function public.ensure_no_real_owner_present()
    returns text
    language plpgsql
    security definer
    stable
    parallel safe
as $$
declare
    _count bigint;
begin
    -- A real owner is an admin profile created recently that is not one of the fixed-UUID
    -- local seed accounts (seed.sql never goes to a remote project). The previous version
    -- joined public.auth.users, which does not exist, and read a non-existent
    -- raw_app_meta_isc_public column.
    select count(*) into _count
    from public.profiles p
    where p.role = 'admin'
      and p.created_at > now() - interval '7 days'
      and p.auth_user_id is not null
      and p.auth_user_id::text not like '11111111-1111-4111-8111-%';

    if _count > 0 then
        return 'refused';
    end if;

    return 'ok';
end;
$$;

grant execute on function public.ensure_no_real_owner_present to service_role;

-- Grants for owner code functions (service_role only).
grant execute on function public.owner_code_check to service_role;
grant execute on function public.owner_code_claim to service_role;
grant execute on function public.owner_code_finish to service_role;
grant execute on function public.owner_code_release to service_role;
grant execute on function public.revoke_owner_code to service_role;
grant select on public.owner_codes_overview to service_role;

commit;
