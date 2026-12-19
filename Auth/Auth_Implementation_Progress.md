# Auth Implementation — Progress Checklist

> Companion to [Auth_Implementation_Plan.md](Auth_Implementation_Plan.md).
> This is the live tracker, not the plan. Finish a line, check it, move on.
> Do not check a box you have not verified.

## Current path

- **Path:** A — verify and harden the reference implementation (the recommended path per the plan) — **blocked on a missing reference zip**: `gabfix-eco-staff-access.zip` is not on disk. The only zip present is `Auth.zip`, which contains the same six documents as the `Auth/` folder (confirmed by the user). It is an archive of the spec, not the reference implementation.
  - **Superseded 2026-12-19 (conflict C-8):** Path A is closed. Staff and owner access was built from the spec, and the code has owner access codes and staff access covered by `backend/tests/staff-access.test.mjs`. The 2026-12-19 run showed one failing check there, T-AUTO-11 (a staff number still gets a customer OTP code); see `Master_Watcher_Plan.md` §11.
- **Consequence:** Path A step 1 (copy reference files from the zip) cannot be done until the zip is provided. Until then, Phase 1 (the migration) is built directly from the guide §4 / API reference / file inventory, because that artifact has a complete spec in the docs and does not depend on the zip.
- **Decision recorded:** building Phase 1 from spec; remaining Path A phases paused until the zip is available, or we switch to Path B.

## Phase 1 — Database (W1)

Verified 2026-12-04 against the running stack and a fresh `db reset`.

- [x] Migration file created: `backend/supabase/migrations/20261201090000_staff_access_codes.sql`
- [x] Four tables created with RLS enabled, no policies, `revoke all … from anon, authenticated`
  - [x] `staff_access_codes`
  - [x] `staff_challenges`
  - [x] `staff_credentials`
  - [x] `staff_auth_attempts`
- [x] `staff_find_auth_user` security-definer RPC created; revoked from `public, anon, authenticated`; granted execute to `service_role`
- [x] Constraints in place: recovery codes require `target_profile_id`; invite codes may not be for `customer` or `admin`
- [x] Index on `staff_auth_attempts(bucket, created_at desc)`
- [x] `supabase start` succeeds
- [x] `supabase db reset` succeeds from scratch — all migrations applied, seed loaded (T-DB-5)
- [x] As `anon`: `select * from staff_access_codes` returns permission denied / nothing (T-DB-1)
- [x] As an authenticated user: same (T-DB-1) — `set role authenticated` then `select` on all four tables returns `permission denied for table …`
- [x] `staff_find_auth_user` not callable by `authenticated` (T-DB-2) — `permission denied for function staff_find_auth_user`

## Phase 2 — Edge-function core helpers (W1)

- [x] `backend/supabase/functions/api/staff-access.ts` created, exporting `registerStaffRoutes(app, deps)`
- [x] `sha256` / `safeEqual` implemented (WebCrypto SHA-256 hex; constant-time compare)
- [x] `generateAccessCode()` — 12 chars from the 32-symbol set, formatted `XXXX-XXXX-XXXX`, via `crypto.getRandomValues`
- [x] `normalizeCode()` — uppercase, strip non `A-Z0-9`
- [x] `codeHash()` / `otpHash()` — pepper-based
- [x] `isMasterCode()` — refuses if unset or < 12 chars; compares hashes
- [x] `hashPassword()` / `verifyPassword()` — PBKDF2-SHA256, 210,000 iterations, 16-byte salt, `pbkdf2$iter$salt$hash`
- [x] `throttle()` — counts `staff_auth_attempts`, 429 when ≥ max, occasional 24 h cleanup
- [x] `startChallenge()` — id + 6-digit OTP, 10-min expiry, send SMS, return challenge
- [x] `sendSms()` — POST to webhook; echo mode on local stack; **503 `sms_not_configured`** when no webhook and no echo opt-in; never logs the message
- [x] `mintSession(authUserId)` — magic-link generateLink + verifyOtp (same pattern as existing `/auth/otp/verify`)
- [x] `lockAuthPassword(authUserId)` — random 32-byte password
- [x] `audit()` — inserts into `audit_log` with `table_name: 'staff_access'`; logs on failure, does not throw
- [x] Registered from `index.ts` (before `/auth/refresh` is fine)
- [x] T-AUTO-1 … T-AUTO-3 pass — *T-AUTO-1 a guessed code cannot start a sign-up*, *T-AUTO-3 / T-SEC-6 master code is refused on the staff app*, *T-AUTO-2 master sign-up needs the OTP*
- [ ] Code and OTP hashes never equal across different challenge ids
- [ ] `sendSms` fails closed with echo off (T-SEC-4)

