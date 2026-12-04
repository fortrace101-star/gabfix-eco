# Session 2026-12-04 — Staff / owner auth implementation progress

| | |
|---|---|
| **Last updated** | 2026-12-04 |
| **Scope** | Staff and owner sign-in: invite codes, SMS OTP, master code, recovery, owner management |
| **Apps touched** | `backend/` (migration + `api` edge function + tests), `admin-web/`, `erp-app/` |
| **Live tracker** | [`Auth/Auth_Implementation_Progress.md`](Auth/Auth_Implementation_Progress.md) — checkboxes, per-case mapping, decisions |
| **Design source** | [`Auth/Auth.md`](Auth/Auth.md), guide §1–§11, Test Plan, Security, Runbook |
| **Status legend** | ✅ built and verified · 🟨 built, verification incomplete · ⬜ open · 🚫 blocked |

This report states where the implementation stands and what proved it. It does not restate the
tracker's checkboxes or the plan's requirements; those live in the linked documents.

## 1. What now exists

### Backend

- **Migration** `20261201090000_staff_access_codes.sql`: `staff_access_codes`,
  `staff_challenges`, `staff_credentials`, `staff_auth_attempts` — RLS on, no policies, all
  grants revoked from `anon`/`authenticated`; `staff_find_auth_user` security-definer RPC granted
  only to `service_role`; constraints tie recovery codes to a target profile and forbid invites for
  `customer`/`admin`; index on `(bucket, created_at desc)` for throttling.
- **Corrective migration** `20261203120000_staff_find_auth_user_email_fix.sql` (append-only;
  the original migration was not edited).
- **`backend/supabase/functions/api/staff-access.ts`** — all helpers and routes:
  - helpers: SHA-256 code/OTP hashing with pepper, PBKDF2-SHA256 credentials (210k iterations,
    `pbkdf2$iter$salt$hash`), constant-time compare, throttling, challenge start/resend,
    `sendSms` (webhook, echo locally, fails closed `sms_not_configured`), `mintSession`,
    `lockAuthPassword`, auditing.
  - routes: `POST /staff/signup/start`, `POST /staff/login`, `POST /staff/recover/start`,
    `POST /staff/otp/verify`, `POST /staff/otp/resend`, and owner-only
    `GET /staff/members`, `GET /staff/codes`, `POST /staff/codes`, `DELETE /staff/codes/:id`.
- **Bypass closure** in `index.ts`: `/auth/login` and `/auth/otp/verify` return
  `403 staff_sign_in` for non-customer profiles, so staff cannot use the customer path to skip OTP.

### admin-web

- `src/lib/staff-api.ts` typed client; `src/pages/Team.tsx` owner-only code issuance, members table,
  issued codes, one-time reveal; `Login.tsx` carries the four views (signin, signup, recover, otp);
  `auth.ts` now installs the session returned by OTP instead of signing in with a password;
  `team` is owner-only in `canViewPage`; smoke test drives the OTP step.

### erp-app

- `src/lib/staff-api.ts` (surface `erp`); `store/auth.tsx` exposes begin/verify/resend/cancel and
  installs tokens with `supabase.auth.setSession`; screens `sign-in`, `sign-up`, `recover`, `verify`;
  `verify` redirects to `sign-in` when no challenge is pending.

## 2. Behaviour that was broken and is now fixed

Found by exercising the real endpoints, not by unit tests alone (details in the tracker's
Phase 8 / Phase 8b sections):

- `staff_find_auth_user` called a non-existent helper → every lookup 500'd.
- Password hashes had no delimiters, so iteration counts were mis-parsed; the parser still reads
  legacy rows.
- Sign-up/recovery wrote the **auth user id** where `profiles.id` was required
  (`staff_credentials.profile_id`, `technician_profiles.user_id`, `consumed_by`).
- `completeSignup`/`completeRecovery` re-claimed an already-consumed challenge → every sign-up and
  recovery ended in `invalid_code`.
- `auth.admin.getUserByEmail` does not exist in this supabase-js version; the email check now uses
  the RPC. `createUser` returns `{ data: { user } }`, which was read incorrectly.
- PostgREST `{ data, error }` results were used as rows/booleans in five places.
- Echo mode treated the docker-internal `SUPABASE_URL` as hosted → local SMS failed closed.
- Owner routes used the caller's client, which has no grants on the auth tables → every code issue
  failed with `permission denied`; they use the service role with the `role === 'admin'` check.
