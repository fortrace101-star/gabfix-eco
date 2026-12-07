# Auth 2: Database-issued owner codes, and retiring seeded accounts

**Supersedes** the owner-code parts of `Auth/Auth.md` (D-A1, D-A2, O2), `Auth_Security.md` (T2, T12, the "master code" asset), and `Auth_Operations_Runbook.md` (§1, §5.1, §5.7, §5.8). Everything else in the `Auth/` set stays valid.

> **How this was written.** From reading the migrations, `staff-access.ts`, `seed.sql`, the admin and staff apps, the tests and the existing `Auth/` documents. Nothing was run. The SQL and TypeScript here are proposals that follow the project's conventions; apply them on a local stack first (`supabase db reset`, then the test suite) before any hosted project.

---

## 0. At a glance

### What you asked for

A developer runs an SQL script. The script generates the master admin code and stores it in the database. The developer fetches it from the script's output and gives it to a person. That person enters it on the admin dashboard and registers themselves as the administrator. The project today has seeded accounts, one of them an admin, and the structure should be reworked to fit this.

### What changes

| | Today | Auth 2 |
|---|---|---|
| Where the owner code comes from | An environment secret (`ADMIN_MASTER_CODE`) the developer sets on the edge function | An SQL function the developer runs; the database generates it |
| Where it lives | Function environment, `.env.local`, shells, test runs | A table in the database (as a hash), plus the single output of the script |
| Reusable? | **Yes, forever.** It is never consumed, so it can create unlimited owners | **Single use**, expires, revocable, optionally bound to an email and phone |
| Who can issue one | Whoever holds the secret | Only the database owner role (`postgres`). Not the service key, not the edge function, not any signed-in admin |
| Owner recovery | Same permanent secret | A fresh single-use **owner recovery code** for one named owner, issued by the same script |
| Record of use | `via: master_code` in the audit log, no code id | Issue, redeem and revoke are all audited with the code id, label and DB user |
| First admin in a new project | Set the env secret, then register | Run the script, hand over the code, register |
| Seeded admin | `admin@gabfix.ug` / `gabfix2026` created by `seed.sql`, usable wherever the seed ran | Exists only in a **local, guarded dev seed**. Hosted databases get none, and a script retires any already there |

### Three decisions to confirm before building

1. **"Stored in the database, fetched by the developer."** This guide stores only a **hash** and shows the plain code **once**, as the script's result. The developer "fetches" it by reading that output. Storing a retrievable plain code would let anyone who can read the database (a backup, a leaked read replica, a compromised service key) take over the owner account. If you still want it retrievable later, Appendix B describes an encrypted option and its cost. See D2-2.
2. **SMS for the first owner.** Registration still ends with an OTP to the owner's phone (R7 in `Auth.md`). Production has no SMS provider yet (open decision O1), and the server refuses to send without one. The first owner cannot finish registering until that is solved. See §7.
3. **No permanent master secret.** Removing `ADMIN_MASTER_CODE` means every owner creation or owner recovery needs developer access to the database. That is the point, but it must be an accepted operating rule. See D2-5.

---

## 1. Current state of the ecosystem

### 1.1 Who signs in where

| App | Who | How today |
|---|---|---|
| `admin-web` (dashboard) | `admin`, `manager`, `customer_relations` | `/staff/*` routes on the single `api` edge function. Two steps: email and password, then an SMS OTP. Sessions come only from `/staff/otp/verify` |
| `erp-app` (staff and technicians) | all staff roles, including `technician` | Same `/staff/*` routes with `surface: 'erp'`. The owner code is refused here (`wrong_surface`) |
| `client-app` | `customer` | `/auth/*` routes and Google. Staff profiles get `403 staff_sign_in` on these routes, so they cannot skip the OTP |
| `backend` | | Supabase Auth plus Postgres. `staff-access.ts` (1,307 lines) holds the logic; migration `20261201090000_staff_access_codes.sql` holds the tables |

Supporting facts that shape the design:

- Staff Supabase Auth passwords are locked to random secrets; the real hash is in `staff_credentials` (PBKDF2, 210,000 iterations).
- `config.toml` has `enable_signup = true` for customers. A public sign-up cannot become staff: `handle_new_user()` copies only `full_name` and `phone` from metadata, and `guard_profile_privileges()` blocks non-admins from changing role or status. A signed-in admin can only update their own profile row through the API, so **only the service role (the edge function) can create an admin today**.
- `staff_access_codes` has a check constraint that forbids invite codes for `admin` and `customer`.
- The audit table `audit_log` accepts a null `actor_id`, which suits database-issued events.

### 1.2 How an owner is created today

```
Developer sets ADMIN_MASTER_CODE (≥ 12 chars) as an edge-function secret
        │
Person enters it on the dashboard "Create account"
        │  POST /staff/signup/start   isMasterCode(code) = SHA-256 compare to the env value
        ▼
staff_challenges row (master = true, code_id = null)  →  SMS OTP
        │  POST /staff/otp/verify
        ▼
completeSignup: createUser, profile.role = 'admin', staff_credentials, session
        (nothing is consumed; the same code works again)
```

Recovery is the same secret: `recoverStart` accepts it for any email whose profile is an admin, and `completeRecovery` resets the password and reinstates the role and active status.

### 1.3 The seeded accounts

`backend/supabase/seed.sql` (830 lines, run by `supabase db reset` via `config.toml`) creates:

| Email | Role | Profile / auth id | Phone |
|---|---|---|---|
| `admin@gabfix.ug` | **admin** | `11111111-1111-4111-8111-111111111111` | 0700000001 |
| `manager@gabfix.ug` | manager | `…-222222222222` | 0700000002 |
| `desk@gabfix.ug` | customer_relations | `…-333333333333` | 0700000003 |
| `sales@gabfix.ug` | sales_operator | `…-444444444444` | 0700000004 |
| `laundry@gabfix.ug` | laundry_operator | `…-555555555555` | 0700000005 |
| `tech1@gabfix.ug` | technician | `…-666666666666` | 0700000006 |
| `tech2@gabfix.ug` | technician | `…-777777777777` | 0700000007 |
| `customer@gabfix.ug` | customer | `…-888888888888` | 0700000008 |

All eight share the password `gabfix2026`. The file also seeds **reference data** (skills, categories, services, form definitions) and **demo jobs** (addresses, bookings, assignments, payments) that reference these profile ids. Depending on them today:

- **Tests and scripts:** `backend/tests/staff-access.test.mjs`, `api-contract.test.mjs`, `pesapal-gateway.test.mjs`, `get-admin-token.sh`, `get-customer-token.sh`, `admin-drawer-check.mjs`, `test-admin-media-read.sh`.
- **Dashboard e2e:** `admin-web/tests/global-setup.ts`, `admin-smoke.spec.ts`, `playwright.config.ts`.
- **Dev convenience:** `admin-web/src/components/Login.tsx` shows "use this account" buttons, correctly gated by `import.meta.env.DEV`.

### 1.4 Findings