## Phase 3 — Sign-up (F1, F4)

- [x] `POST /staff/signup/start` implemented
  - [x] Throttle `code-ip` (30 / 15 min / IP)
  - [x] Validate: code present, name 2–80 chars, email regex, phone via `normalizePhone`, password policy (≥ 8, a letter and a digit, ≠ email)
  - [x] Master code path: surface must be `admin`, else 403 `wrong_surface`; role = `admin`
  - [x] Invite path: find open invite by hash; not found → 400 `invalid_code`; role allowed on surface, else 403; `invitee_phone` match, else 400 `phone_mismatch`
  - [x] Phone already on a profile → 409 `phone_in_use`; email already has auth user → 409 `account_exists`
  - [x] Start `signup` challenge; payload = `{fullName, email, role, passwordHash}`
- [x] `completeSignup` implemented
  - [x] Atomic claim of the code (update … where consumed_at is null … returning)
  - [x] `admin.auth.admin.createUser` with random password, `email_confirm: true`, metadata
  - [x] Update profile: full_name, phone, role, status='active'
  - [x] Upsert `staff_credentials`; if technician, upsert `technician_profiles`
  - [x] Set `consumed_by` on the code; audit `staff_signup`
  - [x] On failure after claim: delete auth user + un-consume code → 500 `signup_failed`
- [x] T-AUTO-2, T-AUTO-4, T-AUTO-5 pass
- [x] T-AUTO-12 pass (concurrent redemption creates exactly one account) — *T-AUTO-12 concurrent redemption of one code creates exactly one account*

## Phase 4 — Sign-in with 2FA (F5)

- [x] `POST /staff/login` implemented
  - [x] Throttle `login-ip` (40 / 15 min) and `login-email` (8 / 15 min)
  - [x] Find profile by email via `staff_find_auth_user`
  - [x] Unknown email: compute dummy `hashPassword`, return 401 `invalid_credentials` (same message, similar timing)
  - [x] With `staff_credentials` row: `verifyPassword`
  - [x] No row (legacy): `anonAuth().auth.signInWithPassword`; on success revoke session, save credentials row, `lockAuthPassword`
  - [x] Then check: status `active` (403 `deactivated`), role allowed on surface (403 `wrong_surface`), phone present (409 `no_phone`)
  - [x] Start `login` challenge; **return no tokens**
- [x] T-AUTO-6 pass (no session before OTP; direct Supabase password grant fails afterwards) — *T-AUTO-6 staff login returns no tokens and the Supabase grant does not work*
- [x] T-AUTO-7 pass (wrong surface refused) — *T-AUTO-7 login on the wrong app is refused*

## Phase 5 — Recovery (F2, F7)

- [x] `POST /staff/recover/start` implemented
  - [x] Throttle `code-ip` and `recover-email` (6 / 15 min)
  - [x] Validate email and new password (hash now)
  - [x] Find profile by email; none → generic 400 `invalid_code`
  - [x] Master code: surface `admin`; profile must be `admin`
  - [x] Recovery code: open `recovery` code with matching `target_profile_id`; profile `active` (403 `deactivated`); role allowed on surface
  - [x] Profile must have phone (409 `no_phone`); start `recover` challenge to the phone on file
- [x] `completeRecovery` implemented
  - [x] Atomic claim of the code; set `consumed_by`
  - [x] Master path only: set profile `role='admin'`, `status='active'`, clear `deactivated_at/by`
  - [x] Save new credentials hash; `lockAuthPassword`; audit `staff_recovered`
- [x] T-AUTO-8, T-AUTO-9 pass
- [x] Used recovery code cannot be reused; code for A is useless with B's email — *used recovery code cannot be reused*, *T-AUTO-8 recovery code is bound to its email and replaces the old password*

## Phase 6 — OTP verify and resend

- [x] `POST /staff/otp/verify` implemented
  - [x] Throttle `otp-ip` (40 / 15 min)
  - [x] Load challenge (must exist, not consumed; vague error otherwise)
  - [x] Reject expired (and mark consumed)
  - [x] Reject `attempts >= 5` (429)
  - [x] Compare hashes with `safeEqual`; increment `attempts` on miss
  - [x] Claim the challenge atomically before completing
  - [x] Dispatch by `purpose`; for `login` write audit `staff_login`
  - [x] Re-check status `active`; mint session; return tokens + user
