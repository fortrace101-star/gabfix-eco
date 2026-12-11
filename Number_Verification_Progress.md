# Number Verification — Rollout Progress

Tracking the execution of `Number verfication.md` (guide dated 2026-12-11).
Phases follow guide §10.

## Status

| Phase | Scope | Status |
|---|---|---|
| 0 | Release blockers: real `debugAllowed()`, no default code outside debug, dedicated `OTP_PEPPER`, phone-write trigger, SMS ledger purposes | Done |
| 1 | Database: `20261211120000_phone_verification.sql` | Done — local + hosted |
| 2 | API: purpose-bound OTP, `/me/phone/*`, proof, recovery, verified-only sign-in, session flags, server gate | Done — deployed |
| 3 | Client app: verify gate, sign-up flow, forgot password, profile edit, service gate | Done — typechecks |
| 4 | Technician app: verified badge, unverified recovery refusal, new-number recovery | Done — typechecks |
| 5 | Admin console: verified badges, reset phone, clear phone | Done — typechecks |
| 6 | Enforcement: `PHONE_VERIFY_ENFORCE` off → soft → hard | Stays `off` (server default) until the apps ship |

## SMS stub mode (current)

Real SMS sending is **disabled** on request — the local display workflow is the
active path everywhere:

- `sms.ts`: `debugAllowed()` always returns `true` and `smsConfigured()` always
  returns `false`, so every OTP response echoes `debugCode` and `deliverCode()` /
  `sendNotice()` are no-ops (they log a `[sms stub]` line). The Zavu `fetch` in
  `postToZavu` is commented out; the real implementation is preserved in comments
  in the same file. `ZAVU_API_KEY` / `ZAVU_SENDER_ID` in any env file are ignored,
  which matters locally because `backend/supabase/.env.local` still contains
  Zavu keys (previously that made `debugAllowed()` false locally too, so codes
  tried real sends and failed with `402 insufficient_balance`).