| # | Finding | Evidence | Why it matters here |
|---|---|---|---|
| G1 | The master code is **never consumed**. `completeSignup` sets no `code_id` for it and claims nothing. | `staff-access.ts` `signupStart` (master branch) and `completeSignup` | One leaked or remembered secret can create any number of owners, with no way to tell them apart in the audit log (`via: 'master_code'`). |
| G2 | The secret lives in the function environment, `.env.local`, developers' shells and **16 places in the test suite** (`ADMIN_MASTER_CODE is required…`). | `staff-access.test.mjs` | Wide exposure. Rotating it means redeploying. |
| G3 | Nothing in the database records who was given the owner code, when, or whether it was used. | no table | No accountability for the most powerful credential. |
| G4 | The seed gives every database it runs on a **working admin** with a known password. The legacy sign-in path (`staff_credentials` missing → `signInWithPassword`) accepts it, then migrates it. | `staff-access.ts` `login`, `seed.sql` | If the seed was ever run on a hosted project, or someone runs it by hand, a known owner credential exists. Retiring them in production is still an open item (Runbook §6 step 8; progress report "adjustment #10"). |
| G5 | `seed.sql` mixes three things: dev accounts (about lines 1–62), reference data and technicians (64–737), demo jobs (739–830). Technicians and bookings point at seeded profile ids. | `seed.sql` | The accounts cannot just be deleted; the file has to be split. |
| G6 | First-owner registration needs an SMS OTP. With no provider configured, production **fails closed** (`sms_not_configured`) unless `STAFF_OTP_ECHO=true`. | `echoMode()`, Runbook §4 | The new bootstrap path is blocked in production until SMS is solved (decision O1). |
| G7 | **Bug:** the failure path of `completeRecovery` calls `auth.admin.deleteUser(authUserId)`. That is copied from the sign-up rollback, where deleting the half-made user is right. In recovery the user is the **existing owner**. | `staff-access.ts`, end of `completeRecovery` | A database error after the password write could delete the owner's account. Fix as part of this work (§4.6). |
| G8 | Docs still describe the environment-secret design. | `Auth/Auth.md`, `Auth_Security.md`, `Auth_Operations_Runbook.md` | They must be updated so nobody reintroduces the env secret. See §10. |
| G9 | Customer sign-up is public (`enable_signup = true`), staff are created only by the edge function with the service role. | `config.toml`, `handle_new_user` | Good. The design depends on it staying that way: no database role other than the service role may be able to set `role = 'admin'`. |

---

## 2. Target design

### 2.1 Principles

1. The owner code is **minted in the database, by a person with database-owner access**, and nowhere else.
2. The database keeps **only a hash**. The plain code exists once, in the script's output.
3. A code is **single use, short-lived, revocable**, and can be bound to an email and phone.
4. **Verification happens in the database**, so the code format and hash are independent of the edge function's environment and pepper.
5. Nothing grants the service role the ability to **read or create** owner codes. A leaked service key cannot mint an owner.
6. Seeded accounts exist **only** where a developer explicitly creates a local database.

### 2.2 Decisions