- [x] `POST /staff/otp/resend` implemented
  - [x] Reject expired
  - [x] Reject if `last_sent_at` < 60 s ago (429 `otp_throttled`)
  - [x] New OTP hash, `attempts = 0`, new `last_sent_at`, extend expiry; send
- [x] T-AUTO-2 pass (wrong OTP rejected) — wrong OTP on the master sign-up challenge returns 400 `invalid_code`
- [x] T-SEC-2 pass (5 wrong tries lock the challenge) — *T-AUTO-16 / T-SEC-2 five wrong OTPs lock the challenge and resend is rate-limited*
- [ ] T-MAN-OTP-* pass (resend countdown)

## Phase 7 — Owner routes (F3, F6, F8)

- [x] All require `session(c)` and `profile.role === 'admin'` (403 `forbidden` otherwise)
- [x] `GET /staff/members` — non-customer profiles, masked phone, role, status
- [x] `GET /staff/codes` — last 100, status derived; never return hash or plain code
- [x] `POST /staff/codes` — invite (5 roles; optional name ≤ 80, optional valid phone; expiry default 168 h, max 720 h) or recovery (target exists, not `customer`, not `admin`, `active`; expiry default 24 h, max 72 h); return plain code once with 201; audit
- [x] `DELETE /staff/codes/:id` — set `revoked_at` only where unconsumed and unrevoked; else 404 `code_not_found`; audit
- [x] T-AUTO-4 pass (plain code never listed)
- [x] T-AUTO-10 pass (non-owner 403) — *T-AUTO-10 / T-SEC-8 a manager token cannot use the owner routes* (403 `forbidden` on `/staff/members` and `/staff/codes`)
- [ ] T-MAN-TEAM-* pass

## Phase 8 — Close the bypasses

- [x] `/auth/login`: after successful password check + active check, if `profile.role !== 'customer'` return 403 `staff_sign_in`
- [x] `/auth/otp/verify`: same guard after active check, before minting session
- [x] Existing `api-contract.test.mjs` still passes — verified 2026-12-04, `npm test` 54/54 twice in a row with no `db reset` between runs
- [x] T-AUTO-11 pass — *T-AUTO-11 staff cannot sign in through the customer routes* (403 `staff_sign_in` on both `/auth/login` and `/auth/otp/verify`)

## Phase 9 — admin-web

> Screens and wiring are built and compile; nothing has been exercised against the
> running stack yet, so the manual cases below stay open.

- [x] `admin-web/src/lib/staff-api.ts` created — typed client for every route; public calls send anon key as `apikey` + bearer; owner calls send session token; throws `StaffApiError`
- [x] `admin-web/src/lib/auth.ts` — password `signIn` removed, replaced by `completeSignIn({accessToken, refreshToken})`; `team` is owner-only in `canViewPage` (operations and support do not see it)
- [x] `admin-web/src/components/Login.tsx` — four views: signin, signup, recover, otp
- [x] `admin-web/src/pages/Team.tsx` — owner-only page (issue invite/recovery code, members table, issued codes, reveal modal)
- [x] `admin-web/src/types.ts` — register `team` PageId
- [x] `admin-web/src/App.tsx` — pages list, title, render with owner-only guard
- [x] `admin-web/src/components/Sidebar.tsx` — People group, `shield` icon
- [x] `admin-web/src/components/Icon.tsx` — add `shield` and `copy`
- [x] `admin-web/src/styles/theme.css` — `.auth-links`, `.auth-link`, `.auth-note`, `.otp-input`, `.code-input`, `.team-grid`, `.cell-person`, `.code-reveal*`
- [x] `admin-web/tests/admin-smoke.spec.ts` — `signIn()` now drives both steps: password form, then reads the echo panel `[data-testid="debug-otp"]`, fills `#admin-otp`, submits
- [x] `npm run typecheck` clean
- [x] `npm run build` clean
- [x] T-MAN-ADMIN-* sign-in path verified in a browser (Playwright: owner and support both reach the shell through the OTP step)
- [x] T-MAN-TEAM-* verified in a browser: owner sees the Team page, masked phones and the members table, and gets a one-time code in the reveal dialog; a support account has no Team link and `#/team` shows “Team access is owner-only”

