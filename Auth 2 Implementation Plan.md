# Auth 2: Implementation Plan

**Companion to** [`Auth 2.md`](Auth%202.md) (the spec for this change),
[`Auth_Implementation_Plan.md`](Auth/Auth_Implementation_Plan.md) (the original auth plan),
[`Auth_Implementation_Guide.md`](Auth/Auth_Implementation_Guide.md), and
[`Auth_Operations_Runbook.md`](Auth/Auth_Operations_Runbook.md).

**What this is.** This plan orders the Auth 2 work — database-issued owner codes and retiring the
seeded `gabfix2026` accounts — on top of the existing staff-auth implementation. It is a build and
test map, not a restatement of the spec. It assumes the existing auth phases (W1 Phases 1–11, W2,
W3) are the base and Auth 2 is a later, smaller change layered on top.

**What Auth 2 changes, at the head.** It replaces the permanent `ADMIN_MASTER_CODE` master secret
with single-use, expiring owner codes minted by the database owner (`postgres`) and stored only as a
SHA-256 hash; it splits `seed.sql` so seeded accounts exist only on a guarded local dev database; and
it retires any seeded accounts that already reached a hosted database. Everything else in the `Auth/`
family stays valid (Auth 2.md §0).

**Status of the base auth work.** Read from `Auth/Auth_Implementation_Progress.md` and
`session-2026-12-04-auth-implementation-progress.md`:
- Backend migration `20261201090000_staff_access_codes.sql` applied; four tables RLS-on, no policies,
  service-role-only `staff_find_auth_user`. Corrective migration `20261203120000_staff_find_auth_user_email_fix.sql`.
- `backend/supabase/functions/api/staff-access.ts` implements sign-up, login, recovery, OTP verify/resend,
  owner routes; `index.ts` closes `/auth/login` and `/auth/otp/verify` for non-customers.
- `backend/tests/staff-access.test.mjs` (42 subtests) + `api-contract.test.mjs` = **75/75**, twice
  consecutively and again after a fresh `supabase db reset`.
- admin-web: `staff-api.ts`, `auth.ts`, `Login.tsx` (four views), `Team.tsx`, wiring, styles, smoke test —
  built, typecheck clean, build clean. Admin and Team manual cases verified in browser (Playwright).
- erp-app: `staff-api.ts`, `store/auth.tsx`, four screens, types — built, `tsc --noEmit` clean,
  `expo lint` has 3 pre-existing problems in untouched files.
- Open by design (need a restarted function with a different environment): T-SEC-1, T-SEC-3, T-SEC-4,
  T-SEC-11. Partial: T-SEC-12 (truncated secret proven; env itself not set short).
- Manual on device/emulator still open for erp-app (no JDK).
- Adjustment checklist: #1–#7 resolved/recorded; #8 (proxy header on deployed project), #9 (SMS
  provider receiver, blocked on O1), #10 (retire `gabfix2026` in production) remain.
- Open decisions from Auth.md §7: O1 SMS provider, O2 rotate/remove master after first owner, O3–O5.

**How to read this plan.** Auth 2 never re-asks the original auth phases, so its phases are additive
and run after the base work exists. Where Auth 2 reuses an existing table or function, the plan names
the existing artifact and the exact edit. The cut-over in §9 is the real risk surface: read it before
any hosted-project step.

This plan is now expressed as **implementable slices**. Each slice is a self-contained unit of work:
it has a scope, a file list, an internal build order, local gates, and the commands to run. A slice is
done when its gates pass on the local stack. The full plan (`Auth 2.md` + this document) is the index;
the slices are what you actually build in a session.

---

## 0. Decisions to confirm before building

These are the three decisions Auth 2.md §0 calls out, plus the SMS dependency that shapes the
first-owner window. Record a decision here before you start slice 1, because the migration, the script,
the acceptance checks, and the first-owner step are all shaped by them.

| # | Decision | Recommended default | Why it matters for the plan |
|---|---|---|---|
| D-A2-1 | Code stored in the DB and fetched by the developer | **Hash only; plain code shown once** as the script's output (Appendix B is the encrypted-retrievable fallback only if that is explicitly wanted) | Sets the table design, the script, and the acceptance check ("no plain code in any column") |
| D-A2-2 | SMS for the first owner | **Configure SMS first** (decision O1); a supervised echo window is a temporary, explicitly-timeboxed fallback only | Auth 2 cannot deliver the first owner on a hosted project without SMS or echo; the plan's first-owner steps are blocked until one of these is true (Auth 2.md §7) |
| D-A2-3 | No permanent master secret after cut-over | **Yes** — `ADMIN_MASTER_CODE` removed; owner creation/recovery always needs developer + database access | The plan's legacy-dual-run window and cut-over steps depend on this being the accepted rule |
| D-A2-4 | First owner code bound to email and phone? | Recommended, not forced (script accepts both) | Shapes how tests and the script exercise binding, and the "wrong email/phone" cases |
| D-A2-5 | More than one owner, or owner-issued owner codes? | No — owner creation stays with the developer | Keeps the "only postgres may call `issue_owner_code`" guarantee simple |

Record any deviation from the recommended default in this section before moving on.

---

## 1. Current state, as read from the repository

### 1.1 What already exists for owner/auth bootstrap (the base)

- **Migration** `backend/supabase/migrations/20261201090000_staff_access_codes.sql`: `staff_access_codes`,
  `staff_challenges`, `staff_credentials`, `staff_auth_attempts` — RLS on, no policies, all grants revoked
  from `anon`/`authenticated`; `staff_find_auth_user` security-definer, service_role only.
- **Corrective migration** `20261203120000_staff_find_auth_user_email_fix.sql` (append-only).
- **Edge function** `backend/supabase/functions/api/staff-access.ts`: all helpers and routes, including the
  master-code branch in `signupStart` and `recoverStart`, and the legacy "migrate on first sign-in" path in
  `login`.
- **Challenge table** `staff_challenges` already has a `master` boolean and a `code_id` column.
- **Seed** `backend/supabase/seed.sql` (830 lines) creates 8 accounts with password `gabfix2026`, plus
  reference data and demo jobs that point at seeded profile ids.
- **Owner/sign-up UI**: admin-web `Login.tsx` signup/recover views already accept a code; `Team.tsx` issues
  invite/recovery codes for staff. erp-app has sign-in/up/recover/verify screens wired to the same routes.
- **Tests**: `backend/tests/staff-access.test.mjs` reads `process.env.ADMIN_MASTER_CODE` and throws in 16
  places when it is short; `ADMIN_MASTER_CODE=<value> npm test` is 75/75.

### 1.2 What Auth 2 adds (file inventory, from Auth 2.md §12)

**New files**
- `backend/supabase/migrations/20261207120000_owner_access_codes.sql` — new table, functions, view.
- `backend/scripts/issue-owner-code.sql`, `issue-owner-code.sh` — developer script.
- `backend/scripts/retire-seeded-accounts.sql` — retire script.
- `backend/supabase/seed/00_dev_accounts.sql`, `10_reference.sql`, `20_dev_roster.sql`, `90_demo_jobs.sql` — split seed.
- `backend/tests/helpers/owner-code.mjs` — DB-issued code helper for tests.
- `backend/tests/owner-codes.test.mjs` — T-OWN-1 … T-OWN-21.

