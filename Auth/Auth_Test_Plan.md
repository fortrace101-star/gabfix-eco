# Auth: Test Plan

How to prove staff authentication works. Three layers: database checks, automated API tests, and manual tests on both apps. Test IDs are referenced from the [Implementation Guide](Auth_Implementation_Guide.md).

## 1. Setup

```bash
cd backend
supabase start
supabase db reset                               # clean DB + seed
echo 'ADMIN_MASTER_CODE=<12+ random chars>' >> supabase/.env.local
supabase functions serve api --env-file supabase/.env.local
```

Local stack means echo mode is on, so each challenge response includes `debugCode` and both apps show it on the verify screen.

Seeded staff for manual tests (password `gabfix2026`): `admin@gabfix.ug`, `manager@gabfix.ug`, `desk@gabfix.ug`, `tech1@gabfix.ug`. All have phone numbers.

> **Reseed after manual testing.** Signing a seeded account in through the new flow replaces its Supabase password, which breaks `api-contract.test.mjs` for that account. Run `supabase db reset` before running that suite.

## 2. Database checks

| ID | Check | Expected |
|---|---|---|
| T-DB-1 | As `anon` and as a signed-in user, `select` from `staff_access_codes`, `staff_challenges`, `staff_credentials`, `staff_auth_attempts` | Permission denied / no rows |
| T-DB-2 | As a signed-in user, `select staff_find_auth_user('admin@gabfix.ug')` | Permission denied |
| T-DB-3 | Insert an invite with role `admin` or `customer` (as service role) | Constraint violation |
| T-DB-4 | Insert a recovery code without `target_profile_id` | Constraint violation |
| T-DB-5 | `supabase db reset` from scratch | No errors |

## 3. Automated API tests

File: `backend/tests/staff-access.test.mjs`. Run: `ADMIN_MASTER_CODE=<value> npm test`. Uses throwaway accounts and cleans up. Skipped (not failed) if the master code isn't provided.

| ID | Case | In the file? |
|---|---|---|
| T-AUTO-1 | A guessed code can't start a sign-up (400 `invalid_code`) | ✅ |
| T-AUTO-2 | Master sign-up needs the OTP; wrong OTP rejected; success returns an `admin` session | ✅ |
| T-AUTO-3 | Master code refused on `erp` (403 `wrong_surface`) | ✅ |
| T-AUTO-4 | Owner issues a role-bound code; plain code never appears in the list; wrong surface → 403; wrong phone → `phone_mismatch`; success; second use → 400 | ✅ |
| T-AUTO-5 | Technician sign-up also creates a `technician_profiles` row | ➕ add |
| T-AUTO-6 | `/staff/login` returns no tokens; direct Supabase password grant for that user fails; wrong password 401 | ✅ |
| T-AUTO-7 | Login on the wrong app → 403 `wrong_surface` | ✅ |
| T-AUTO-8 | Recovery code: wrong email rejected, success resets password, old password fails, new works, reuse fails | ✅ |
| T-AUTO-9 | Master code recovers an owner; refused for a non-owner | ✅ |
| T-AUTO-10 | Non-owner gets 403 on `/staff/codes` | ✅ |
| T-AUTO-11 | A staff profile with a *valid* known password cannot sign in via `/auth/login` or `/auth/otp/verify` (403 `staff_sign_in`) | ➕ add (needs a staff user created with a known Supabase password via the Admin API, since the staff flow randomises it) |
| T-AUTO-12 | Redeeming one code from two parallel sign-ups creates exactly one account | ➕ add |
| T-AUTO-13 | Revoked code can't be used; revoking a used code → 404 | ➕ add |
| T-AUTO-14 | Expired code can't be used (set `expires_at` in the past via service role) | ➕ add |
| T-AUTO-15 | Recovery code refused for a deactivated account (403 `deactivated`); master recovery reinstates a deactivated owner | ➕ add |
| T-AUTO-16 | OTP: 5 wrong tries lock the challenge (429); resend within 60 s → 429; resend after → new OTP works | ➕ add |
| T-AUTO-17 | Throttle: 9th login attempt for one email in 15 min → 429 | ➕ add |
| T-AUTO-18 | Weak password rejected at `start` for sign-up and recovery | ➕ add |
| T-AUTO-19 | Legacy migration: seeded-style user (no credentials row) signs in once with the original password; afterwards the Supabase grant fails and the staff flow still works | ➕ add |
| T-AUTO-20 | Existing customer suite `api-contract.test.mjs` still passes on a fresh reset | ✅ (run it) |