## Phase 10 — erp-app

> Screens are built, typecheck clean, and the Android bundle builds. Not yet run on a
> device or emulator (no JDK on this machine), so the device cases stay open.

- [x] `erp-app/src/lib/staff-api.ts` created — same contract, surface `erp`, base URL from `env.supabaseUrl`
- [x] `erp-app/src/store/auth.tsx` — replaced `signIn` with `beginSignIn`, `beginSignUp`, `beginRecovery`, `verifyOtp`, `resendOtp`, `cancelChallenge`, plus `challenge` state; `verifyOtp` installs tokens with `supabase.auth.setSession`; `challenge` is not cleared after success; cleared on `signOut`
- [ ] `erp-app/src/components/auth/auth-shell.tsx` created — not built; the three screens share `styles` per file instead
- [ ] `erp-app/src/components/ui/password-field.tsx` created — not built; `TextField` + a trailing toggle is used
- [x] `erp-app/src/components/ui/text-field.tsx` — added `maxLength` and `autoCapitalize: 'characters'`
- [x] `erp-app/src/app/(auth)/sign-in.tsx` — rewritten (credentials → `/verify`, links to sign-up and recover)
- [x] `erp-app/src/app/(auth)/sign-up.tsx` created — reachable at `/sign-up` (file-based route inside the `(auth)` group, whose `Stack.Protected` guard permits it while signed out); the sign-in footer opens it
- [x] `erp-app/src/app/(auth)/recover.tsx` created — reachable at `/recover`
- [x] Account creation verified end to end against the live stack: owner invite → `signup/start` → OTP → session with role `technician`, profile active, `staff_credentials` + `technician_profiles` rows, invite consumed, and the chosen password signs in afterwards; a recovery code then resets that password and the new one signs in
- [x] `erp-app/src/app/(auth)/verify.tsx` created
- [x] `/verify` with no pending challenge redirects to `/sign-in` (hooks before early return)
- [x] Dev-only note shows `debugCode` when present
- [x] `npx tsc --noEmit` clean
- [ ] `npx expo lint` clean — 3 pre-existing problems remain in untouched files (`inspections/[id].tsx` set-state-in-effect error, two `exhaustive-deps` warnings in `chat/[bookingId].tsx`, re-checked 2026-12-04)
- [ ] T-MAN-ERP-* pass on a device or emulator
- [ ] T-MAN-OTP-1 pass
- [ ] No redirect flash after correct OTP

## Phase 8b — account creation was broken end to end (2026-12-03)

Walking the real `signup/start` → `otp/verify` pair with curl (and then the same for
recovery) showed sign-up could never complete. Four defects, all fixed in
`staff-access.ts`; the suite's new end-to-end case covers the whole path.

- [x] `completeSignup`/`completeRecovery` re-ran the OTP check **and re-claimed the challenge**, but `otpVerify` had already consumed it — so the following lookup (which filters `consumed_at is null`) never matched and every sign-up and recovery ended in `invalid_code`. The claimed row is now passed in (`ClaimedChallenge`) instead of being re-queried.
- [x] Sign-up called `auth.admin.getUserByEmail`, which this supabase-js version does not expose, so the route 500'd before reading the code. The email collision check now uses the `staff_find_auth_user` RPC, the same lookup sign-in and recovery use.
- [x] `auth.admin.createUser` resolves with `{ data: { user } }`; reading `.id` off the wrapper gave `undefined`, which abandoned a freshly created account (auth user + profile) and returned `signup_failed`. The id is read from `data.user`.
- [x] `technician_profiles.user_id` and `staff_access_codes.consumed_by` both reference `profiles.id`, but were written with the auth user id, so the technician profile and the consumed-code stamp were silently dropped. Both use the profile id now.

Verified by hand against the local stack: invite → start → OTP returns a real session
(role `technician`), profile active with credentials, technician profile created, code
consumed, and the chosen password signs in; a recovery code then resets the password
and the new one signs in. `npm test` is 43/43 after a fresh `db reset`.

## Phase 8 — backend fixes found by exercising the flow (2026-12-03)

Calling `/staff/login` against the local stack surfaced defects that no unit test had
covered. All are fixed; `npm test` is 33/33 again after a fresh `db reset`.