- The profile trigger copied `user_metadata.phone` raw, so the 9-digit input form violated
  `profiles_phone_format` (found by the new sign-up tests).

## 3. Test coverage

`backend/tests/staff-access.test.mjs` grew from 21 to **42 subtests**; with
`api-contract.test.mjs` the suite is **75 tests**. New cases: T-AUTO-1 … T-AUTO-19 and
T-SEC-2, 5, 6, 7, 8, 9, 10, 12.

| Area | Status |
|---|---|
| Sign-up (invite, master, role/phone binding, single use, expiry, revocation, concurrency) | ✅ T-AUTO-1–5, 12–14 |
| Sign-in (no tokens before OTP, wrong surface, throttle, customer-route guard) | ✅ T-AUTO-6, 7, 11, 17 |
| Recovery (binding, reuse, deactivated, master reinstatement) | ✅ T-AUTO-8, 9, 15 |
| OTP (attempt lock, resend throttle, resend code) | ✅ T-AUTO-16, T-SEC-2 |
| Legacy migration, weak password | ✅ T-AUTO-19, 18 |
| Owner routes / authorization | ✅ T-AUTO-10, T-SEC-7, 8 |
| Secrets at rest, enumeration, timing | ✅ T-SEC-5, 9, 10; T-SEC-12 partial (truncated secret only) |
| Database exposure | ✅ T-DB-1, T-DB-2, T-DB-5 |
| Echo-off responses and logs | 🚫 T-SEC-1, 3, 4, 11 — need a restarted function with different env |

## 4. Checks actually run today

| Command | Result |
|---|---|
| `cd backend && ADMIN_MASTER_CODE=… npm test` | `# tests 75`, `# pass 75`, `# fail 0`, exit 0 |
| `cd admin-web && npx tsc -b --force --pretty false` | exit 0 |
| `cd admin-web && npm run build` | exit 0 (142 modules transformed; prerender wrote `dist/privacy-policy.html`) |
| `cd erp-app && npx tsc --noEmit` | exit 0 |
| `cd erp-app && npx expo lint` | **exit 1** — the same 3 pre-existing problems, all in files this work did not touch: `app/(app)/inspections/[id].tsx` (set-state-in-effect error) and two `exhaustive-deps` warnings in `app/(app)/chat/[bookingId].tsx` |

Recorded earlier in this batch, not re-run today: `supabase db reset` from scratch, then 75/75
immediately after (T-AUTO-20), plus 75/75 on consecutive runs without a reset. Admin sign-in and the
Team page were browser-verified through Playwright in the same batch.

## 5. Open and blocked

- 🚫 **T-SEC-1, T-SEC-3, T-SEC-4, T-SEC-11** — each needs the `api` function restarted with a
  different environment (echo off with a webhook stub, a non-local `SUPABASE_URL`, and
  `ADMIN_MASTER_CODE` unset respectively). The suite cannot drive that from one running stack.
- 🟨 **T-SEC-12** — an 8-character master code is refused, but the env itself has not been set to
  8 characters.
- ⬜ **Manual cases** — T-MAN-ERP-*, T-MAN-OTP-* on a device or emulator (no JDK on this machine);
  T-MAN-ADMIN-* / T-MAN-TEAM-* browser paths are done.
- ⬜ **`expo lint`** — the 3 pre-existing findings above must clear before that gate can be ticked.
- ⬜ **Rollout rehearsal** on a staging project with a copy of production data (Runbook §3, §6).
- ⬜ **Adjustment checklist** — #8 (`x-forwarded-for` on a deployed project), #9 (SMS provider
  receiver; blocked on decision O1), #10 (retire `gabfix2026` accounts in production) remain.
- ⬜ **Open decisions** O1 SMS provider, O2 master-code rotation, O3 sign-out on recovery,
  O4 staff phone changes, O5 remember-device — all recorded, none implemented by design.

## 6. Next steps

1. Script the echo-off / hosted-style runs so T-SEC-1, 3, 4 and 11 can be proven rather than left
   open, and finish T-SEC-12 with the env itself set short.
2. Finish the manual passes on a device: ERP sign-in, sign-up, recovery, verify, resend countdown.
3. Rehearse the Runbook rollout on staging, then retire the seeded passwords before any production
   deploy.

Nothing in this batch has been committed. The working tree also contains unrelated in-flight edits
in both apps and untracked `Auth/` documents.