For the "➕ add" cases, follow the style of the existing file: create fixtures with unique emails/phones, clean up in `after`, and never use seeded staff.

## 4. Security cases

| ID | Case | Expected |
|---|---|---|
| T-SEC-1 | Inspect every staff response while *not* in echo mode (set `STAFF_SMS_WEBHOOK_URL` to a local stub, restart) | No `debugCode` anywhere |
| T-SEC-2 | Submit a wrong OTP five times | 429 on the sixth; correct OTP afterwards still rejected; a new challenge is needed |
| T-SEC-3 | Read function logs after a full flow | No OTP, code, password, master code or SMS body |
| T-SEC-4 | Hosted-style config: unset the webhook, set `SUPABASE_URL` to a non-local URL, no `STAFF_OTP_ECHO` | Sign-in/sign-up start returns 503 `sms_not_configured`; nothing created |
| T-SEC-5 | Check the database after a sign-up | `code_hash`, `otp_hash`, `password_hash` are hashes; no plain values anywhere |
| T-SEC-6 | Try the master code on the staff app (sign-up and recovery) | 403 `wrong_surface` |
| T-SEC-7 | Try to issue an invite for `admin` via the API | 400 `invalid_role` |
| T-SEC-8 | Use a manager's token on `/staff/members` | 403 |
| T-SEC-9 | Call `/staff/otp/verify` with a random UUID | 400 `invalid_code` (no information leak) |
| T-SEC-10 | Compare timing/response of `/staff/login` for an unknown email vs a known email with a wrong password | Same status and message; similar latency |
| T-SEC-11 | Unset `ADMIN_MASTER_CODE`, restart | Owner sign-up and recovery return `invalid_code`; invites still work |
| T-SEC-12 | Set `ADMIN_MASTER_CODE` to 8 characters | Refused as a master code |

## 5. Manual tests: admin dashboard

Open the admin dashboard against the local stack.

| ID | Steps | Expected |
|---|---|---|
| T-MAN-ADMIN-1 | Sign-in screen → **Create an account with a code** | Form shows Access code, Full name, Work email, Phone, Password, Confirm |
| T-MAN-ADMIN-2 | Enter the master code and valid details → Send verification code | Moves to "Enter your code"; masked phone shown; dev notice shows the code |
| T-MAN-ADMIN-3 | Enter a wrong code | Error shown, field cleared, can retry |
| T-MAN-ADMIN-4 | Enter the right code | Signed in; sidebar shows every item including **Team access**; role label "Owner · full access" |
| T-MAN-ADMIN-5 | Mismatched passwords / bad phone / short password | Inline error before or after the request, no challenge created |
| T-MAN-ADMIN-6 | Sign out, sign in with the new owner | Continue → OTP → in. Both steps are required |
| T-MAN-ADMIN-7 | **Resend code** | Disabled with a countdown for 60 s, then works |
| T-MAN-ADMIN-8 | **Start over** from the OTP screen | Returns to the originating form; no stale challenge |
| T-MAN-ADMIN-9 | **Forgot your password?** with the master code and the owner email | OTP → signed in with a new password; old password no longer works |
| T-MAN-TEAM-1 | Team access → create a **Manager** code with name and phone | Modal shows the code once; Copy code and Copy message work |
| T-MAN-TEAM-2 | Close the modal and reload | Code is no longer visible; list shows `••••-••••-XXXX`, status Active |
| T-MAN-TEAM-3 | Sign up a manager with that code, a different phone | Error: issued for a different phone |
| T-MAN-TEAM-4 | Sign up with the right phone | Signed in as **Manager**; no **Team access**, no Settings, no Audit |
| T-MAN-TEAM-5 | Back as owner: list shows the code as **Used** by that person | ✔ |
| T-MAN-TEAM-6 | Issue another code → **Revoke** → try to use it | "not valid, expired or already used" |
| T-MAN-TEAM-7 | Team table → **Recovery code** for the manager | Code shown once; owners have no recovery button |
| T-MAN-TEAM-8 | As the manager, forgot password → recovery code → new password → OTP | Signed in, still **Manager** |
| T-MAN-TEAM-9 | Manager navigates to `#/team` | Restricted card, not the page |
| T-MAN-TEAM-10 | Technician code entered on the admin dashboard | Message that it belongs to the staff app |
| T-MAN-TEAM-11 | Narrow the window below 1100 px | Team layout stacks; tables scroll horizontally |
| T-MAN-ADMIN-12 | Keyboard only: tab through each form, submit with Enter | Focus order logical; errors announced (`role="alert"`) |