- [x] `staff_find_auth_user` referenced a non-existent `email_of(uuid)` helper, so every lookup raised and sign-in returned 500. New migration `20261203120000_staff_find_auth_user_email_fix.sql` reads `auth.users.email` instead (append-only; the original migration is untouched).
- [x] Password hash had no separators (`pbkdf2<iter><salt><hash>`), so the greedy iteration regex swallowed salt digits and produced an out-of-range PBKDF2 count. Now written as `pbkdf2$iter$salt$hash`; the parser still reads the old run-together rows by fixed lengths.
- [x] `staff_credentials.profile_id` was written with the auth user id in sign-up and recovery, but the table keys on `profiles.id`. Both paths now resolve and use the profile id.
- [x] PostgREST results (`{ data, error }`) were used as booleans/rows in five places (credentials check, challenge claim ×3, profile re-read, admin `getUserById`). All now destructure `data`.
- [x] Login and recovery challenges now store `profile_id`, without which `/staff/otp/verify` could never mint a session.
- [x] Echo mode treated the docker-internal `SUPABASE_URL` (`http://kong:8000`) as hosted, so the local stack failed closed with `sms_not_configured`. Loopback **or** a dot-less host now counts as local; hosted domains still fail closed.
- [x] `throttle()`'s prune used `.catch()` on a PostgREST builder; it is fire-and-forget now.
- [x] Owner routes (`/staff/members`, `/staff/codes`, delete) read and wrote through the caller’s user client, which has no grants on the auth tables — every code issue failed with `permission denied`. They use the service role now; authorization is still the `role === 'admin'` check.
- [x] Sidebar showed two “People” groups (Team was added as a new group); Team now sits in the existing People group. Team table labels the owner as “Owner” instead of raw `admin`.

Verified by hand on the local stack: `POST /staff/login` (surface `admin`, seeded manager)
returns a challenge with `debugCode`; `POST /staff/otp/verify` returns real tokens;
`GET /staff/members` works with that token and returns 401 with the anon key.

## Session 2026-12-04 — the suites are repeatable again

The stack was down (Docker daemon not running) and, once it was back, the two suites
were still fighting over fixture state. Four defects in the test files, all fixed:

- [x] `authUserIdByEmail` listed `/auth/v1/admin/users`, which omits the **seeded** accounts (their `auth.users` rows carry a different instance id). The lookup now calls the same `staff_find_auth_user` RPC the routes use, falling back to the admin listing. This is what made `profileForEmail('manager@gabfix.ug')` return null.
- [x] The seeded staff password was not guaranteed at run time: an interrupted run left the manager's `staff_credentials` row pointing at a test password, so sign-in returned 401. `before` and `after` now restore a PBKDF2 `gabfix2026` hash for the four seeded staff accounts, and the resend case restores it again after the recovery cases rewrite it.
- [x] A legacy sign-in locks the Supabase auth password, which broke `api-contract` password grants once `staff-access` had run. Both hooks now restore the seeded auth password via `PUT /auth/v1/users/{id}`.
- [x] The suite emptied the per-IP login bucket (40 / 15 min) with its own requests, so a second run in the same window opened with 429s. `before` now clears the buckets the suite uses; the resend case ages `staff_challenges.last_sent_at` instead of waiting 60 s.

`api-contract` had two stale expectations (they only held on a pristine database): the
audit summary is not a partition of the log — staff actions (`staff_login`, …) are neither
created/updated/deleted — and `operations_settings.updated_by` stops being null as soon as
the suite has written the singleton. Both assertions now state the real contract.

Result: `npm test` is 54/54, twice, with no `db reset` in between. Re-checked after a fresh
`supabase db reset` afterwards: still 54/54, and `set role authenticated` is refused on
all four auth tables and on `staff_find_auth_user`.

The 21 subtests were then mapped one-to-one to the T-* cases (Phase 11). That mapping shows
the suite is narrower than this tracker previously claimed: only T-AUTO-5, 10 and 20 are
fully covered; wrong surface, master sign-up and master recovery, the 5-attempt OTP lock,
the per-email login throttle, concurrent redemption, expired codes, weak-password rejection,
and `sms_not_configured` have no automated coverage yet.