**Changed files**
- `backend/supabase/functions/api/staff-access.ts` — owner branch, `startChallenge`, `ClaimedChallenge`,
  `otpVerify`, `completeSignup`, `completeRecovery` rollback fix, legacy-login guard, legacy-master dual-run switch.
- `backend/supabase/migrations/<later cleanup migration>.sql` — drop `staff_challenges.master` (after cut-over).
- `backend/tests/staff-access.test.mjs` — replace `ADMIN_MASTER_CODE` with DB-issued codes; retarget a few cases.
- `admin-web/src/components/Login.tsx` — copy only (headings for the single code field).
- `backend/supabase/seed.sql` → deleted/replaced by the split seed; `backend/supabase/config.toml` `[db.seed]`.
- Docs: `Auth/Auth.md`, `Auth/Auth_Security.md`, `Auth/Auth_Operations_Runbook.md`,
  `Auth/Auth_Implementation_Guide.md`, `Auth/Auth_API_Reference.md`, `Auth/Auth_Test_Plan.md`,
  `session-2026-12-04-auth-implementation-progress.md` / `Auth/Auth_Implementation_Progress.md`,
  `supabase-guidelines.md`, `README.md`.
- `Auth/Auth_Implementation_Plan.md` — add an Auth 2 section (the guide says "Add an Auth 2 section").

**Unchanged** — per Auth 2.md §2.4 and §12: `erp-app`, `client-app`, the Team page, `/staff/codes` routes,
throttles, OTP, session minting, invite/recovery codes for other roles, surface rules.

### 1.3 What is deliberately not in this plan

- SMS provider choice (O1) — the plan records the dependency and the two ways past it; it does not pick the provider.
- Any edit to an already-applied migration.
- Any RLS policy on the new table (the spec deliberately leaves it RLS-on with no policies and all grants revoked).
- Anything that stores the plain owner code in the database.
- The encrypted-retrievable option (Appendix B) unless D-A2-1 is changed to "store and fetch later".

---

## 2. Sequencing principle for Auth 2

Auth 2 is additive and mostly independent of the existing flows until cut-over, so it can be built and
verified in one piece, then merged with the existing auth in a staged rollout. The ordering below is
chosen so that:

1. The new table and functions exist and are proven safe **before** any code path depends on them
   (migration first, tests second, function last of the backend pieces).
2. The function keeps the old master path working for one release, off by default, so cut-over can be
   staged rather than all-at-once.
3. The seed split and retire script are proven on the local stack before any hosted step.
4. The tests stop depending on `ADMIN_MASTER_CODE` before the secret is removed.
5. The docs are updated in the same window as the code, so nobody reintroduces the env secret.

Concretely: database → tests → function → seed split → retire script → cut-over rehearsal on local →
UI copy → docs → (later) hosted cut-over.

This plan expresses that as slices. Each slice is built and checked on its own. Slice N+1 may reuse
artifacts from slice N, but slice N is done when its own gates pass.

---

## 3. Slices

### Slice 1 — Owner-code database + functions + tests (W1-A, W1-B, W1-C)

**Goal.** A `postgres`-only way to issue single-use owner codes, stored only as a hash; service_role-only
check/claim/finish/release RPCs the edge function can call without ever seeing the code; an overview view
and a revoke tool; an owner-codes test suite (T-OWN-1 … T-OWN-21); and the function's owner branch wired
so the whole thing works end to end in echo mode on the local stack.

**Out of this slice.** The seed split (slice 2), the retire script (slice 2), the dashboard copy (slice 4),
the docs (slice 4), and any hosted-project step (slice 5). The legacy master path is kept present and off
by default in this slice; it is removed in slice 3 only after cut-over rehearsal.

**Files created in this slice**
- `backend/supabase/migrations/20261207120000_owner_access_codes.sql`
- `backend/tests/helpers/owner-code.mjs`
- `backend/tests/owner-codes.test.mjs`

**Files changed in this slice**
- `backend/supabase/functions/api/staff-access.ts`

**Files read/used, not changed**
- `backend/supabase/seed.sql` (still intact; used by the local stack and the existing suite)
- `backend/tests/staff-access.test.mjs` (still reads `ADMIN_MASTER_CODE`; untouched in this slice)

**Internal build order inside the slice**

1. **1.1 Migration.** Create `20261207120000_owner_access_codes.sql` from Auth 2.md §3 (table, normalise/hash/generate
   functions, `issue_owner_code`, `owner_code_check/is_open/claim/finish/release`, `revoke_owner_code`,
   `owner_codes_overview`, the `owner_code_id` column on `staff_challenges`, and the grants/revokes).
   Apply locally; `supabase db reset` from scratch.

   Local gates:
   - `supabase db reset` succeeds from scratch (all migrations, seed).
   - `select * from public.owner_codes_overview` returns zero rows.
   - A direct `postgres` connection can call `issue_owner_code` and get a formatted `GBX-…` code.
   - The service key, the anon key, and a normal user token **cannot** call `issue_owner_code`, cannot
     read `owner_access_codes`, and cannot select from `owner_codes_overview`. The service key **can** call
     `owner_code_check`, `owner_code_is_open`, `owner_code_claim`, `owner_code_finish`, `owner_code_release`.

   Commands:
   - `cd backend && supabase db reset` (fresh)
   - `psql "$DATABASE_URL" … -f backend/supabase/migrations/20261207120000_owner_access_codes.sql` only if
     you need to re-apply by hand; normally `db reset` covers it.
   - Proof by hand: `psql` as postgres → `select * from public.issue_owner_code('signup', 'test')`; then
     `psql` via the service key → `select * from public.owner_access_codes` (should be permission denied).

   This is the gate before any later step in the slice. The table is the part the function and the tests
   depend on.

2. **1.2 Test helper + owner-codes suite.** Create `tests/helpers/owner-code.mjs` (pg-based `issueOwnerCode`
   and `sql`, both connecting as `postgres` via `DATABASE_URL`) and `tests/owner-codes.test.mjs` with
   T-OWN-1 … T-OWN-21. Add `pg` to `backend/package.json` dev dependencies if it is not already there
   (`cd backend && npm i -D pg`).

   Local gates:
   - `cd backend && npm test` runs the owner-codes suite and passes for T-OWN-1 … T-OWN-21.
   - The suite uses `DATABASE_URL` (postgres role), not the service key. The service key is deliberately
     unable to do these things, which is the point of T-OWN-15.
   - T-OWN-1: issued code is formatted `GBX-XXXX-…` (5 groups of 4); the table holds a 64-character hash;
     no column contains the plain code.
   - T-OWN-15: `rpc/issue_owner_code`, `rpc/owner_code_claim`, and `select` on `owner_access_codes` and
     `owner_codes_overview` are denied for the service key, the anon key, and a normal user token; the
     service key may call only `check`, `is_open`, `claim`, `finish`, `release`.

   Commands:
   - `cd backend && npm i -D pg` (only if needed)
   - `cd backend && npm test` (single concurrency — the suites share a local database and the staff tests
     rotate seeded passwords)

   This is the proof the table and functions do what the spec says. Run this after the migration and before
   the function owner branch, because the function branch will want the same `issue_owner_code` path for its
   own end-to-end checks.