| # | Decision | Why |
|---|---|---|
| D2-1 | `issue_owner_code()` is executable only by the database owner (`postgres`). It also refuses to run when called through the API (it checks for PostgREST's `request.jwt.claims`). | Owner creation stays under developer control (R1). A leaked service key or a compromised admin cannot mint an owner. |
| D2-2 | Store `SHA-256(normalised code)` and a 4-character hint. Return the plain code once from the function. | A database read, backup or replica must not reveal a usable code. The developer still "fetches" it, from the script result. |
| D2-3 | Two kinds: `signup` (creates a new owner) and `recovery` (resets one named owner). Defaults: signup 72 hours, recovery 24 hours, hard maximum 7 days. | Replaces the permanent secret with scoped, expiring tickets. |
| D2-4 | Codes are **100 bits** (20 characters of Crockford base32), shown as `GBX-XXXX-XXXX-XXXX-XXXX-XXXX`. Typing mistakes (`O`, `I`, `L`) are corrected by normalisation. | Strong against guessing even before throttling, and easy to read aloud or type. |
| D2-5 | `ADMIN_MASTER_CODE` is **removed**. After cut-over the function ignores it. | A permanent shared secret is the weakness (G1, G2). |
| D2-6 | Redemption is **atomic and happens at the end of OTP verification**, like staff codes. A failed sign-up releases the code so the person can retry. | No half-created owners and no burned codes. |
| D2-7 | Issue, redeem, release and revoke each write an `audit_log` row (code id, kind, label, DB user, client address). | Accountability (G3). |
| D2-8 | `seed.sql` is split. Dev accounts live in a **local-only, guarded file**. A script retires seeded accounts on any hosted database. | Closes G4 and G5. |
| D2-9 | Cut-over runs **both** mechanisms for one release, with a log warning when the legacy env secret is used. Then the env secret is removed. | No lock-out while the new path is proven. |
| D2-10 | The legacy "migrate on first sign-in" path is allowed only on a local stack or behind an explicit flag. | Closes the remaining way a known password can become a session (G4). |
| D2-11 | Everything else in `Auth.md` is unchanged: invite and recovery codes for other roles, the OTP, surface rules, deactivation rules. | Smallest possible change. |

### 2.3 Life of an owner code

```
 DEVELOPER (database owner)                 PERSON                      EDGE FUNCTION + DB
 ──────────────────────────                 ──────                      ──────────────────
 ./backend/scripts/issue-owner-code.sh
   → issue_owner_code('signup', …)
   stores hash + hint + expiry  ───────────────────────────────────────►  owner_access_codes
   prints  GBX-7K2Q-…  (once)
        │
        │  hands the code over in person / by call
        ▼
                                        Dashboard → "Create account"
                                        code + name + email + phone + password
                                              │  POST /staff/signup/start
                                              ▼
                                                                   owner_code_check (hash lookup, no consume)
                                                                   checks bound email/phone, surface = admin
                                                                   challenge saved (owner_code_id), OTP sent
                                        enters the 6-digit OTP
                                              │  POST /staff/otp/verify
                                              ▼
                                                                   owner_code_claim  (atomic, single use)
                                                                   createUser, profile.role = 'admin'
                                                                   owner_code_finish (consumed_by = profile)
                                                                   audit row, session returned
```

Owner recovery is the same shape with `recovery`: the developer runs the script with the owner's email, hands over the new code, and the owner uses **Reset password** on the dashboard.

### 2.4 What stays exactly as it is

- Invite and recovery codes issued by an owner to staff (`staff_access_codes`, `/staff/codes`).
- Sign-in, OTP, throttles, challenge table, password hashing, session minting.
- Surface rules: the owner code works only on the admin dashboard.
- The `Team` page and owner-only access to code issuance.

---

## 3. Database: the owner-code migration

**New file:** `backend/supabase/migrations/20261207120000_owner_access_codes.sql`. It is additive and safe to apply before any code changes.

### 3.1 Table

```sql
begin;

create extension if not exists pgcrypto;

create table public.owner_access_codes (
  id                uuid primary key default gen_random_uuid(),

  -- signup   = creates a NEW owner account
  -- recovery = resets ONE existing owner (and reinstates them)
  kind              text not null check (kind in ('signup', 'recovery')),

  -- SHA-256 (hex) of the normalised code. The code itself is never stored.
  code_hash         text not null unique,
  code_hint         text not null,                 -- last 4 characters, for the overview

  label             text,                          -- who it is for, free text from the developer

  -- recovery codes name the owner; signup codes may optionally be bound to an email / phone.
  target_profile_id uuid references public.profiles (id) on delete cascade,
  bound_email       text check (bound_email is null or bound_email = lower(bound_email)),
  bound_phone       text check (bound_phone is null or bound_phone ~ '^07[0-9]{8}$'),

  issued_by         text not null default session_user,       -- the database role that ran the script
  issued_from       inet default inet_client_addr(),
  issued_at         timestamptz not null default now(),
  expires_at        timestamptz not null,

  consumed_at       timestamptz,
  consumed_by       uuid references public.profiles (id) on delete set null,
  revoked_at        timestamptz,

  constraint owner_codes_recovery_target check ((kind = 'recovery') = (target_profile_id is not null)),
  constraint owner_codes_expiry_after_issue check (expires_at > issued_at)
);

create index owner_access_codes_open_idx
  on public.owner_access_codes (expires_at)
  where consumed_at is null and revoked_at is null;

alter table public.owner_access_codes enable row level security;

-- Nobody reaches this table directly: not the browser, and NOT the service role.
-- (Supabase grants the service role everything on new tables by default; take it back.)
revoke all on public.owner_access_codes from public, anon, authenticated, service_role;

comment on table public.owner_access_codes is
  'Single-use owner (admin) sign-up and recovery codes. Issued only by the database owner via issue_owner_code(). Hash only; plain code is shown once.';

-- The staff challenge remembers which owner code started it.
alter table public.staff_challenges
  add column owner_code_id uuid references public.owner_access_codes (id) on delete cascade;
```

### 3.2 Normalising, hashing and generating

```sql
-- Upper-case, drop everything that is not a letter or digit, apply Crockford's
-- look-alike rules (O→0, I→1, L→1), and drop the cosmetic "GBX" prefix.
create or replace function public.owner_code_normalise(p_code text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select case when length(n) = 23 and left(n, 3) = 'GBX' then substr(n, 4) else n end
  from (
    select translate(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 'OIL', '011') as n
  ) s;
$$;

create or replace function public.owner_code_hash(p_code text)
returns text
language sql
immutable
set search_path = public, extensions, pg_temp
as $$
  select encode(digest(public.owner_code_normalise(p_code), 'sha256'), 'hex');
$$;

-- 20 symbols of Crockford base32 = 100 bits. 256 is divisible by 32, so taking a
-- byte modulo 32 has no bias.
create or replace function public.owner_code_generate()
returns text
language plpgsql
volatile
set search_path = public, extensions, pg_temp
as $$
declare
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  bytes bytea := gen_random_bytes(20);
  result text := '';
  i int;
begin
  for i in 0..19 loop
    result := result || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return result;
end;
$$;

revoke all on function public.owner_code_normalise(text) from public;
revoke all on function public.owner_code_hash(text) from public, anon, authenticated;
revoke all on function public.owner_code_generate() from public, anon, authenticated;
```

### 3.3 `issue_owner_code()`: the script's entry point

This is what the developer runs. Only the database owner can execute it.

```sql
create or replace function public.issue_owner_code(
  p_kind        text default 'signup',
  p_label       text default null,
  p_ttl         interval default null,
  p_email       text default null,     -- recovery: the owner's email (required). signup: bind to this email (optional)
  p_phone       text default null,     -- optional: bind to this phone, 07XXXXXXXX
  p_revoke_open boolean default false  -- also revoke earlier unused codes of this kind (and owner)
)
returns table (
  code       text,          -- THE ONLY TIME THE PLAIN CODE EXISTS
  code_id    uuid,
  kind       text,
  expires_at timestamptz,
  label      text,
  for_email  text
)
language plpgsql
security definer
set search_path = public, extensions, auth, pg_temp
as $$
declare
  v_email   text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone   text := nullif(btrim(coalesce(p_phone, '')), '');
  v_ttl     interval;
  v_target  uuid;
  v_plain   text;
  v_id      uuid;
  v_expires timestamptz;
begin
  -- Never callable through the REST API, even if a grant is added by mistake.
  if coalesce(current_setting('request.jwt.claims', true), '') <> '' then
    raise exception 'owner codes cannot be issued through the API' using errcode = '42501';
  end if;

  if p_kind not in ('signup', 'recovery') then
    raise exception 'kind must be signup or recovery';
  end if;
  if v_phone is not null and v_phone !~ '^07[0-9]{8}$' then
    raise exception 'phone must look like 07XXXXXXXX';
  end if;

  v_ttl := coalesce(p_ttl, case p_kind when 'signup' then interval '72 hours' else interval '24 hours' end);
  if v_ttl <= interval '0' or v_ttl > interval '7 days' then
    raise exception 'ttl must be between 0 and 7 days';
  end if;

  if p_kind = 'recovery' then
    if v_email is null then
      raise exception 'a recovery code needs the owner''s email';
    end if;
    select p.id into v_target
    from public.profiles p
    join auth.users u on u.id = p.auth_user_id
    where lower(u.email) = v_email and p.role = 'admin';
    if v_target is null then
      raise exception 'no owner account found for %', v_email;
    end if;
  end if;

  if p_revoke_open then
    update public.owner_access_codes c
       set revoked_at = now()
     where c.kind = p_kind
       and c.consumed_at is null and c.revoked_at is null
       and (p_kind = 'signup' or c.target_profile_id = v_target);
  end if;

  v_plain   := public.owner_code_generate();
  v_expires := now() + v_ttl;

  insert into public.owner_access_codes
    (kind, code_hash, code_hint, label, target_profile_id, bound_email, bound_phone, expires_at)
  values
    (p_kind, public.owner_code_hash(v_plain), right(v_plain, 4), nullif(btrim(coalesce(p_label, '')), ''),
     v_target, case when p_kind = 'signup' then v_email end, v_phone, v_expires)
  returning id into v_id;

  insert into public.audit_log (actor_id, action, table_name, record_id, new_value)
  values (null, 'owner_code_issued', 'owner_access_codes', v_id::text,
          jsonb_build_object('kind', p_kind, 'label', p_label, 'expires_at', v_expires,
                             'bound_email', case when p_kind = 'signup' then v_email end,
                             'target_profile_id', v_target,
                             'issued_by', session_user, 'client', inet_client_addr()::text));

  return query select
    format('GBX-%s-%s-%s-%s-%s', substr(v_plain, 1, 4), substr(v_plain, 5, 4), substr(v_plain, 9, 4),
           substr(v_plain, 13, 4), substr(v_plain, 17, 4)),
    v_id, p_kind, v_expires, nullif(btrim(coalesce(p_label, '')), ''), v_email;
end;
$$;

-- Only the database owner (postgres). Not anon, authenticated, or service_role.
revoke all on function public.issue_owner_code(text, text, interval, text, text, boolean)
  from public, anon, authenticated, service_role;
```

### 3.4 Functions the edge function calls

These let the edge function verify and spend a code **without ever reading the table or seeing a hash**. They are granted to `service_role` only.

```sql
-- Look a code up. Does not consume it.
create or replace function public.owner_code_check(p_code text, p_purpose text)
returns table (id uuid, kind text, target_profile_id uuid, bound_email text, bound_phone text)
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  if p_purpose not in ('signup', 'recovery') or length(public.owner_code_normalise(p_code)) <> 20 then
    return;                                    -- cheap reject, same empty result as "not found"
  end if;
  return query
    select c.id, c.kind, c.target_profile_id, c.bound_email, c.bound_phone
    from public.owner_access_codes c
    where c.code_hash = public.owner_code_hash(p_code)
      and c.kind = p_purpose
      and c.consumed_at is null and c.revoked_at is null and c.expires_at > now();
end;
$$;

-- Is this code still spendable? (used again at OTP verification)
create or replace function public.owner_code_is_open(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.owner_access_codes c
    where c.id = p_id and c.consumed_at is null and c.revoked_at is null and c.expires_at > now()
  );
$$;

-- Spend it. Atomic: exactly one caller can win.
create or replace function public.owner_code_claim(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.owner_access_codes
     set consumed_at = now()
   where id = p_id and consumed_at is null and revoked_at is null and expires_at > now();
  return found;
end;
$$;

-- Record who it created or recovered.
create or replace function public.owner_code_finish(p_id uuid, p_profile uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_kind text;
begin
  update public.owner_access_codes set consumed_by = p_profile where id = p_id returning kind into v_kind;
  insert into public.audit_log (actor_id, action, table_name, record_id, new_value)
  values (p_profile, 'owner_code_redeemed', 'owner_access_codes', p_id::text,
          jsonb_build_object('kind', v_kind, 'profile_id', p_profile));
end;
$$;

-- A sign-up or recovery failed after the code was spent: give it back so the person can retry.
create or replace function public.owner_code_release(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.owner_access_codes
     set consumed_at = null, consumed_by = null
   where id = p_id and revoked_at is null;
  insert into public.audit_log (actor_id, action, table_name, record_id, new_value)
  values (null, 'owner_code_released', 'owner_access_codes', p_id::text, null);
end;
$$;

revoke all on function public.owner_code_check(text, text) from public, anon, authenticated;
revoke all on function public.owner_code_is_open(uuid)     from public, anon, authenticated;
revoke all on function public.owner_code_claim(uuid)       from public, anon, authenticated;
revoke all on function public.owner_code_finish(uuid, uuid) from public, anon, authenticated;
revoke all on function public.owner_code_release(uuid)     from public, anon, authenticated;

grant execute on function public.owner_code_check(text, text)  to service_role;
grant execute on function public.owner_code_is_open(uuid)      to service_role;
grant execute on function public.owner_code_claim(uuid)        to service_role;
grant execute on function public.owner_code_finish(uuid, uuid) to service_role;
grant execute on function public.owner_code_release(uuid)      to service_role;
```

### 3.5 Developer-only tools: revoke and overview

```sql
create or replace function public.revoke_owner_code(p_id uuid default null, p_hint text default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n integer;
begin
  if coalesce(current_setting('request.jwt.claims', true), '') <> '' then
    raise exception 'not available through the API' using errcode = '42501';
  end if;
  if p_id is null and p_hint is null then
    raise exception 'give a code id or the 4-character hint';
  end if;
  update public.owner_access_codes
     set revoked_at = now()
   where consumed_at is null and revoked_at is null
     and (p_id is null or id = p_id)
     and (p_hint is null or code_hint = upper(p_hint));
  get diagnostics n = row_count;
  insert into public.audit_log (actor_id, action, table_name, record_id, new_value)
  values (null, 'owner_code_revoked', 'owner_access_codes', p_id::text,
          jsonb_build_object('count', n, 'by', session_user));
  return n;
end;
$$;

-- What exists and what state it is in. Never shows a hash or a code.
create or replace view public.owner_codes_overview as
select c.id, c.kind, c.code_hint, c.label, c.bound_email, c.bound_phone,
       u.email as target_email, c.issued_by, c.issued_at, c.expires_at,
       case when c.revoked_at  is not null then 'revoked'
            when c.consumed_at is not null then 'used'
            when c.expires_at <= now()      then 'expired'
            else 'open' end as status
from public.owner_access_codes c
left join public.profiles p on p.id = c.target_profile_id
left join auth.users u on u.id = p.auth_user_id
order by c.issued_at desc;

revoke all on function public.revoke_owner_code(uuid, text) from public, anon, authenticated, service_role;
revoke all on public.owner_codes_overview from public, anon, authenticated, service_role;

commit;
```

> **Check on a local stack first.** Confirm `digest()` and `gen_random_bytes()` resolve (the functions set `search_path = public, extensions`, which covers both locations Supabase may install `pgcrypto` in), and that `select * from public.issue_owner_code()` fails when run through PostgREST with the service key (it must: that is the guarantee in D2-1).

---

## 4. Edge function changes (`staff-access.ts`)

All changes are inside the existing module; `index.ts` does not change.

### 4.1 Dual-run switch, then removal

Keep the old check for one release, **off by default**, so cut-over can be staged:

```ts
// Legacy: removed after cut-over (§9, step 8). On only when explicitly enabled.
const legacyMasterEnabled = (): boolean =>
  Deno.env.get('OWNER_LEGACY_MASTER') === 'on' && (Deno.env.get('ADMIN_MASTER_CODE') ?? '').length >= 12;

const isMasterCode = async (input: string): Promise<boolean> => {
  if (!legacyMasterEnabled()) return false;
  /* existing body unchanged */
};
```

Wherever `isMasterCode` returns true, add `console.warn('[staff] legacy master code used')` (log the fact, never the code). After cut-over delete `isMasterCode`, `legacyMasterEnabled`, the `ADMIN_MASTER_CODE` comment at the top of the file, and the `master` boolean.

### 4.2 A helper for the database check

Pass the **raw** input; the database normalises, so there is one implementation of normalisation for owner codes.

```ts
type OwnerCode = {
  id: string;
  kind: 'signup' | 'recovery';
  target_profile_id: string | null;
  bound_email: string | null;
  bound_phone: string | null;
};

const ownerCodeCheck = async (
  db: SupabaseClient,
  raw: string,
  purpose: 'signup' | 'recovery',
): Promise<OwnerCode | null> => {
  const { data, error } = await db.rpc('owner_code_check', { p_code: raw, p_purpose: purpose });
  if (error) {
    console.error('[staff] owner_code_check_failed', error.code ?? 'unknown');   // never log the code
    return null;
  }
  return Array.isArray(data) && data[0] ? (data[0] as OwnerCode) : null;
};
```

### 4.3 `startChallenge`: carry the owner code id

Replace the `master: boolean` parameter with the owner code id.

```ts
const startChallenge = async (
  db: SupabaseClient,
  purpose: 'signup' | 'login' | 'recover',
  surface: 'admin' | 'erp',
  phone: string,
  codeId: string | null,
  ownerCodeId: string | null,                 // was: master: boolean
  payload: Record<string, unknown> | null,
  profileId: string | null = null,
) => {
  /* … */
  await db.from('staff_challenges').insert({
    id: challengeId, purpose, surface, phone,
    otp_hash: await otpHash(challengeId, otp),
    attempts: 0,
    code_id: codeId,
    owner_code_id: ownerCodeId,
    master: false,                            // legacy column, no longer set
    payload, profile_id: profileId,
    expires_at: expiresAt, last_sent_at: new Date().toISOString(),
  });
  /* … */
};
```

Update the three callers: `signupStart` and `recoverStart` pass the owner code id (or `null`), `login` passes `null`. Add `owner_code_id` to the `ClaimedChallenge` type and to both `staff_challenges` selects in `otpVerify`.

### 4.4 Sign-up start: the owner branch

In `signupStart`, replace the `isMasterCode` branch:

```ts
let ownerCodeId: string | null = null;
let role: string;
let codeId: string | null = null;

const owner = await ownerCodeCheck(deps.admin, codeRaw, 'signup');
if (owner) {
  if (surface !== 'admin') return deps.fail(c, 403, 'wrong_surface', 'The owner code is only for the admin dashboard.');
  if (owner.bound_email && owner.bound_email !== email) {
    return deps.fail(c, 400, 'email_mismatch', 'That code was issued for a different email.');
  }
  if (owner.bound_phone && owner.bound_phone !== phone) {
    return deps.fail(c, 400, 'phone_mismatch', 'That code was issued for a different phone.');
  }
  ownerCodeId = owner.id;
  role = 'admin';                              // decided by the code kind, never by the caller
} else if (await isMasterCode(normalizedCode)) {
  /* legacy, dual-run only */
  if (surface !== 'admin') return deps.fail(c, 403, 'wrong_surface', 'The owner code is only for the admin dashboard.');
  console.warn('[staff] legacy master code used');
  role = 'admin';
} else {
  /* existing invite-code lookup, unchanged */
}

const challenge = await startChallenge(deps.admin, 'signup', surface, phone, codeId, ownerCodeId, payload);
```

### 4.5 OTP verify and sign-up completion

In `otpVerify`, next to the existing "does the access code still hold" check, add:

```ts
if (claimed.owner_code_id) {
  const { data: open } = await deps.admin.rpc('owner_code_is_open', { p_id: claimed.owner_code_id });
  if (!open) return deps.fail(c, 400, 'invalid_code', 'That code is no longer valid. Start over.');
}
```

In `completeSignup`, claim the owner code atomically **before** creating the user, finish it after, and release it on failure:

```ts
if (claimedChallenge.owner_code_id) {
  const { data: won } = await deps.admin.rpc('owner_code_claim', { p_id: claimedChallenge.owner_code_id });
  if (!won) return deps.fail(c, 400, 'invalid_code', 'That code is no longer valid. Start over.');
}

/* …create the auth user, update the profile (role comes from the challenge payload, set from the code kind)… */

if (claimedChallenge.owner_code_id) {
  await deps.admin.rpc('owner_code_finish', { p_id: claimedChallenge.owner_code_id, p_profile: newProfile.id });
}
await audit(deps.admin, authUserId, 'staff_signup', claimedChallenge.owner_code_id ?? claimedChallenge.code_id ?? null, {
  role,
  via: claimedChallenge.owner_code_id ? 'owner_code' : 'invite_code',
  surface: claimedChallenge.surface,
});

/* in the catch block, alongside "un-consume the invite code": */
if (claimedChallenge.owner_code_id) {
  await deps.admin.rpc('owner_code_release', { p_id: claimedChallenge.owner_code_id }).catch(() => undefined);
}
```

### 4.6 Recovery, and the rollback bug (G7)

```ts
// recoverStart: replace the isMasterCode branch
const owner = await ownerCodeCheck(deps.admin, codeRaw, 'recovery');
if (owner) {
  if (surface !== 'admin') return deps.fail(c, 403, 'wrong_surface', 'The owner code is only for the admin dashboard.');
  if (owner.target_profile_id !== profile.id) {                    // must be THIS owner's code
    return deps.fail(c, 400, 'invalid_code', 'That code and email do not match a Gabfix profile.');
  }
  ownerCodeId = owner.id;                                          // no status check: recovery reinstates
} else if (await isMasterCode(normalizedCode)) {
  /* legacy, dual-run only */
} else {
  /* existing recovery-code branch, unchanged */
}
```

`completeRecovery`: claim with `owner_code_claim`, reinstate when `owner_code_id` is set (replace `if (claimedChallenge.master)`), call `owner_code_finish`, and **fix the failure path**:

```ts
} catch (error) {
  // Recovery changes an EXISTING account. Never delete it. Give the code back so the owner can retry.
  console.error('[staff] recovery failed', error instanceof Error ? error.message : String(error));
  if (claimedChallenge.owner_code_id) {
    await deps.admin.rpc('owner_code_release', { p_id: claimedChallenge.owner_code_id }).catch(() => undefined);
  }
  if (claimedChallenge.code_id) {
    await deps.admin.from('staff_access_codes')
      .update({ consumed_at: null, consumed_by: null }).eq('id', claimedChallenge.code_id);
  }
  return deps.fail(c, 500, 'recovery_failed', 'We could not finish resetting that password. Start over.');
}
```

Delete the `deps.admin.auth.admin.deleteUser(authUserId)` call from this block. Add a test (§8) that forces a failure after the password write and asserts the owner still exists.

### 4.7 Close the legacy password path outside local development (D2-10)

In `login`, the branch for a profile with no `staff_credentials` row signs in with the Supabase password and migrates it. Seeded accounts rely on it. Allow it only where it is meant to be:

```ts
const legacyLoginAllowed = (): boolean => echoMode() || Deno.env.get('STAFF_LEGACY_LOGIN') === 'on';

} else {
  if (!legacyLoginAllowed()) {
    return deps.fail(c, 401, 'invalid_credentials', 'That email and password do not match.');
  }
  /* existing signInWithPassword + migrate */
}
```

`echoMode()` is already true only on a local stack or with `STAFF_OTP_ECHO=true`, so local development and the tests keep working, and a hosted project rejects any account that never went through the staff flow.

### 4.8 Dashboard copy (no layout change)

In `admin-web/src/components/Login.tsx`, update the `headings` text so the single code field is described accurately:

| View | New `copy` |
|---|---|
| `signup` | `Enter the access code you were given (owner codes start with GBX-), then confirm your phone.` |
| `recover` | `Use the recovery code an owner issued you. Owners use the recovery code their developer provided.` |

No new screens are needed: the same sign-up and recovery views accept an owner code, and the server decides what it is.

---

## 5. The developer script

The script is a thin wrapper that runs `issue_owner_code()` and prints the result. The plain code appears **only in that output**.

### 5.1 `backend/scripts/issue-owner-code.sql`

```sql
\set ON_ERROR_STOP on

select code, kind, expires_at, label, for_email, code_id
from public.issue_owner_code(
  p_kind        => :'kind',
  p_label       => nullif(:'label', ''),
  p_ttl         => nullif(:'ttl', '')::interval,
  p_email       => nullif(:'email', ''),
  p_phone       => nullif(:'phone', ''),
  p_revoke_open => (:'revoke_open' = 'yes')
);
```

### 5.2 `backend/scripts/issue-owner-code.sh`

```bash
#!/usr/bin/env bash
# Issue a single-use OWNER code. Run by a developer with database-owner access.
#   First owner:   ./issue-owner-code.sh --label "Initial owner: Amara" --email amara@gabfix.ug --phone 0772000000
#   Owner recovery: ./issue-owner-code.sh --kind recovery --email amara@gabfix.ug
set -euo pipefail

kind=signup; label=""; ttl=""; email=""; phone=""; revoke=no
while [ $# -gt 0 ]; do
  case "$1" in
    --kind)         kind="$2";  shift 2 ;;
    --label)        label="$2"; shift 2 ;;
    --ttl)          ttl="$2";   shift 2 ;;     # e.g. "48 hours"; default 72h (signup) / 24h (recovery); max 7 days
    --email)        email="$2"; shift 2 ;;
    --phone)        phone="$2"; shift 2 ;;     # 07XXXXXXXX
    --revoke-open)  revoke=yes; shift ;;
    -h|--help)      sed -n '2,5p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

: "${DATABASE_URL:?Set DATABASE_URL to a connection string for the postgres role}"

# Make a mistake against the wrong project hard: show the host and ask to retype it.
host="$(printf '%s' "$DATABASE_URL" | sed -E 's#^[a-z]+://[^@]*@([^:/?]+).*#\1#')"
case "$host" in
  127.0.0.1|localhost) ;;
  *) printf 'About to issue an owner code on %s. Type the host to continue: ' "$host" >&2
     read -r answer; [ "$answer" = "$host" ] || { echo "Cancelled." >&2; exit 1; } ;;
esac

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 \
  -v kind="$kind" -v label="$label" -v ttl="$ttl" -v email="$email" -v phone="$phone" -v revoke_open="$revoke" \
  -f "$here/issue-owner-code.sql"
```

Local stack:

```bash
export DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:54322/postgres'   # port 54322 per config.toml
./backend/scripts/issue-owner-code.sh --label "Dev owner" --email me@gabfix.ug
```

Hosted project: use the database connection string from the Supabase dashboard (Project Settings, Database) for the `postgres` role, whichever of the direct or pooled strings your network can reach. The Supabase **SQL editor** also works (it runs as `postgres`):

```sql
select * from public.issue_owner_code('signup', 'Initial owner: Amara', null, 'amara@gabfix.ug', '0772000000');
```

### 5.3 Example output

```
          code            | kind   |       expires_at       |        label         |    for_email     |               code_id
--------------------------+--------+------------------------+----------------------+------------------+--------------------------------------
 GBX-7K2Q-M9XD-4TRH-B6WP-C3VN | signup | 2026-12-10 14:02:11+00 | Initial owner: Amara | amara@gabfix.ug  | 5c1b…
```

### 5.4 Handling the code

- It is shown **once**. If it is lost, issue another (use `--revoke-open` to cancel the old one).
- Hand it over **out of band**: in person, or by a call. Do not email it, and do not post it in a group chat. A one-to-one disappearing message is the minimum.
- Bind it to the person's **email and phone** whenever you know them. A stolen code is then useless to anyone else.
- Keep the default expiry short; you can always issue another.
- Do not run the script in CI, or anywhere its output is captured into logs.

### 5.5 Seeing and cancelling codes

```sql
-- What exists, and its state. Never shows a hash or a code.
select * from public.owner_codes_overview;

-- Cancel an unused code by id, or by the 4-character hint.
select public.revoke_owner_code(p_id => '5c1b…');
select public.revoke_owner_code(p_hint => 'C3VN');
```

---

## 6. Restructuring the seeded accounts

### 6.1 Rule

Seeded accounts with a known password exist **only on a developer's local database**. No hosted environment has them. If one ever does, a script retires them.

| Environment | Seeded accounts | Where the first admin comes from |
|---|---|---|
| Local (`supabase db reset`) | Yes, from a guarded dev file | Seeded `admin@gabfix.ug` for convenience, plus the owner-code path for testing it |
| Automated tests / CI (local stack) | Yes | Tests issue owner codes through a database connection (§8) |
| Staging | No | Owner code from the script |
| Production | No | Owner code from the script |

Hosted projects are only ever updated with `supabase db push`, which applies migrations and **never** runs seeds. The remaining risk is a seed run by hand, or one that already ran, so both a guard and a retire script are included.

### 6.2 Split `seed.sql`

The file has section markers, so it splits cleanly. The accounts are not the only thing in it; the catalogue and demo jobs reference them.

```
backend/supabase/seed/
  00_dev_accounts.sql   -- the 8 accounts + phones + offline customer      (dev only, guarded)
  10_reference.sql      -- skills, categories, services, form definitions  (reference data)
  20_dev_roster.sql     -- technician profiles, skills, availability       (dev: points at seeded technicians)
  90_demo_jobs.sql      -- demo addresses, bookings, assignments, payments (dev only)
```

| New file | Take from `seed.sql` (by its markers) |
|---|---|
| `00_dev_accounts.sql` | the first `do $$ … $$` block and the eight `update public.profiles set phone` lines, plus the "Offline customer" insert |
| `10_reference.sql` | the `skills` insert under "Skills and technicians", and everything from "Catalogue" through the form definitions |
| `20_dev_roster.sql` | the `technician_profiles`, `technician_skills` and `technician_availability` inserts |
| `90_demo_jobs.sql` | everything from "Demo jobs" to the end |

Update `config.toml` (local only):

```toml
[db.seed]
enabled = true
sql_paths = [
  "./seed/00_dev_accounts.sql",
  "./seed/10_reference.sql",
  "./seed/20_dev_roster.sql",
  "./seed/90_demo_jobs.sql",
]
```

Delete the old `seed.sql` once `supabase db reset` reproduces the same row counts (check `profiles`, `services`, `bookings` before and after).

> `10_reference.sql` is the only file that is safe to apply to a hosted project, and only on purpose, by hand, if you want the starter catalogue there. The same catalogue can be built in the dashboard's Categories page. That choice is not part of this change.

### 6.3 Guard at the top of `00_dev_accounts.sql`

```sql
-- Development accounts have a published password. Refuse to create them on any
-- database that already has a real owner (one that is not a seeded id).
do $$
begin
  if exists (
    select 1 from public.profiles
    where role = 'admin'
      and auth_user_id::text not like '11111111-1111-4111-8111-%'
  ) then
    raise exception
      'Refusing to create development accounts: this database already has a real owner. Use owner codes instead.';
  end if;
end;
$$;
```

It does not protect a brand-new empty hosted project (no owner yet), which is why §6.1 keeps hosted projects seed-free and §6.5 exists.

### 6.4 What local developers keep

- `admin@gabfix.ug` / `gabfix2026` and the seven other accounts, unchanged, with the same ids, so every existing test, script and Playwright setup keeps working.
- The dev-only quick sign-in buttons in `Login.tsx` (already behind `import.meta.env.DEV`).
- A way to rehearse the real path: `./backend/scripts/issue-owner-code.sh --label "Rehearsal"`, then register a new owner on the local dashboard. In echo mode the OTP appears on screen.

### 6.5 Retire seeded accounts on a hosted database

**New file:** `backend/scripts/retire-seeded-accounts.sql`. Run it as the database owner **after** a real owner exists. It deactivates instead of deleting, because bookings, audit rows and assignments reference those ids.

```sql
begin;

-- Never leave the project without an owner.
do $$
begin
  if not exists (
    select 1 from public.profiles
    where role = 'admin' and status = 'active'
      and auth_user_id::text not like '11111111-1111-4111-8111-%'
  ) then
    raise exception 'No real active owner exists yet. Register one with an owner code first.';
  end if;
end;
$$;

create temp table _seeded on commit drop as
  select p.id as profile_id, p.auth_user_id
  from public.profiles p
  where p.auth_user_id::text like '11111111-1111-4111-8111-%';

-- 1. Deactivate the profiles and take technicians off the assignable roster.
update public.profiles
   set status = 'deactivated', deactivated_at = now()
 where id in (select profile_id from _seeded) and status <> 'deactivated';

update public.technician_profiles set active = false
 where user_id in (select profile_id from _seeded);

-- 2. Make the password useless and block the auth user outright.
update auth.users
   set encrypted_password = crypt(gen_random_uuid()::text || gen_random_uuid()::text, gen_salt('bf')),
       banned_until = 'infinity'
 where id in (select auth_user_id from _seeded);

-- 3. Kill live sessions, staff credentials, pending challenges and any codes they issued.
delete from auth.sessions        where user_id    in (select auth_user_id from _seeded);
delete from public.staff_credentials where profile_id in (select profile_id from _seeded);
delete from public.staff_challenges  where profile_id in (select profile_id from _seeded);
update public.staff_access_codes
   set revoked_at = now()
 where consumed_at is null and revoked_at is null
   and created_by in (select profile_id from _seeded);

insert into public.audit_log (actor_id, action, table_name, record_id, new_value)
select null, 'seeded_accounts_retired', 'profiles', null,
       jsonb_build_object('count', count(*), 'by', session_user) from _seeded;

-- Report.
select p.full_name, p.role, p.status, u.banned_until
from public.profiles p join auth.users u on u.id = p.auth_user_id
where p.id in (select profile_id from _seeded)
order by p.role;

commit;
```

Also check whether **demo data** reached the hosted project (the `90_demo_jobs.sql` rows). That is not auth, but the same mistake probably caused both:

```sql
select count(*) from public.bookings where reference in ('GBX-DONE');   -- adjust to the references the seed creates
```

Check `auth.sessions` exists on your Supabase Auth version before running (it does on current GoTrue; if not, delete from `auth.refresh_tokens` instead).

---

## 7. The first owner on a hosted project: the SMS dependency

Registration is two-step (R7). After the code is accepted, the server texts a 6-digit OTP to the phone the owner typed. On a hosted project with no SMS channel the server **refuses** (`sms_not_configured`) unless echo is on. That is correct security behaviour, and it means the first owner cannot register until one of these is true.

| Option | What it takes | Risk |
|---|---|---|
| **A. Configure SMS first (recommended)** | Pick the provider (open decision O1), set `STAFF_SMS_WEBHOOK_URL` and `STAFF_SMS_WEBHOOK_TOKEN` on the function (contract in Runbook §4) | None beyond the provider itself |
| **B. A supervised echo window** | Set `STAFF_OTP_ECHO=true`, the developer sits with the new owner, the owner registers, then unset it and redeploy at once | While echo is on, every staff sign-in shows its OTP in the API response, so a password alone is enough. Acceptable only on a project with no other staff and no public launch, for minutes, and with the unset step verified |
| **C. A bypass for owner sign-up only** | Not offered | Breaks `Auth_Security` rule 1 ("no default or test OTP") and creates a permanent hole |

**If the phone is wrong.** Recovery sends its OTP to the phone saved on the profile, so a typo at registration locks the owner out of recovery as well. The documented break-glass is a developer-run statement (O4 in `Auth.md`):

```sql
update public.profiles set phone = '0772000000'
where auth_user_id = (select id from auth.users where lower(email) = 'amara@gabfix.ug');
```

Binding the code to the owner's phone when it is issued (`--phone`) reduces the chance of that typo.

---

## 8. Tests

### 8.1 Replacing `ADMIN_MASTER_CODE` in the existing suite

`backend/tests/staff-access.test.mjs` reads `process.env.ADMIN_MASTER_CODE` and throws in 16 places when it is short. Replace it with a helper that asks the **database** for a code. Tests can do that because they connect as `postgres`; the service key used elsewhere in the suite deliberately cannot (D2-1).

```bash
cd backend && npm i -D pg
```

```js
// backend/tests/helpers/owner-code.mjs
import pg from 'pg';

const DB_URL = process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

/** Issue an owner code the way the developer script does. Returns { code, code_id, … }. */
export async function issueOwnerCode({ kind = 'signup', label = 'test', ttl = null, email = null, phone = null } = {}) {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    const { rows } = await client.query(
      'select * from public.issue_owner_code($1, $2, $3::interval, $4, $5)',
      [kind, label, ttl, email, phone],
    );
    return rows[0];
  } finally {
    await client.end();
  }
}

export async function sql(text, params = []) {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try { return (await client.query(text, params)).rows; } finally { await client.end(); }
}
```

Edits to `staff-access.test.mjs`:

- Delete `adminMasterCode`, `MISSING_MASTER` and every `if (MISSING_MASTER) throw …`.
- Where a test needs an owner sign-up, call `await issueOwnerCode({ email, phone })` and post the returned `code`.
- Where a test needs owner recovery, call `await issueOwnerCode({ kind: 'recovery', email: OWNER_EMAIL })`. The seeded `admin@gabfix.ug` exists locally, so this works.
- "Wrong-surface master code" becomes "owner code on the `erp` surface" (T-OWN-7).
- "Truncated master code" becomes "a code with a character missing is refused" (T-OWN-8).
- The 8-character-master test (T-SEC-12) is obsolete; the entropy is now fixed by the generator.
- Remove `ADMIN_MASTER_CODE` from `.env.local`, from the `npm test` instructions and from the session notes.

### 8.2 New cases (`backend/tests/owner-codes.test.mjs`)

| ID | Case | Expect |
|---|---|---|
| T-OWN-1 | Issue a signup code | Format `GBX-XXXX-…` (5 groups of 4); the table holds a 64-character hash, and no column contains the plain code |
| T-OWN-2 | Sign up with it and verify the OTP | Account with role `admin`; overview shows `used`; `consumed_by` is the new profile |
| T-OWN-3 | Use the same code twice | Second attempt `invalid_code` |
| T-OWN-4 | Expired code (issue with `ttl = '1 second'`, wait) | `invalid_code` |
| T-OWN-5 | Revoked code | `invalid_code` |
| T-OWN-6 | Code bound to an email or phone, then a different one | `email_mismatch` / `phone_mismatch`; code stays open |
| T-OWN-7 | Owner code on the `erp` surface | `wrong_surface`; code stays open |
| T-OWN-8 | Lowercase, spaces, no prefix, `O` for `0`, `I` for `1` | All accepted; one character missing refused |
| T-OWN-9 | Two sign-ups racing on one code | Exactly one owner created |
| T-OWN-10 | Failure after the claim (force a conflicting phone between start and verify) | No owner created, code released and usable again |
| T-OWN-11 | Recovery code for an owner, including a deactivated owner | Password reset, role `admin`, status `active`, code used |
| T-OWN-12 | Recovery code for owner A with owner B's email | `invalid_code` |
| T-OWN-13 | Force a failure after the password write in recovery | **The owner still exists** (regression for G7); code released |
| T-OWN-14 | Staff invite code for `admin` is impossible; an owner code cannot create a `manager` | Constraint holds; role always `admin` for owner codes |
| T-OWN-15 | Call `rpc/issue_owner_code`, `rpc/owner_code_claim` and `select` on `owner_access_codes` and `owner_codes_overview` with the **service key**, the anon key and a normal user token | Every one denied (the service key may call only `check`, `is_open`, `claim`, `finish`, `release`; it cannot read the table or issue) |
| T-OWN-16 | 31 wrong codes from one IP within 15 minutes | `too_many_attempts` (existing throttle still in front) |
| T-OWN-17 | Function started with a legacy `ADMIN_MASTER_CODE` set and `OWNER_LEGACY_MASTER` unset | Legacy secret refused. Needs a function restart, so run it like T-SEC-1: manual or scripted |
| T-OWN-18 | Hosted-style start (echo off, `STAFF_LEGACY_LOGIN` unset): sign in as a seeded account | `invalid_credentials` (legacy path closed) |
| T-OWN-19 | Audit rows for issue, redeem, release and revoke | Present; none contains a code, hash or password |
| T-OWN-20 | `retire-seeded-accounts.sql` | Refuses when no real owner exists; otherwise seeded accounts cannot sign in, the real owner is untouched |
| T-OWN-21 | Run `00_dev_accounts.sql` after a real owner exists | Raises "already has a real owner" |

### 8.3 Manual and browser checks

| ID | Check |
|---|---|
| T-MAN-OWN-1 | On the dashboard: Create account, enter an owner code, name, email, phone, password, then the OTP. Land in the app as an owner with the Team page visible |
| T-MAN-OWN-2 | Reset password with an owner recovery code; sign in with the new password |
| T-MAN-OWN-3 | Expired, used and wrong codes each show the same calm message and never reveal which |
| T-MAN-OWN-4 | Rehearse the whole of §9 on staging with a copy of production data |

---

## 9. Cut-over plan for a live system

Do it in this order. Each step has a check and a way back.

| # | Step | Check | Way back |
|---|---|---|---|
| 0 | Back up the database. Rehearse everything below on staging with a copy of production. Decide how SMS will work (§7) | Staging run is clean | n/a |
| 1 | Apply `20261207120000_owner_access_codes.sql` (`supabase db push`) | `select * from public.owner_codes_overview;` returns zero rows; service key cannot call `issue_owner_code` (T-OWN-15) | Additive; nothing depends on it yet |
| 2 | Deploy the edge function with **both** mechanisms. Set `OWNER_LEGACY_MASTER=on` only if you still rely on the old secret for recovery during the window. Leave `STAFF_LEGACY_LOGIN` unset on hosted | Existing staff sign-in still works; invite codes still work | Redeploy the previous function version |
| 3 | Developer issues the first real owner code (`issue-owner-code.sh --label … --email … --phone …`) and hands it over | `owner_codes_overview` shows it `open` | `revoke_owner_code` |
| 4 | The owner registers on the dashboard and completes the OTP | Overview shows `used`; the audit log has `owner_code_issued`, `owner_code_redeemed` and `staff_signup` | Revoke and reissue |
| 5 | **Rehearse recovery:** issue a `recovery` code for that new owner, reset their password, sign in again | Role `admin`, status `active` | n/a |
| 6 | Run `retire-seeded-accounts.sql` (§6.5) | Each seeded email is refused at sign-in; the real owner works; no active technician is a seeded one | The script deactivates rather than deletes; reactivate by hand if an account was real |
| 7 | Unset `OWNER_LEGACY_MASTER`. Watch the logs for `legacy master code used` over one release | No such log lines | Set the flag back on temporarily |
| 8 | Delete the `ADMIN_MASTER_CODE` secret and the legacy code (`isMasterCode`, `legacyMasterEnabled`), then a later migration dropping `staff_challenges.master` | Tests pass; function starts | Restore from the previous commit |
| 9 | Update the documents (§10) and tell the team the new rule: owner creation needs a developer and the database | Docs merged | n/a |

**Rollback of the whole change.** Steps 1 to 5 are additive. Until step 7 the old path still works if enabled, so a failure in steps 3 to 5 does not lock anyone out. After step 8 the way back is a redeploy of the previous function and, if needed, issuing an owner recovery code from the database, which never depended on the old secret.

---

## 10. Documents to update

| Document | Change |
|---|---|
| `Auth/Auth.md` | R1 and R2: the master code becomes "a code the developer issues from the database". Glossary: replace **Master code** with **Owner code** (`signup`/`recovery`, single use, in `owner_access_codes`). D-A1: replace with D2-1 and D2-2. D-A2 stays, now "owner codes work only on the admin dashboard". D-A3 stays. O2: closed (no permanent secret). F1 and F2 flows: add "developer issues the code first" |
| `Auth/Auth_Security.md` | Assets: replace "The master code" with "Owner codes and database-owner access". Rewrite T2 and T12. Add T20 to T27 from §11 below |
| `Auth/Auth_Operations_Runbook.md` | §1 remove `ADMIN_MASTER_CODE`, add `STAFF_LEGACY_LOGIN`, `OWNER_LEGACY_MASTER` (temporary). §3 first deployment: add the code step. §5.1 Create the first owner: use `issue-owner-code.sh`. §5.4 owner forgot password: issue a `recovery` code. §5.7 and §5.8 (disable or rotate the master code) are replaced by "revoke codes" (§5.5 here). §6 step 8 becomes §6.5 here. §7 add the overview and revoke queries |
| `Auth/Auth_Implementation_Guide.md`, `Auth_API_Reference.md`, `Auth_Test_Plan.md` | Mention the new RPCs, the `owner_code_id` column and T-OWN-1 to 21; remove the master-code env tests |
| `session-2026-12-04-auth-implementation-progress.md` and `Auth_Implementation_Progress.md` | Add an Auth 2 section; adjustment #10 ("retire gabfix2026 accounts in production") is now step 6 of §9 |
| `supabase-guidelines.md` | Rule 1: seeds are split; `db push` never seeds; dev accounts are guarded |
| `README.md` | Link this document next to `Auth/Auth.md` |

---

## 11. Security review of the change

New and changed threats. Numbering continues from `Auth_Security.md`.

| # | Threat | Control |
|---|---|---|
| T20 | A stolen or leaked **service key** is used to create an owner | The service role cannot execute `issue_owner_code`, cannot read `owner_access_codes`, and the issue function refuses any call that carries API claims. It can only check or spend a code someone already holds |
| T21 | A signed-in admin or manager tries to mint an owner | Same as T20; they have no grant, and a REST call to the function is refused |
| T22 | An owner code is **intercepted while being handed over** | Short expiry, single use, email and phone binding, OTP to the bound phone as a second factor, revocable, handover out of band (§5.4) |
| T23 | A code is **guessed** | 100 bits of entropy; existing throttle of 30 attempts per 15 minutes per IP; one vague error for every failure |
| T24 | A **database reader** (backup, replica) finds codes | Only a SHA-256 of a 100-bit random value is stored. It cannot be reversed or practically brute-forced. No pepper is needed at this entropy |
| T25 | The developer's **terminal or shell history** records the code | The code is in the output, never in an argument or environment variable. Do not run the script where output is captured. SQL editor history stores the query text, not its result |
| T26 | **Replay:** the same code used for a second owner | Atomic claim; single use (T-OWN-3, T-OWN-9) |
| T27 | A **known seeded password** gives a session on a hosted project | Hosted projects are never seeded; the legacy password path is closed outside local development (D2-10); retire script; guard in the dev seed |
| T28 | A failed owner recovery **deletes the owner** (G7) | Rollback no longer deletes the user; regression test T-OWN-13 |

**Residual risks, stated plainly.**

- Anyone with `postgres` access to the database can mint an owner. That is the intended trust boundary, so protect that credential like the root key it is and keep the number of people who hold it small.
- The first-owner window on a project with no SMS is the weakest moment (§7).
- A wrong phone on the profile can lock an owner out of recovery; the fix is a developer SQL statement (§7).

---

## 12. Acceptance checklist

- [ ] `issue_owner_code` works for the database owner and is refused for the service key, the anon key and any API caller.
- [ ] The plain code appears only in the script output; the table holds only hashes.
- [ ] A new owner can register with a code, a name, email, phone and password, then the OTP, and lands with full admin rights.
- [ ] The same code cannot be used twice, after expiry, or after revocation.
- [ ] A code bound to an email and phone refuses others.
- [ ] An owner can be recovered with a fresh recovery code, including a deactivated owner, and recovery never deletes the account.
- [ ] `ADMIN_MASTER_CODE` is removed everywhere, and the tests no longer need it.
- [ ] The seed is split; local development still has its eight accounts; the guard refuses a database with a real owner.
- [ ] `retire-seeded-accounts.sql` has been run on every hosted project and none of the seeded emails can sign in.
- [ ] A hosted project (echo off, legacy login off) rejects an account that never went through the staff flow.
- [ ] All T-OWN tests pass alongside the existing 75; `tsc` and the admin and staff app builds still pass.
- [ ] The documents in §10 are updated.

---

## 13. Open questions

| # | Question | Default used |
|---|---|---|
| Q1 | Should the first owner's code always be bound to their email and phone? | Recommended, not forced. The script accepts both |
| Q2 | Will you ever need more than one owner, and should an existing owner be able to ask for another owner code? | No. Owner creation stays with the developer |
| Q3 | SMS provider and timing (O1) | Blocks first-owner registration on hosted projects (§7) |
| Q4 | Is there a seeded environment already in production, and does it contain demo bookings? | Assumed possible. Run the checks in §6.5 |
| Q5 | Should a code ever be retrievable after issue? | No (Appendix B shows the cost if you want it) |
| Q6 | Keep the dev quick sign-in buttons in `Login.tsx`? | Yes, they are `DEV`-only |

---

## Appendix A: files touched

| Area | Files |
|---|---|
| Database | new `migrations/20261207120000_owner_access_codes.sql`; later cleanup migration dropping `staff_challenges.master` |
| Edge function | `functions/api/staff-access.ts` (owner branch in sign-up and recovery, `startChallenge`, `ClaimedChallenge`, `otpVerify`, `completeSignup`, `completeRecovery` rollback fix, legacy login guard) |
| Scripts | new `backend/scripts/issue-owner-code.sh`, `issue-owner-code.sql`, `retire-seeded-accounts.sql` |
| Seeds | `seed.sql` replaced by `seed/00_dev_accounts.sql`, `10_reference.sql`, `20_dev_roster.sql`, `90_demo_jobs.sql`; `config.toml` `[db.seed]` |
| Tests | new `tests/helpers/owner-code.mjs`, `tests/owner-codes.test.mjs`; edit `staff-access.test.mjs`; `backend/package.json` (`pg`) |
| Dashboard | `admin-web/src/components/Login.tsx` (copy only) |
| Docs | the list in §10 |
| Unchanged | `erp-app`, `client-app`, the Team page, `/staff/codes` routes, throttles, OTP, session minting |

## Appendix B: if the code must be retrievable later

You described the code as stored and then fetched. This guide shows it once instead, because a stored plain code turns every database read into an owner takeover. If you still need to re-read an unused code, the least-bad option is **Supabase Vault**, which stores secrets encrypted with a key held outside normal table access:

```sql
-- in issue_owner_code, after the insert:
perform vault.create_secret(v_plain, 'owner_code:' || v_id::text, coalesce(p_label, 'owner code'));

-- developer-only, postgres role:
create or replace function public.reveal_owner_code(p_id uuid)
returns text language sql security definer set search_path = public, vault, pg_temp as $$
  select s.decrypted_secret from vault.decrypted_secrets s
  where s.name = 'owner_code:' || p_id::text
    and exists (select 1 from public.owner_access_codes c
                where c.id = p_id and c.consumed_at is null and c.revoked_at is null and c.expires_at > now());
$$;
revoke all on function public.reveal_owner_code(uuid) from public, anon, authenticated, service_role;
```

Delete the vault secret in `owner_code_claim` so it disappears the moment the code is spent.

Costs: anyone with `postgres` access, or with a restore plus the platform key, can read an unused code. The hash design has no such path. Check that the Vault extension is enabled on your hosted project and in the local stack before relying on this. The recommendation stays with the hash and a re-issue when a code is lost.