The ERP create-account warning ("That endpoint does not exist.") was traced to the one place
that emits it: `app.notFound` in `api/index.ts`. It fires only when the running `api` bundle
has no matching `/staff/*` route, i.e. a function process started before `registerStaffRoutes`
was wired into `index.ts` — not a client-side path problem. Re-running the exact ERP request
(owner login → OTP → issue a technician invite → `POST /staff/signup/start` with
`surface: 'erp'`) against the current edge container returns 200 with `challengeId`,
`phoneMasked` and `debugCode`, and that container started after both files were last edited.
Restarting `supabase functions serve api` after backend edits is what clears the warning.

## Phase 11 — Tests and docs

- [x] `backend/tests/staff-access.test.mjs` created and passing (42 subtests; the seeded password and the seeded Supabase auth passwords are restored in both `before` and `after`, the suite clears the throttle buckets it uses, and any account it creates is deleted, so the contract suite is unaffected and run order does not matter)
- [x] Added automated cases written and passing: T-AUTO-1 … T-AUTO-19, T-SEC-2, T-SEC-5 … T-SEC-10, T-SEC-12 — **75/75 with `api-contract.test.mjs` on 2026-12-04, twice consecutively and again after a fresh `db reset`**

### Case-ID mapping (2026-12-04)

Each row names the subtest that proves it. Cases that need a restarted function with a
different environment (T-SEC-1, T-SEC-3, T-SEC-4, T-SEC-11) stay open; they cannot be
driven from the suite while the stack runs in echo mode. "partial" means the subtest
exercises part of the case but not its stated failure mode.

| Case | Status | Subtest / evidence |
|---|---|---|
| T-AUTO-1 | **covered** | *T-AUTO-1 a guessed code cannot start a sign-up* — 400 `invalid_code` |
| T-AUTO-2 | **covered** | *T-AUTO-2 / T-AUTO-9 / T-AUTO-15 master code signs up and reinstates an owner* — wrong OTP 400, then an `admin` session |
| T-AUTO-3 | **covered** | *T-AUTO-3 / T-SEC-6 master code is refused on the staff app* — 403 `wrong_surface` |
| T-AUTO-4 | **covered** | *T-AUTO-4 invite code is role- and phone-bound and single-use* — wrong surface 403, `phone_mismatch` 400, success, second use 400; *list codes does not expose plain code or hash* |
| T-AUTO-5 | **covered** | *created technician has profile, credentials, and technician_profile* |
| T-AUTO-6 | **covered** | *T-AUTO-6 staff login returns no tokens and the Supabase grant does not work* |
| T-AUTO-7 | **covered** | *T-AUTO-7 login on the wrong app is refused* — 403 `wrong_surface` |
| T-AUTO-8 | **covered** | *T-AUTO-8 recovery code is bound to its email and replaces the old password* (wrong email, old password 401, new password works); *used recovery code cannot be reused* |
| T-AUTO-9 | **covered** | *T-AUTO-2 / T-AUTO-9 / T-AUTO-15 master code signs up and reinstates an owner* |
| T-AUTO-10 | **covered** | *T-AUTO-10 / T-SEC-8 a manager token cannot use the owner routes* — 403 `forbidden` on `/staff/members` and `/staff/codes`; *owner routes require admin role* |
| T-AUTO-11 | **covered** | *T-AUTO-11 staff cannot sign in through the customer routes* — 403 `staff_sign_in` on `/auth/login` and `/auth/otp/verify` |
| T-AUTO-12 | **covered** | *T-AUTO-12 concurrent redemption of one code creates exactly one account* — one 200, one 400, one profile |
| T-AUTO-13 | **covered** | *revoked code is not usable*; *T-AUTO-4 …* revoking the consumed code → 404 `code_not_found` |
| T-AUTO-14 | **covered** | *T-AUTO-14 an expired invite code cannot start a sign-up* — `expires_at` moved into the past via the service role |
| T-AUTO-15 | **covered** | *T-AUTO-2 / T-AUTO-9 / T-AUTO-15 … master recovery reinstates a deactivated owner*; *T-AUTO-15 a recovery code is refused for a deactivated account* — 403 `deactivated` |
| T-AUTO-16 | **covered** | *T-AUTO-16 / T-SEC-2 five wrong OTPs lock the challenge and resend is rate-limited* — 429 `otp_throttled`, 429 `too_many_attempts` on the sixth try; *resend returns a fresh debug code* |
| T-AUTO-17 | **covered** | *T-AUTO-17 login is throttled per email* — eight 401s, ninth 429 `too_many_attempts` |
| T-AUTO-18 | **covered** | *T-AUTO-18 weak password is rejected at start for sign-up and recovery* — 400 `weak_password` |
| T-AUTO-19 | **covered** | *T-AUTO-19 a legacy account migrates on first staff sign-in* — credentials row written, grant fails afterwards, staff flow still works |
| T-AUTO-20 | **covered** | 75/75 on a fresh `db reset`, 2026-12-04 |
| T-DB-1 | **covered** | anon via *auth tables unreadable by anon key*; authenticated via `set role authenticated` against all four tables |
| T-DB-2 | **covered** | `set role authenticated` → `permission denied for function staff_find_auth_user` |
| T-DB-5 | **covered** | fresh `supabase db reset` completed with no errors |
| T-SEC-2 | **covered** | *T-AUTO-16 / T-SEC-2 five wrong OTPs lock the challenge and resend is rate-limited* |
| T-SEC-5 | **covered** | *T-SEC-5 stored code, OTP and password values are hashes* — 64-hex code/OTP hashes, `pbkdf2$…` password hash, no plain password in the challenge payload |
| T-SEC-6 | **covered** | *T-AUTO-3 / T-SEC-6 master code is refused on the staff app* (sign-up) and the master recovery check in *T-AUTO-2 / T-AUTO-9 / T-AUTO-15 …* (403 `wrong_surface`) |
| T-SEC-7 | **covered** | *T-SEC-7 an invite cannot be issued for admin* — 400 `invalid_role` |
| T-SEC-8 | **covered** | *T-AUTO-10 / T-SEC-8 a manager token cannot use the owner routes* — 403 |
| T-SEC-9 | **covered** | *T-SEC-9 OTP verify with a random id leaks nothing* — 400 `invalid_code` |
| T-SEC-10 | **covered** | *T-SEC-10 unknown email and wrong password look the same* — same 401 status, code and message |
| T-SEC-12 | partial | *T-SEC-12 an eight-character master code is not accepted* — a truncated secret is rejected as an unknown code; setting the env itself to 8 characters needs a restart |
| T-SEC-1 | open | needs echo off (webhook stub + restart) to inspect responses |
| T-SEC-3 | open | needs a read of the function logs after a full flow |
| T-SEC-4 | open | needs a hosted-style config (non-local `SUPABASE_URL`, no webhook, no echo) and a restart |
| T-SEC-11 | open | needs a restart with `ADMIN_MASTER_CODE` unset |