3. **1.3 Function owner branch.** Edit `staff-access.ts` per Auth 2.md §4: `legacyMasterEnabled`/`isMasterCode`
   kept but off by default; `ownerCodeCheck` helper; `startChallenge` carries `owner_code_id`; `ClaimedChallenge`
   gains `owner_code_id`; `signupStart` and `recoverStart` owner branches (email/phone binding, surface check);
   `otpVerify` re-checks `owner_code_is_open`; `completeSignup`/`completeRecovery` claim atomically, finish,
   release on failure; recover rollback no longer deletes the owner (G7 fix); `login` legacy path gated to
   local/echo or explicit `STAFF_LEGACY_LOGIN`; dashboard copy deferred to slice 4.

   Local gates:
   - Function serves; the owner branch works end to end in echo mode:
     - issue a signup code via `issue_owner_code` (postgres), register on the dashboard (or via curl),
       complete the OTP → lands as an `admin` with a session.
     - same with a recovery code for a local seeded owner → password reset → sign in with the new password.
   - A used code, an expired code, a revoked code, a wrong-surface code, a wrong-email code, and a
     wrong-phone code are all refused with the appropriate error.
   - A race on one code creates exactly one owner (T-OWN-9's shape, exercised by the suite).
   - Recovery failure after the password write does not delete the owner (G7 fix, exercised by T-OWN-13).
   - Seeded-account legacy login is refused outside local dev/echo (T-OWN-18 shape; full proof is in slice 5
     because it needs a restarted function with a different environment).

   Commands:
   - Serve the function with the local env file: `cd backend && supabase functions serve api --env-file supabase/.env.local`
   - After each edit, restart the served function so the new code is live.
   - End-to-end by hand: `psql` as postgres → `select * from public.issue_owner_code('signup', 'slice1 test')`;
     then `POST /staff/signup/start` with the code, then `POST /staff/otp/verify` with the echo OTP, then check
     the session and the overview (code should be `used`).
   - Run the suites: `cd backend && npm test` (expect 75 + T-OWN count, all pass).

   This is the slice's main integration point. The suite from 1.2 should still pass, and the new function path
   should be usable by hand in echo mode.

4. **1.4 Suite consistency check.** After 1.3, run the owner-codes suite and the existing 75 again. Confirm
   nothing in the existing suite regressed (the owner branch should not touch invite codes, OTP, login throttle,
   or the customer guards). This is the slice's final gate.

   Commands:
   - `cd backend && npm test`

**Done criteria for slice 1**
- [ ] Migration applies from scratch; `issue_owner_code` works for `postgres` and is refused for the service
      key, anon key, and any API caller (T-OWN-15).
- [ ] The table holds only hashes; the plain code appears only in the script output (T-OWN-1).
- [ ] T-OWN-1 … T-OWN-21 pass alongside the existing 75 (T-OWN-3/4/5/6/7/8/9/10/11/12/13/14/16/17/19/20/21;
      T-OWN-17 and T-OWN-18 may be scripted for a differently configured function, like the existing
      T-SEC-1/3/4/11).
- [ ] The owner branch works end to end in echo mode on the local stack (signup + recovery), and the recover
      rollback no longer deletes the owner (T-OWN-11, T-OWN-13).
- [ ] `backend npm test` is 75 + T-OWN count, all pass, on a fresh `db reset` and again without a reset.
- [ ] No plain owner code in any table column; no code/hash/password in any audit row (T-OWN-1, T-OWN-19).

---

### Slice 2 — Seed split + retire script (W2-E, W2-F)

**Goal.** Seeded accounts with a known password exist only on a developer's local database; a script retires
any that already reached a hosted database; the seed is split so the reference data is separable from the dev
accounts.

**Out of this slice.** The owner-code DB/functions (slice 1), the dashboard copy (slice 4), the docs (slice 4),
and any hosted cut-over (slice 5). This slice depends on slice 1 only insofar as slice 1 proved the local stack
still works after the new migration; it does not depend on the function owner branch.

**Prerequisite.** A real owner exists on the local stack (slice 1's end-to-end path, or the seeded
`admin@gabfix.ug` for the guard test). The retire script's guard refuses to run when no real owner exists.

**Files created in this slice**
- `backend/supabase/seed/00_dev_accounts.sql`
- `backend/supabase/seed/10_reference.sql`
- `backend/supabase/seed/20_dev_roster.sql`
- `backend/supabase/seed/90_demo_jobs.sql`
- `backend/scripts/retire-seeded-accounts.sql`

**Files changed in this slice**
- `backend/supabase/config.toml` (`[db.seed]` section)
- `backend/supabase/seed.sql` (deleted/replaced once the split reproduces the same row counts)

**Files read/used, not changed**
- `backend/supabase/seed.sql` (read to split it; deleted only after verification)

**Internal build order inside the slice**

1. **2.1 Split seed.sql.** Split by the section markers Auth 2.md §6.2 describes:
   - `00_dev_accounts.sql` — the first `do $$ … $$` block, the eight `update public.profiles set phone` lines,
     and the "Offline customer" insert.
   - `10_reference.sql` — the `skills` insert and everything from "Catalogue" through the form definitions.
   - `20_dev_roster.sql` — `technician_profiles`, `technician_skills`, `technician_availability`.
   - `90_demo_jobs.sql` — everything from "Demo jobs" to the end.

   Add the guard to the top of `00_dev_accounts.sql` (Auth 2.md §6.3): refuse to create dev accounts on a
   database that already has a real (non-seeded) owner.

   Update `config.toml`:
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

   Local gates:
   - `supabase db reset` from scratch reproduces the same `profiles`/`services`/`bookings` counts as the
     current `seed.sql` run. Count before and after.
   - `00_dev_accounts.sql` refuses to run on a database that already has a real owner (run it after creating a
     real owner via an owner code; it should raise "already has a real owner"). This is T-OWN-21.

   Commands:
   - `cd backend && supabase db reset` (fresh, with the old seed) → record row counts.
   - Replace `seed.sql` with the split seed, update `config.toml`, `supabase db reset` again → compare row counts.
   - Once counts match, delete the old `seed.sql`.
   - T-OWN-21: create a real owner (owner code → register), then run `00_dev_accounts.sql` directly via psql
     → expect the raise.

   This is the gate before deleting the old seed. The split is only safe to apply to a hosted project by hand,
   on purpose, and only `10_reference.sql` is the safe-onto-hosted file (and only if you want the starter
   catalogue there — that choice is explicitly not part of this change, per Auth 2.md §6.2).

2. **2.2 Retire script.** Create `scripts/retire-seeded-accounts.sql` from Auth 2.md §6.5. It:
   - refuses when no real active owner exists (guard);
   - deactivates the seeded profiles and takes seeded technicians off the roster;
   - makes the seeded passwords useless and bans the auth users;
   - kills their sessions, staff credentials, pending challenges, and any codes they created;
   - writes an audit row;
   - reports the retired rows.

   Local gates (run on the local stack **after** a real owner exists):
   - The script runs and each seeded email is refused at sign-in.
   - The real owner still works.
   - No active technician is a seeded one.
   - This is T-OWN-20.

   Commands:
   - Create a real owner first (owner code → register), or use the seeded `admin@gabfix.ug` only for the
     "no real owner" guard test.
   - Run the retire script via psql as postgres.
   - Attempt to sign in as a seeded email → expect refusal.
   - Sign in as the real owner → expect success.
   - Note the demo-data check from Auth 2.md §6.5 (not auth, but the same mistake probably caused both):
     `select count(*) from public.bookings where reference in ('GBX-DONE');` (adjust to the references the seed creates).

   This is the gate before any hosted step. The script deactivates rather than deletes, so it is reversible by
   hand if an account turned out to be real.

**Done criteria for slice 2**
- [ ] `supabase db reset` from scratch reproduces the same row counts as before (slice 2.1).
- [ ] `00_dev_accounts.sql` refuses a database with a real owner (T-OWN-21).
- [ ] Old `seed.sql` deleted only after the counts match.
- [ ] `retire-seeded-accounts.sql` runs on the local stack after a real owner exists and retires the seeded
      emails without touching the real owner (T-OWN-20).
- [ ] No seeded email can sign in after the retire script; the real owner still can.
- [ ] The demo-data check is noted (not auth; same mistake probably caused both).

---

### Slice 3 — Leg-of-the-cut-over cleanup: remove the legacy master from the function and the suite (W1-D, plus the cleanup migration)

**Goal.** Remove `ADMIN_MASTER_CODE` from the function and the suite, finish the dual-run switch by turning it
off for good, and schedule the `staff_challenges.master` column drop for after cut-over.

**Prerequisite.** Slice 1 is done (owner branch works end to end, owner-codes suite passes). This slice does
**not** do the hosted cut-over; it prepares the function and the suite for it, and the actual removal of the
env secret is gated on the cut-over rehearsal in slice 5.

**Files changed in this slice**
- `backend/supabase/functions/api/staff-access.ts` (remove `isMasterCode`, `legacyMasterEnabled`, the legacy
  code paths, the `master` boolean handling; leave the owner branch)
- `backend/tests/staff-access.test.mjs` (remove `ADMIN_MASTER_CODE` dependency; retarget owner cases to
  `issueOwnerCode`; retire/retarget the 8-char master test)
- `backend/supabase/migrations/<later cleanup migration>.sql` (create the migration that drops
  `staff_challenges.master` — but do not apply it until after cut-over step 8)

**Files read/used, not changed**
- `backend/supabase/.env.local` (the env secret is removed here, but only after the cut-over rehearsal; until
  then the file may still contain it but the function must ignore it)

**Internal build order inside the slice**

1. **3.1 Function: remove the legacy master code.** In `staff-access.ts`:
   - delete `isMasterCode` and `legacyMasterEnabled`;
   - delete the legacy master branches in `signupStart` and `recoverStart` (the owner branches stay);
   - delete the `master` boolean handling in `startChallenge`/`ClaimedChallenge`/`otpVerify`/`completeSignup`/`completeRecovery`;
   - keep the `owner_code_id` column usage (slice 1);
   - keep the legacy-login guard in `login` (slice 1) — that is separate from the master secret and stays.

   Local gates:
   - Function serves; the owner branch still works end to end in echo mode.
   - `ADMIN_MASTER_CODE` no longer affects anything in the function.
   - `console.warn('[staff] legacy master code used')` lines are gone (they belonged to the dual-run window).

   Commands:
   - Serve the function with the local env file.
   - End-to-end: issue an owner code, register, OTP → session (same as slice 1).
   - Confirm the legacy master secret, if still present in `.env.local`, is ignored.

2. **3.2 Suite: remove `ADMIN_MASTER_CODE`.** In `staff-access.test.mjs`:
   - delete `adminMasterCode`, `MISSING_MASTER`, and every `if (MISSING_MASTER) throw …`;
   - retarget owner sign-up/recovery cases to `issueOwnerCode` (from slice 1's helper);
   - retire or retarget the 8-char master test (T-SEC-12 partial → the entropy is now fixed by the generator;
     if you keep a test, it should be "a code with a character missing is refused", i.e. T-OWN-8's shape);
   - confirm the suite still covers the cases it covered before (invite codes, OTP, login throttle, customer
     guards, recovery binding, concurrency).

   Local gates:
   - `cd backend && npm test` is still 75 + T-OWN count, all pass.
   - `ADMIN_MASTER_CODE` no longer required to run the suite.

   Commands:
   - `cd backend && npm test`

3. **3.3 Cleanup migration: schedule the `master` column drop.** Create a later migration that drops
   `staff_challenges.master`. Do **not** apply it in this slice; apply it only after cut-over step 8 (slice 5).
   Creating it now keeps it visible and reviewable; applying it later is the cut-over gate.

   Local gates:
   - The migration is created and reviewed; it is not applied yet.
   - The function and suite do not depend on the `master` column any more (slice 3.1/3.2).

**Done criteria for slice 3**
- [ ] `ADMIN_MASTER_CODE` removed from the function and the suite; the function ignores it.
- [ ] The owner branch is the only owner-creation path in the function.
- [ ] `backend npm test` is 75 + T-OWN count, all pass, without `ADMIN_MASTER_CODE`.
- [ ] The cleanup migration (drop `staff_challenges.master`) is created and reviewed; applied only after cut-over.
- [ ] No doc, test, or function code reintroduces the env secret as the owner path (defer full doc check to slice 4).

---

### Slice 4 — Dashboard copy + docs (W3-G, W3-H)

**Goal.** The sign-up/recover headings describe a single code field accurately; the `Auth/` docs and the
progress tracker record the new design; the env secret is removed from the docs and test instructions.

**Out of this slice.** All backend work (slices 1–3), the seed split/retire (slice 2), and any hosted cut-over
(slice 5). This slice is small and can run in parallel with slice 3 once the copy decisions are made.

**Files changed in this slice**
- `admin-web/src/components/Login.tsx` (headings only)
- `Auth/Auth.md`
- `Auth/Auth_Security.md`
- `Auth/Auth_Operations_Runbook.md`
- `Auth/Auth_Implementation_Guide.md`
- `Auth/Auth_API_Reference.md`
- `Auth/Auth_Test_Plan.md`
- `session-2026-12-04-auth-implementation-progress.md` / `Auth/Auth_Implementation_Progress.md`
- `supabase-guidelines.md`
- `README.md`
- `Auth/Auth_Implementation_Plan.md`

**Files read/used, not changed**
- `admin-web/src/components/Login.tsx` (read to find the headings; change only the `copy` text)

**Internal build order inside the slice**

1. **4.1 Dashboard copy.** In `admin-web/src/components/Login.tsx`, update the `headings` / `copy` text so the
   single code field is described accurately (Auth 2.md §4.8):
   - signup view: "Enter the access code you were given (owner codes start with GBX-), then confirm your phone."
   - recover view: "Use the recovery code an owner issued you. Owners use the recovery code their developer provided."

   No new screens. The same sign-up and recovery views accept an owner code; the server decides what it is.

   Local gates:
   - `cd admin-web && npm run typecheck` clean.
   - `cd admin-web && npm run build` clean.
   - The copy reads as if the env secret no longer exists for owner bootstrap.

   Commands:
   - `cd admin-web && npm run typecheck`
   - `cd admin-web && npm run build`

2. **4.2 Docs update.** Update the documents in Auth 2.md §10:
   - `Auth/Auth.md`: R1/R2 → "a code the developer issues from the database"; glossary → replace **Master code**
     with **Owner code** (`signup`/`recovery`, single use, in `owner_access_codes`); D-A1 → D2-1 and D2-2;
     D-A2 stays ("owner codes work only on the admin dashboard"); O2 → closed (no permanent secret); F1/F2 flows
     → add "developer issues the code first".
   - `Auth/Auth_Security.md`: assets → replace "The master code" with "Owner codes and database-owner access";
     rewrite T2 and T12; add T20–T28 from Auth 2.md §11.
   - `Auth/Auth_Operations_Runbook.md`: §1 remove `ADMIN_MASTER_CODE`, add `STAFF_LEGACY_LOGIN` and
     `OWNER_LEGACY_MASTER` (temporary); §3 first deployment → add the code step; §5.1 Create the first owner →
     use `issue-owner-code.sh`; §5.4 owner forgot password → issue a `recovery` code; §5.7 and §5.8 (disable or
     rotate the master code) → replaced by "revoke codes" (§5.5 here); §6 step 8 → §6.5 here; §7 add the overview
     and revoke queries.
   - `Auth/Auth_Implementation_Guide.md`, `Auth/Auth_API_Reference.md`, `Auth/Auth_Test_Plan.md`: mention the new
     RPCs, the `owner_code_id` column, T-OWN-1 … T-OWN-21; remove the master-code env tests.
   - `session-2026-12-04-auth-implementation-progress.md` / `Auth/Auth_Implementation_Progress.md`: add an Auth 2
     section; note adjustment #10 ("retire gabfix2026 accounts in production") is now §9 step 6.
   - `supabase-guidelines.md`: rule 1 → seeds are split; `db push` never seeds; dev accounts are guarded.
   - `README.md`: link this document next to `Auth/Auth.md`.
   - `Auth/Auth_Implementation_Plan.md`: add an Auth 2 section (the guide's instruction).

   Local gates:
   - Each doc reads as if the env secret no longer exists for owner bootstrap.
   - No doc reintroduces `ADMIN_MASTER_CODE` as the owner path.
   - The docs are updated in the same window as the code (slice 3 removed the legacy code; slice 4 must not have
     been delayed so long that a stale doc is the only record of the old secret).

   Commands:
   - Read each doc and edit per the list above; no automated gate beyond "reads correctly".
   - If there is a spellcheck/lint step for docs in the project, run it.

**Done criteria for slice 4**
- [ ] `Login.tsx` headings describe the single code field accurately; typecheck and build clean.
- [ ] `Auth.md` reflects owner codes (not the master secret) for owner bootstrap.
- [ ] `Auth_Security.md` assets and T2/T12 rewritten; T20–T28 added.
- [ ] Runbook §1/§3/§5.1/§5.4/§5.7-5.8/§6/§7 updated to the new owner-code operations.
- [ ] Implementation guide + API reference + test plan mention the new RPCs, `owner_code_id`, T-OWN-1 … T-OWN-21,
      and remove the master-code env tests.
- [ ] Progress docs have an Auth 2 section; adjustment #10 is now §9 step 6.
- [ ] `supabase-guidelines.md` rule 1 reflects the split seed and the no-seed-on-push rule.
- [ ] `README.md` links this document next to `Auth.md`; `Auth_Implementation_Plan.md` has an Auth 2 section.
- [ ] No doc reintroduces `ADMIN_MASTER_CODE` as the owner path.

---

### Slice 5 — Local cut-over rehearsal + hosted cut-over (Auth 2.md §8, §9)

**Goal.** Rehearse the full cut-over end to end on the local stack, then run it on a hosted/staging project
once the local rehearsal is clean and the SMS dependency (§7) is resolved for that project.

**Prerequisite.** Slices 1–4 are done. The function still has the dual-run switch present but off by default
(slice 1/3); `OWNER_LEGACY_MASTER` is the temporary flag that re-enables the old secret during the window
(slice 1); `ADMIN_MASTER_CODE` is removed from the function and the suite (slice 3) but may still exist in
`.env.local` until cut-over step 8.

**Files changed in this slice**
- Possibly `backend/supabase/.env.local` (remove `ADMIN_MASTER_CODE` at step 8, only after the rehearsal)
- Possibly `backend/supabase/functions/api/staff-access.ts` (unset `OWNER_LEGACY_MASTER` at step 7; final cleanup
  only after the rehearsal)
- Possibly the cleanup migration from slice 3 (apply at step 8, only after the rehearsal)

**Files read/used, not changed**
- `Auth/2.md` §8/§9 (the cut-over steps)
- `Auth/Auth_Operations_Runbook.md` §3/§6 (the rollout steps)
- `backend/scripts/issue-owner-code.sh` + `.sql` (issue the first real owner code)
- `backend/scripts/retire-seeded-accounts.sql` (slice 2)

**Internal build order inside the slice**

This slice is the cut-over itself, expressed as the §9 steps with the gates from the earlier slices. Each step
has a check and a way back. Do **not** run the hosted steps until the local rehearsal (steps 0–5) is clean and
the SMS dependency (§7) is resolved for the target project.

0. **Rehearse on staging with a copy of production data.** Back up the database. Decide the SMS path for the first
   owner (§7). Run the whole cut-over below on a staging copy first. This step is the gate for any hosted project.

   Local gates:
   - Staging run is clean.
   - The SMS path for the first owner is decided and works on the target project (option A: real SMS; option B:
     supervised echo window for minutes only).

1. **Apply the migration.** `supabase db push` the `20261207120000_owner_access_codes.sql` migration.

   Check: `select * from public.owner_codes_overview` returns zero rows; service key cannot call `issue_owner_code`
   (T-OWN-15). Way back: additive; nothing depends on it yet.

2. **Deploy the function with both mechanisms.** Set `OWNER_LEGACY_MASTER=on` only if you still rely on the old
   secret for recovery during the window. Leave `STAFF_LEGACY_LOGIN` unset on hosted.

   Check: existing staff sign-in still works; invite codes still work. Way back: redeploy the previous function version.

3. **Issue the first real owner code.** Developer runs `issue-owner-code.sh --label … --email … --phone …` and
   hands the code over out of band.

   Check: `owner_codes_overview` shows it `open`. Way back: `revoke_owner_code`.

4. **The owner registers.** The owner uses the code on the dashboard and completes the OTP.

   Check: overview shows `used`; audit log has `owner_code_issued`, `owner_code_redeemed`, `staff_signup`. Way back:
   revoke and reissue.

5. **Rehearse recovery.** Issue a `recovery` code for that new owner, reset their password, sign in again.

   Check: role `admin`, status `active`. Way back: n/a.

6. **Retire the seeded accounts.** Run `retire-seeded-accounts.sql` (slice 2).

   Check: each seeded email is refused at sign-in; the real owner works; no active technician is a seeded one.
   Way back: the script deactivates rather than deletes; reactivate by hand if an account was real.

7. **Unset `OWNER_LEGACY_MASTER`.** Watch the logs for `legacy master code used` over one release.

   Check: no such log lines. Way back: set the flag back on temporarily.

8. **Remove the env secret and the legacy code.** Delete the `ADMIN_MASTER_CODE` secret and the legacy code
   (`isMasterCode`, `legacyMasterEnabled`), then apply the cleanup migration dropping `staff_challenges.master`.

   Check: tests pass; function starts. Way back: restore from the previous commit.

9. **Update the documents and tell the team.** (Slice 4 should already be done; this step is the "tell the team"
   part: owner creation needs a developer and the database.)

   Check: docs merged. Way back: n/a.

**Rollback of the whole change.** Steps 1–5 are additive. Until step 7 the old path still works if enabled, so a
failure in steps 3–5 does not lock anyone out. After step 8 the way back is a redeploy of the previous function
and, if needed, issuing an owner recovery code from the database, which never depended on the old secret.

**Local cut-over rehearsal.** Steps 1–6 can be rehearsed on the local stack end to end, because echo mode is on and
the local stack already has the seeded accounts and a postgres connection. That rehearsal is the gate for any hosted
project. The hosted steps add the SMS dependency (§7) and the "no real owner yet" guard on the retire script.

**Done criteria for slice 5**
- [ ] Local cut-over rehearsal (steps 1–6) is clean end to end on the local stack.
- [ ] The SMS path for the first owner is resolved for the target project (§7).
- [ ] On a hosted/staging project: migration applied, function deployed with both mechanisms, first owner code
      issued and registered, recovery rehearsed, seeded accounts retired, `OWNER_LEGACY_MASTER` unset, env secret
      and legacy code removed, cleanup migration applied.
- [ ] Each step has a passing check and a usable way back.
- [ ] The team is told the new rule: owner creation needs a developer and the database.

---

## 4. Order of the slices

The slices are built in this order:

1. **Slice 1** — owner-code DB + functions + tests. This is the only slice that must exist before any other slice
   can be verified against a real stack. The new table and functions are proven before any code path depends on
   them; the suite gets a DB-issued code path for the later function work.
2. **Slice 2** — seed split + retire script. Proven on the local stack before any hosted step. Depends on slice 1
   only insofar as slice 1 proved the local stack still works after the new migration; does not depend on the
   function owner branch.
3. **Slice 3** — remove the legacy master from the function and the suite. Prepares the function and the suite for
   cut-over; the actual removal of the env secret is gated on slice 5. Can run in parallel with slice 4 once the
   copy decisions are made.
4. **Slice 4** — dashboard copy + docs. Small; can run in parallel with slice 3. Must not be delayed so long that a
   stale doc is the only record of the old secret.
5. **Slice 5** — local cut-over rehearsal + hosted cut-over. Only after slices 1–4 are done and the SMS dependency
   (§7) is resolved for the target project.

This order means: the new table/functions are proven before any code path depends on them; the suite stops needing
`ADMIN_MASTER_CODE` before the secret is removed; the seed/retire work is proven on the local stack before any hosted
step; and the docs are updated in the same window as the code.

---

## 5. Acceptance criteria, mapped to Auth 2.md §12 + §11

Each line is a non-negotiable acceptance gate, restated by slice. The trace column points to where it is proven.

| # | What "done" looks like | Slice | Where it is proven | Spec ref |
|---|---|---|---|---|
| 1 | `issue_owner_code` works for the database owner and is refused for the service key, the anon key, and any API caller | 1 | T-OWN-15; local check: `select * from owner_codes_overview` via service key = denied; `issue_owner_code` via PostgREST with service key = refused | D2-1, T20, T21 |
| 2 | The plain code appears only in the script output; the table holds only hashes | 1 | T-OWN-1 (format + hash column, no plain code column); local check: no column in `owner_access_codes` contains the plain code | D2-2 |
| 3 | A new owner can register with a code, name, email, phone, password, then the OTP, and lands with full admin rights | 1, 5 | T-OWN-2; local manual T-MAN-OWN-1; §5 step 4 | §2.3 |
| 4 | The same code cannot be used twice, after expiry, or after revocation | 1 | T-OWN-3, T-OWN-4, T-OWN-5 | D2-3, T26 |
| 5 | A code bound to an email and phone refuses others | 1 | T-OWN-6 | D2-3 |
| 6 | Owner can be recovered with a fresh recovery code, including a deactivated owner; recovery never deletes the account | 1, 5 | T-OWN-11, T-OWN-13; §5 step 5 | G7 fix, T28 |
| 7 | `ADMIN_MASTER_CODE` removed everywhere the owner path cared about it, and the tests no longer need it | 3, 5 | Slice 3 (function + suite); §5 step 8 (env secret removed) | D2-5, D2-9 |
| 8 | Seed split works; local dev still has its eight accounts; the guard refuses a DB with a real owner | 2 | Slice 2.1; T-OWN-21 | D2-8 |
| 9 | `retire-seeded-accounts.sql` run on every hosted project and none of the seeded emails can sign in | 2, 5 | T-OWN-20; §5 step 6 | D2-8, T27 |
| 10 | A hosted project (echo off, legacy login off) rejects an account that never went through the staff flow | 5 | T-OWN-18; §5 way back | D2-10 |
| 11 | All T-OWN tests pass alongside the existing 75; `tsc` and the admin and ERP builds still pass | 1 | Slice 1 final gate; local gates: `backend npm test` 75 + T-OWN; `admin-web typecheck/build`; `erp-app tsc --noEmit` | §12 |
| 12 | The documents in slice 4 are updated and no doc reintroduces the env secret as the owner path | 4 | Slice 4 final gate | §10 |
| 13 | Audit rows for issue, redeem, release, revoke are present and contain no code, hash, or password | 1 | T-OWN-19 | D2-7 |
| 14 | Owner code cannot create a non-admin role; staff invite code cannot be for `admin` | 1 | T-OWN-14 | D2-3, constraint |
| 15 | Race on one code creates exactly one owner | 1 | T-OWN-9 | D2-6 |
| 16 | Failure after the claim releases the code and leaves no owner created | 1 | T-OWN-10 | D2-6 |

Security review gates (Auth 2.md §11): T20–T28 each have a control and, where applicable, a test above.
Residual risks to state plainly at done: anyone with `postgres` access can mint an owner (intended trust
boundary); the first-owner window on a project with no SMS is the weakest moment (§7); a wrong phone on the
profile can lock an owner out of recovery (developer SQL fix, §7).

---

## 6. Test coverage plan

### 6.1 Automated (by slice)

- **Slice 1.** `backend/tests/helpers/owner-code.mjs` (`issueOwnerCode`, `sql` — both connecting as `postgres`
  via `DATABASE_URL`, default `postgresql://postgres:postgres@127.0.0.1:54322/postgres` per the local
  `config.toml` port). Add `pg` to `backend/package.json` dev dependencies if it is not already there
  (`cd backend && npm i -D pg`). `backend/tests/owner-codes.test.mjs` with T-OWN-1 … T-OWN-21.

  Run `cd backend && npm test` (single concurrency — the suites share a local database and the staff tests rotate
  seeded passwords) after slice 1.1, slice 1.2, slice 1.3, and slice 1.4. Expect 75 + T-OWN count, all pass.

- **Slice 3.** Edit `backend/tests/staff-access.test.mjs`: remove `ADMIN_MASTER_CODE` dependency; retarget owner
  sign-up/recovery cases to `issueOwnerCode`; retire/retarget the 8-char master test. Run `cd backend && npm test`
  again; expect 75 + T-OWN count, all pass, without `ADMIN_MASTER_CODE`.

- **Slice 2.** T-OWN-20 (retire) and T-OWN-21 (dev-seed guard) are run against the local stack by hand or scripted
  via psql; they are not part of the `npm test` concurrency model because they operate on the whole database state.

### 6.2 Security cases (by slice)

- **Slice 1.** T-OWN-15 (service-key/anon/user denials), T-OWN-16 (throttle still in front: 31 wrong codes from
  one IP in 15 min → `too_many_attempts`), T-OWN-19 (audit), T-OWN-20 is slice 2, T-OWN-21 is slice 2.
- **Slice 3 / 5.** T-OWN-17 (legacy `ADMIN_MASTER_CODE` set with `OWNER_LEGACY_MASTER` unset → refused; needs a
  function restart, like T-SEC-1) and T-OWN-18 (hosted-style: echo off, `STAFF_LEGACY_LOGIN` unset → seeded account
  refused). These are restart/env-dependent and cannot be driven from one running echo-mode stack. Script them or run
  them by hand against a differently configured function; full proof is in slice 5.

### 6.3 Manual and browser checks (by slice)

- **Slice 1 / 5.** T-MAN-OWN-1 (dashboard Create account with an owner code → lands as owner with Team visible),
  T-MAN-OWN-2 (reset password with a recovery code; sign in with the new password),
  T-MAN-OWN-3 (expired/used/wrong codes each show the same calm message and never reveal which).
- **Slice 5.** T-MAN-OWN-4 (rehearse the whole §9 on staging with a copy of production data, after SMS decided).

These are the first place Auth 2's copy and flow are proven on a real dashboard; they also double as the cut-over
rehearsal for the first owner.

---

## 7. The first-owner SMS dependency (shapes slice 5)

Registration is two-step (start → OTP). After the code is accepted, the server texts a 6-digit OTP to the phone the
owner typed. On a hosted project with no SMS channel the server refuses (`sms_not_configured`) unless echo is on.
That means the first owner cannot register until one of these is true:

| Option | What it takes | When it is acceptable |
|---|---|---|
| A. Configure SMS first (recommended) | Pick the provider (decision O1), set `STAFF_SMS_WEBHOOK_URL` and `STAFF_SMS_WEBHOOK_TOKEN` on the function | Always the intended path |
| B. A supervised echo window | Set `STAFF_OTP_ECHO=true`, the developer sits with the new owner, the owner registers, then unset it and redeploy at once | Only on a project with no other staff and no public launch, for minutes, with the unset step verified |
| C. A bypass for owner sign-up only | Not offered | Breaks `Auth_Security` rule 1 and creates a permanent hole |

The plan does not resolve O1. It does require that, before slice 5 step 3 (first real owner code → register), the
target project has one of A or B in place. For the local stack, echo mode is already on, so the rehearsal in slice 5
step 0 works without SMS. For hosted/staging, this is the gate.

If the phone is wrong on the profile, recovery sends its OTP to the phone on file, so a typo at registration can lock
the owner out of recovery too. Binding the code to the owner's phone when issued (`--phone`) reduces that chance. The
documented break-glass is a developer SQL statement (Auth 2.md §7).

---

## 8. Cut-over plan for a live system (the real risk surface)

Do it in this order. Each step has a check and a way back. This is Auth 2.md §9, restated as slice 5 with the gates
the rest of this document already established.

| # | Step | Prerequisite from this plan | Check | Way back |
|---|---|---|---|---|
| 0 | Back up the database. Rehearse everything below on staging with a copy of production. Decide the SMS path for the first owner (§7). | Slices 1–4 done and verified locally. | Staging run is clean. | n/a |
| 1 | Apply `20261207120000_owner_access_codes.sql` (`supabase db push`). | Slice 1 passed locally; the migration is additive and safe to apply before any code changes. | `select * from public.owner_codes_overview` returns zero rows; service key cannot call `issue_owner_code` (T-OWN-15). | Additive; nothing depends on it yet |
| 2 | Deploy the edge function with **both** mechanisms. Set `OWNER_LEGACY_MASTER=on` only if you still rely on the old secret for recovery during the window. Leave `STAFF_LEGACY_LOGIN` unset on hosted. | Slice 1/3 done; the dual-run switch is off by default; the legacy path is still present. | Existing staff sign-in still works; invite codes still work. | Redeploy the previous function version |
| 3 | Developer issues the first real owner code (`issue-owner-code.sh --label … --email … --phone …`) and hands it over out of band. | SMS path (§7) resolved for this project. | `owner_codes_overview` shows it `open`. | `revoke_owner_code` |
| 4 | The owner registers on the dashboard and completes the OTP. | Slice 4 copy in place; dashboard copy describes the single code field. | Overview shows `used`; audit log has `owner_code_issued`, `owner_code_redeemed`, `staff_signup`. | Revoke and reissue |
| 5 | Rehearse recovery: issue a `recovery` code for that new owner, reset their password, sign in again. | Slice 1 recover branch + rollback fix in place. | Role `admin`, status `active`. | n/a |
| 6 | Run `retire-seeded-accounts.sql` (slice 2). | A real active owner exists; the script refuses otherwise. | Each seeded email is refused at sign-in; the real owner works; no active technician is a seeded one. | The script deactivates rather than deletes; reactivate by hand if an account was real |
| 7 | Unset `OWNER_LEGACY_MASTER`. Watch logs for `legacy master code used` over one release. | Step 4 and 5 clean. | No such log lines. | Set the flag back on temporarily |
| 8 | Delete the `ADMIN_MASTER_CODE` secret and the legacy code (`isMasterCode`, `legacyMasterEnabled`), then apply the cleanup migration dropping `staff_challenges.master`. | Step 7 clean; slice 3 already removed the suite's dependency. | Tests pass; function starts. | Restore from the previous commit |
| 9 | Update the documents (slice 4) and tell the team the new rule: owner creation needs a developer and the database. | Slice 4 done. | Docs merged. | n/a |

**Rollback of the whole change.** Steps 1–5 are additive. Until step 7 the old path still works if enabled, so a
failure in steps 3–5 does not lock anyone out. After step 8 the way back is a redeploy of the previous function and,
if needed, issuing an owner recovery code from the database, which never depended on the old secret.

---

## 9. Definition of done (integrated with the base auth done)

This restates Auth 2.md §12 with the traceability above and the base-auth done from
`Auth_Implementation_Progress.md`.

- [ ] Migration applies from scratch; `issue_owner_code` works for `postgres` and is refused for the service
      key, anon key, and any API caller (T-OWN-15) — slice 1.
- [ ] The table holds only hashes; the plain code appears only in the script output (T-OWN-1) — slice 1.
- [ ] A new owner can register with a code and OTP and lands with full admin rights (T-OWN-2; T-MAN-OWN-1) — slice 1/5.
- [ ] A code cannot be reused, used after expiry, or used after revocation (T-OWN-3/4/5) — slice 1.
- [ ] A code bound to email/phone refuses others; code stays open on mismatch (T-OWN-6) — slice 1.
- [ ] Recovery with a fresh recovery code works, including for a deactivated owner, and recovery never deletes
      the account (T-OWN-11, T-OWN-13; G7 fix) — slice 1/5.
- [ ] `ADMIN_MASTER_CODE` is removed everywhere the owner path cared about it, and the tests no longer need it
      (slice 3; function dual-run off; legacy code removed after cut-over) — slice 3/5.
- [ ] Seed is split; local dev still has its eight accounts; the guard refuses a DB with a real owner
      (slice 2; T-OWN-21) — slice 2.
- [ ] `retire-seeded-accounts.sql` run on every hosted project; none of the seeded emails can sign in
      (T-OWN-20; §5 step 6) — slice 2/5.
- [ ] A hosted project (echo off, legacy login off) rejects an account that never went through the staff flow
      (T-OWN-18) — slice 5.
- [ ] All T-OWN tests pass alongside the existing 75; `tsc` and the admin and ERP builds still pass — slice 1.
- [ ] Audit rows for issue/redeem/release/revoke are present and contain no code, hash, or password (T-OWN-19) — slice 1.
- [ ] Race on one code creates exactly one owner (T-OWN-9); failure after claim releases the code and creates
      no owner (T-OWN-10) — slice 1.
- [ ] Owner code cannot create a non-admin role; staff invite code cannot be for `admin` (T-OWN-14) — slice 1.
- [ ] The documents in slice 4 are updated and no doc reintroduces the env secret as the owner path — slice 4.
- [ ] Cut-over rehearsal on staging with a copy of production data is clean (T-MAN-OWN-4) — slice 5.
- [ ] Each T20–T28 control has a passing trace where applicable — slices 1/5.
- [ ] README links this doc next to `Auth.md`; `Auth_Implementation_Plan.md` has an Auth 2 section — slice 4.
- [ ] Base auth done still holds: 75/75, typecheck/build clean, admin and Team manual cases verified, echo-off
      cases recorded as open by design.

---

## 10. What we are not doing in this plan

- Resolving O1 (SMS provider). The plan records the dependency and the two ways past it; it does not pick the provider.
- Any edit to an already-applied migration.
- Any RLS policy on `owner_access_codes` (the spec leaves it RLS-on, no policies, all grants revoked).
- Anything that stores the plain owner code in the database (unless D-A2-1 is changed and Appendix B is adopted).
- Anything in `erp-app` or `client-app` beyond the dashboard copy in `Login.tsx` (Auth 2.md §12: erp-app,
  client-app unchanged).
- Anything that changes the existing staff invite/recovery code flows for other roles.
- The encrypted-retrievable option (Appendix B) unless D-A2-1 is changed.
- Rolling out to a hosted project before the local rehearsal in slice 5 step 0 and the SMS dependency in §7 are resolved.

---

## 11. Risks and residual risks we are carrying

- **Anyone with `postgres` access can mint an owner.** That is the intended trust boundary, so protect that
  credential like the root key it is and keep the number of people who hold it small (T20/T21 are about the
  service key specifically; this is about the DB owner itself).
- **The first-owner window on a project with no SMS is the weakest moment.** (§7.)
- **A wrong phone on the profile can lock an owner out of recovery.** Fix is a developer SQL statement (§7).
- **Terminal/shell history or captured output can record the plain code.** The code is in the output, never in
  an argument or env var; do not run the script where output is captured (T25).
- **Seeded-account mistake probably caused both auth and demo-data to reach a hosted project.** Check demo rows
  too when you run the retire checks (slice 2.2).
- **Cut-over step 8 is irreversible-ish.** Once `ADMIN_MASTER_CODE` is deleted and the legacy code removed, the
  way back is a redeploy of the previous function plus, if needed, an owner recovery code from the database.

---

## 12. First concrete actions (by slice)

**Slice 1**
1. Decide D-A2-1 through D-A2-5 and §7's SMS path, and record them in §0.
2. Create `backend/supabase/migrations/20261207120000_owner_access_codes.sql` from Auth 2.md §3; apply locally;
   `supabase db reset` from scratch; verify the postgres-only issue and the service-key/anon/user denials by hand.
3. Create `backend/tests/helpers/owner-code.mjs` and `backend/tests/owner-codes.test.mjs`; get T-OWN-1 … T-OWN-21
   passing locally.
4. Edit `staff-access.ts` per Auth 2.md §4; serve the function; verify the owner branch end to end in echo mode,
   then run the owner-codes suite and the existing 75 again.
5. Final gate: `cd backend && npm test` (75 + T-OWN, all pass, on a fresh reset and again without).

**Slice 2**
1. Split `seed.sql` into the four files; update `config.toml`; reset from scratch and compare row counts; prove the
   guard (refuse a DB with a real owner).
2. On the local stack, create a real owner, then run `retire-seeded-accounts.sql` and confirm seeded emails are refused
   and the real owner still works; note the demo-data check.

**Slice 3**
1. Remove `isMasterCode`/`legacyMasterEnabled` and the legacy master branches from `staff-access.ts`; keep the owner
   branch and the legacy-login guard.
2. Remove `ADMIN_MASTER_CODE` from `staff-access.test.mjs`; retarget owner cases to `issueOwnerCode`; retire/retarget
   the 8-char master test.
3. Create the cleanup migration that drops `staff_challenges.master`; do not apply it yet.
4. Final gate: `cd backend && npm test` (75 + T-OWN, all pass, without `ADMIN_MASTER_CODE`).

**Slice 4**
1. Update `Login.tsx` headings; `admin-web npm run typecheck && npm run build`.
2. Update the docs per Auth 2.md §10; confirm no doc reintroduces the env secret as the owner path.

**Slice 5**
1. Rehearse steps 1–6 on the local stack end to end.
2. Decide and resolve the SMS path for the target project (§7).
3. Run the full cut-over on a hosted/staging project only after the local rehearsal is clean.

Gates after each backend change: `cd backend && npm test` (single concurrency). Gates after any admin-web change:
`cd admin-web && npm run typecheck && npm run build`. The base auth gates (75/75, typecheck/build, admin and Team
manual cases) remain in force throughout.

---

## 13. Reading order for the team

1. **`Auth 2.md`** — the spec for this change, especially §0, §2.2 (decisions), §3 (DB), §4 (function), §6 (seed),
   §7 (SMS), §9 (cut-over), §11 (security review), §12 (acceptance).
2. **`Auth/Auth_Implementation_Progress.md`** — where the base auth work stands, including the open echo-off/restart
   cases and the adjustment checklist.
3. **`Auth/Auth_Implementation_Plan.md`** — the original auth plan, for context on the base phases and the three
   workstreams; this plan adds Auth 2 on top.
4. **This document** — the implementable slices for Auth 2, in build order.
5. **`Auth/Auth_Operations_Runbook.md`** — for the hosted cut-over steps and the SQL helpers (overview, revoke).
6. **`Auth/Auth_Security.md`** — before touching `staff-access.ts` or the migration, for the rules you must not break;
   Auth 2 adds T20–T28.
7. **`Auth/Auth_Test_Plan.md`** — when running or writing the proof; Auth 2 adds T-OWN-1 … T-OWN-21.

The "guide to them all" for the base auth system is `Auth/Auth.md`. For Auth 2 specifically, the guide is `Auth 2.md`.
This plan is the build and test map for Auth 2 layered on top of the existing auth implementation, expressed as slices.