- Client: the `__DEV__` gates around the echoed code in `add-phone.tsx` and
  `otp.tsx` were removed, so the code shows in preview APKs as well as dev builds.
  (Before this, a preview build hid the code and the hosted function had no Zavu
  secrets, hence "Verification codes cannot be sent right now. Please contact
  support.")
- To restore real SMS: uncomment `postToZavu`, make `smsConfigured()` read the
  `ZAVU_*` secrets, restore the real `debugAllowed()` body, fund the Zavu
  account, set the secrets on the hosted project, and re-add the `__DEV__` gates.

## What changed, phase by phase

**0. Blockers**
- `debugAllowed()` is real again: echo/default codes only on a local stack, or with
  `OTP_DEBUG=true`/`STAFF_OTP_ECHO=true` **and** no Zavu keys. A hosted project with
  Zavu configured can never be in debug mode.
- `OTP_DEFAULT_CODE` is read through `defaultOtpCode()`, which returns empty unless
  debug is allowed, so `1234` no longer opens an account on the hosted project.
- `OTP_PEPPER` falls back to the service role key only with a printed warning.
- `sms_events` accepts the new purposes (see the migration), so the daily cap counts
  them.

**1. Database** (`backend/supabase/migrations/20261211120000_phone_verification.sql`)
- `profiles.phone_verified_at` + `profiles_verified_needs_phone`.
- `profiles_phone_key` dropped; `profiles_phone_verified_uidx` (unique, verified only)
  and a plain `profiles_phone_idx` added.
- Backfill: staff with an auth account and a number become verified; customers do not.
- `profiles_guard_phone` trigger: a signed-in user cannot write `phone` or
  `phone_verified_at`.
- `phone_otp_codes.purpose` + `profile_id` (purpose binding).
- `auth_tickets` (password reset, phone-change proof) and `phone_events` (audit),
  both service-role only.
- `claim_verified_phone()` — the atomic "whoever receives the SMS owns the number".

**2. API**
- `index.ts`: OTP length stays **4**; codes are hashed with their purpose; every
  sign-in route returns `user.phoneVerified` and `needsPhone`; `/me` returns
  `phoneVerified` and `phoneVerifyRequired`; SMS sign-in only reads verified numbers;
  phone+password sign-in tries the verified holder first, then up to three unverified
  claimants; `/auth/register` requires 8 characters; wallet is capped at 10 numbers;
  `POST /bookings`, both payment routes and `POST /referrals/redeem` are gated by
  `phoneGate()`.
- `customer-phone.ts`: rewritten around `issueOtp()`/`checkOtp()` (purpose + profile
  bound) with `POST /me/phone/request|verify`, `POST /me/phone/proof/request|verify`
  (old number first, then a 10-minute `proofToken`), and
  `POST /auth/recover/request|verify|reset`. Recovery always answers the same way and
  only ever texts a verified number; a reset signs out the account's other devices.
- `staff-access.ts`: sign-up sets `phone_verified_at`; login and recovery refuse an
  unverified number (`409 phone_unverified`); a number cleared by an admin is set by
  the recovery OTP (`phone_setup` challenge); `GET /staff/members` reports
  `phoneVerified`; new `POST /staff/members/:id/phone/reset` and
  `POST /staff/customers/:id/phone/clear`.

**3. Client app**
- Route guard sends a customer with `phoneVerified === false` to `/add-phone` and
  keeps them there (policies and help stay reachable).
- `add-phone` is the gate: no "Not now", dynamic code length from the API, resend
  timer, mapped error copy, `?mode=change` runs the proof step first, sign-out is the
  only exit.
- Sign-up signs in immediately after registering, then verifies.
- Forgot password is real: `recover/request` → `recover/verify` (token in memory) →
  `recover/reset`.
- Profile edit shows the number read-only with `Verified ✓` / `Not verified` and a
  Change / Verify button; the fake "saved on this device" phone edit is gone.
- Service landing checks `phoneVerified` before booking; `otp.tsx` reads the length
  from the API.

**4. Technician app**
- Profile shows `Verified ✓` / `Not verified` and "To change your number, ask your
  administrator."
- Recovery accepts an optional new number for the cleared-number case.
- Type includes `phone_verified_at`.

**5. Admin console**
- Team: `Verified` / `Unverified` / `No phone` chips and a **Reset phone** action that
  clears the number, writes `phone_events`, and shows a one-time recovery code.
- Customers: verified/unverified chip in the list and drawer, a filter, and
  **Clear phone number** for the support desk.

**6. Builds**
- `builds/gabfix-client-v21.apk` (versionCode 21) — customer app with the gate.
- `builds/gabfix-portal-v8.apk` (versionCode 8) — technician portal with the verified
  badge and the cleared-number recovery.
- Both come from EAS `preview` builds of `main` at `b7c4c95`; earlier v20 / v7 predate
  the gate and the staff fixes.

## Tests

`cd backend && npm run test:phone` runs all three suites in order (database rules,
HTTP contract tests, staff HTTP tests). Set `PSQL_BIN` if `psql` is not on `PATH`.

## Config

| Setting | Where | Value |
|---|---|---|
| `PHONE_VERIFY_ENFORCE` | function secrets | unset → `off` (code default). Set to `soft` when the apps ship, `hard` after the grace date. |
| `PHONE_VERIFY_GRACE_UNTIL` | function secrets | ISO date used only in `soft` mode. |
| `OTP_PEPPER` | function secrets | Set a dedicated value; the fallback warns. |

## Verification log

| Check | Result |
|---|---|
| Local migration apply | pass — 29 staff profiles backfilled, 5 customer numbers left unverified |
| `backend/tests/phone-verification.test.mjs` (13 SQL contract checks) | pass |
| `backend/tests/phone-verification.http.test.mjs` (35 HTTP contract checks, local stack) | pass — T-V1…V6, T-C1…C3, T-R1…R4, T-S1/S2, T-P1/P2 |
| `backend/tests/staff-phone-verification.http.test.mjs` (16 staff HTTP checks, local stack) | pass — T-E1, T-E2, T-E3 (owner session minted through the GoTrue admin API) |
| `cd backend && npm run test:phone` (all three suites) | pass — database rules, then both HTTP suites |
| `client-app` `tsc --noEmit` | pass |
| `erp-app` `tsc --noEmit` | pass |
| `admin-web` `tsc --noEmit` | pass |
| Edge function syntax (`tsc.transpileModule` on all four modules) | pass |
| Hosted migration (`db push --linked`) | pass — `20261211120000` and `20261211130000` on both sides |
| Hosted function deploy | pass |
| Live smoke: `/health` | `{"ok":true,...}` |
| Live smoke: `POST /auth/recover/request` for an unknown number | `200 {"ok":true,"otpLength":4,...}` — no account leaked |
| Live smoke: `POST /me/phone/verify` without a session | `401 unauthorized` |

Not verified here (needs a device/handset and a funded SMS account):
- On-device flows for the gate, change-number proof, recovery, and the two admin
  actions.
- Real SMS delivery: Zavu still answers `402 insufficient_balance`, so codes are
  echoed on the local stack and not delivered on hosted.
- T-G1 (Google sign-in `needsPhone`) needs a real Google token; the equivalent flag is
  asserted on phone+password sign-in instead.

## Fixes found while testing the staff flow

- The challenge response used to carry `debugCode` unconditionally, so on a hosted
  project whoever started a staff sign-up, login or recovery got the OTP back and the
  SMS factor was optional. It is now gated by `debugAllowed()` like the customer flow.
- `staff_challenges.purpose` only allowed `signup | login | recover`, so the
  `phone_setup` challenge was rejected by the check constraint and the insert error was
  swallowed — a technician reset by an administrator saw "that code is not right".
  `20261211130000_staff_phone_setup.sql` extends the constraint and `startChallenge`
  now throws on an insert error instead of pretending it sent a code.

## Open items carried from the guide

- Q1 (walk-in profile histories) is **not** implemented; `claim_verified_phone` leaves
  offline profiles alone because their booking history hangs off them.
- Q5: staff still cannot change their own number; the admin Reset phone path is the
  only route.
- Enforcement stays `off` until a build with the gate screen is the minimum supported
  version.