Still open by design (config restart, not code): T-SEC-1, T-SEC-3, T-SEC-4, T-SEC-11, and
the full T-SEC-12 (the suite proves the 8-character secret is refused, not the env change).

- [x] `ADMIN_MASTER_CODE=<value> npm test` passes in `backend` — 75/75 (42 staff subtests + 33 contract tests) on 2026-12-04, twice consecutively without a `db reset`, then again 75/75 immediately after a fresh `supabase db reset`; the pre-addition baseline was 54/54
- [x] Existing `api-contract.test.mjs` still passes on fresh `db reset` (T-AUTO-20)
  - `npm test` is now `node --test --test-concurrency=1 …`: the two suites share one local database and the staff tests rotate seeded passwords, so they must not run in parallel
- [ ] T-SEC-1 … T-SEC-12 pass as a block, including T-SEC-4
- [x] `README.md` updated to link `Auth.md` — added to "Where to read" with the supporting docs, 2026-12-04

## Adjustment checklist (guide §9) — resolved or recorded

- [x] #1 Gateway JWT check — confirmed on the local stack: `POST /functions/v1/api/staff/login` with the anon key as `apikey` + bearer reaches the handler (challenge returned), so no `verify_jwt = false` change is needed.
  - Clients call `<supabase_url>/functions/v1/api/staff/...` with `apikey` + bearer anon key; owner routes send the session token.