## 6. Manual tests: staff app (device or emulator)

Use `EXPO_PUBLIC_SUPABASE_URL` pointing at a reachable host (emulator `10.0.2.2`, device LAN IP).

| ID | Steps | Expected |
|---|---|---|
| T-MAN-ERP-1 | Cold start signed out | Sign-in screen with two links (create account, forgot password) |
| T-MAN-ERP-2 | Owner issues a **Technician** code (bound to the tester's phone) | ✔ |
| T-MAN-ERP-3 | Create account: code (lower-case input becomes upper-case), name, email, phone formats as `0772 123 456`, password ×2 | Moves to Verify |
| T-MAN-ERP-4 | Enter the code | App opens on the technician home with technician tabs and screens only |
| T-MAN-ERP-5 | Sign out, sign in | Continue → Verify → in |
| T-MAN-ERP-6 | Open Verify directly after a reload (no pending challenge) | Redirects to Sign in |
| T-MAN-ERP-7 | Verify screen after success | No flash back to Sign in before the app appears |
| T-MAN-ERP-8 | Wrong OTP | Error, field cleared, retry works |
| T-MAN-ERP-9 | Resend | Countdown, then works |
| T-MAN-ERP-10 | Forgot password → recovery code from owner → new password → OTP | Signed in as technician |
| T-MAN-ERP-11 | Enter the master code on Create account | Refused: owner code is for the admin dashboard |
| T-MAN-ERP-12 | Sign in a customer account | Refused / no staff session (customers use the customer app) |
| T-MAN-ERP-13 | Airplane mode on Continue | Friendly "server did not answer" error; button stops spinning |
| T-MAN-ERP-14 | Android back from Verify | Returns to the previous auth screen without breaking state |
| T-MAN-ERP-15 | Screen reader (TalkBack/VoiceOver) on all four screens | Labels read; errors announced |
| T-MAN-ERP-16 | Landscape and small-screen layout | Card scrolls; keyboard doesn't hide fields |
| T-MAN-OTP-1 | Production-like run with the SMS webhook stubbed | The phone/stub receives the 6-digit message; no code shown on screen |

## 7. Regression checks

- Customer app sign-in with email/phone + password and with OTP still works.
- Existing admin pages (bookings, payments, cash, costs, catalogue) load after a code-based sign-in with the right data per role.
- Realtime updates still arrive after signing in via `setSession`.
- Token refresh works after one hour (or shorten `jwt_expiry` locally): the app stays signed in.
- `npx playwright test` in `admin-web` passes against the local stack (login helper reads the dev OTP).

## 8. Exit criteria

All T-DB, T-AUTO (existing and added), T-SEC and T-MAN cases pass; regression checks pass; no open defect above "cosmetic"; results recorded (date, tester, commit) in the pull request.