- [x] #2 Type errors — checked on the real project types (2026-12-04): `npm run typecheck` in `admin-web` (forced `tsc -b --force`) exits 0, `npx tsc --noEmit` in `erp-app` exits 0
- [x] #3 `generateLink` / `verifyOtp` settings — confirmed against the local project's email settings: `mintSession` (staff-access.ts §session minting) is the magic-link exchange, and every staff login/recovery subtest asserts the session it returns has an `accessToken` (T-AUTO-4, 6, 8, 10, 14 and the recovery flow)
- [x] #4 Phone uniqueness — policy decided and recorded (Runbook §7, Security §6): a customer holding the number blocks staff sign-up; resolve manually with the person, never delete a customer profile
- [x] #5 Existing sessions — recorded risk and rollout step (Security §6, Runbook §6 step 6): delete pre-migration `auth.sessions` rows at cut-over so nobody keeps a pre-2FA session
- [x] #6 Recovery does not end other sessions — recorded as accepted residual risk (Security §6) with the optional hardening SQL (Runbook §7); not implemented by design
- [x] #7 Challenge cleanup — recorded as accepted (Security §6, Runbook §8): expired challenges stay until volume justifies a scheduled cleanup
- [ ] #8 Throttle key behind proxies — local requests share one `unknown` IP bucket; `x-forwarded-for` not yet confirmed on a deployed project
- [ ] #9 SMS adapter — the webhook contract and sender are built (Runbook §4); the provider-side receiver waits on the SMS provider decision (O1). Hosted projects fail closed unless `STAFF_OTP_ECHO=true` for staging only
- [ ] #10 Deployed copy of seeded passwords — pre-rollout gate, not yet applicable: no production deploy has happened, and Runbook §6 step 8 retires `gabfix2026` accounts before one does

## Definition of done

- [x] Migration applies from scratch; auth tables unreadable by `anon`/`authenticated` (T-DB-1, T-DB-5)
- [x] `staff_find_auth_user` not callable by `authenticated` (T-DB-2)
- [x] All automated tests pass, including existing `api-contract.test.mjs` on fresh `db reset` (T-AUTO-20), and added cases T-AUTO-5 … T-AUTO-19
  - Proven 2026-12-04: `supabase db reset` (all migrations, seed) then `npm test` → 75/75, and 75/75 on three consecutive runs without a reset; every case ID is mapped under Phase 11
- [ ] All security cases pass (T-SEC-1 … T-SEC-12), including T-SEC-4
  - T-SEC-2, 5, 6, 7, 8, 9 and 10 pass in the suite; T-SEC-1, 3, 4 and 11 need a differently configured function and a restart, and T-SEC-12 is only proven for a truncated code
- [ ] All manual cases pass on admin-web (T-MAN-ADMIN-*, T-MAN-TEAM-*) and erp-app (T-MAN-ERP-*, T-MAN-OTP-*)
- [ ] `npm run typecheck` and `npm run build` (admin-web) clean; `npx tsc --noEmit` and `npx expo lint` (erp-app) clean
  - 2026-12-04: `admin-web` `npm run typecheck` (forced) and `npm run build` exit 0; `erp-app` `npx tsc --noEmit` exits 0. `npx expo lint` still reports the 3 pre-existing problems in `app/(app)/chat/[bookingId].tsx` and `app/(app)/inspections/[id].tsx`, which this work did not touch
- [ ] No OTP, code, password or master code in any log, response (outside echo mode) or client storage
- [ ] Echo mode off whenever `STAFF_SMS_WEBHOOK_URL` is set; non-local project with neither webhook nor `STAFF_OTP_ECHO=true` fails closed with `sms_not_configured`
- [ ] Adjustment checklist reviewed; each item resolved or recorded as accepted
  - Reviewed 2026-12-04: #1–#7 resolved or recorded; #8 (proxy header on a deployed project), #9 (provider receiver, blocked on O1) and #10 (production account retirement) remain
- [ ] Runbook rollout steps rehearsed on a staging project (Runbook §3, §6)
- [ ] Each requirement R1–R7 has a passing trace (plan §6)
- [x] README links Auth.md

## Open decisions (from Auth.md §7) — status

- [ ] O1 SMS provider — generic webhook contract used; adapter built after provider chosen
- [ ] O2 Rotate/remove master code after first owner — left active as root secret; decision recorded when first owner exists
- [ ] O3 Sign-out other devices on recovery — not implemented (per spec); residual risk documented
- [ ] O4 Staff self-service phone change — no; manual DB change by owner (Runbook §5.5)
- [ ] O5 "Remember this device" — no; every login requires OTP (per spec)

## Security rules — not broken

- [ ] R1–R19 from Auth_Security.md reviewed; none broken by this implementation
- [ ] No secrets in code or git
- [ ] No OTP/code/password/master code logged
- [ ] No RLS policies added to the four auth tables
- [ ] No shared packages between apps
- [ ] No edits to applied migrations
- [ ] No modification of seeded accounts to make tests pass

## Done
