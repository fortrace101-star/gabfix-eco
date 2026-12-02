# Auth: Implementation Guide

For the engineer or agent who will build, verify or extend staff authentication. Read [Auth.md](Auth.md) first for the requirements and decisions. Exact API shapes are in [Auth_API_Reference.md](Auth_API_Reference.md).

---

## 1. Ground rules

Read these before touching anything. They come from this repository's own conventions.

1. **Four independent apps** (`client-app`, `erp-app`, `admin-web`, `backend`). **No shared packages.** If two apps need the same helper, copy it (the repo already does this for the phone rule).
2. **Phone rule D25:** Ugandan numbers are exactly 10 digits starting `07`. Use each app's existing `lib/phone.ts`. Never store or accept a second format. The international form (`+256…`) is created only when calling an external provider.
3. **Expo has changed. Do not trust memory.** Before writing any Expo / React Native / expo-router code, read `erp-app/AGENTS.md`, check the `expo` major version in `erp-app/package.json`, and read the matching docs at `https://docs.expo.dev/versions/v<major>.0.0/`. Use `npx expo install <pkg>` to add packages. Never create or edit `ios/` or `android/`.
4. **Migrations are append-only.** Never edit an applied migration. New file, new timestamp, later than all existing ones.
5. **All writes to the auth tables go through the edge function** with the service role. No RLS policies are added to these tables; clients must never read them.
6. **No secrets in code or git.** Secrets are Supabase function secrets (`supabase secrets set`) or `backend/supabase/.env.local` (git-ignored).
7. **Never log OTPs, access codes, recovery codes, passwords or master code.** Not even in dev logs.
8. **Do not modify seeded accounts' data** or `seed.sql` to make tests pass.
9. **Run lint and typecheck before declaring done** (commands in §8).
10. **Keep existing behaviour:** customer app sign-in, RLS, realtime, role capabilities must be unaffected.

## 2. Choose your path

| Path | When | Start at |
|---|---|---|
| **A. Verify and harden the reference implementation** (recommended) | The zip `gabfix-eco-staff-access.zip` is available | §3, then §8 and §9 |
| **B. Implement from the spec** | You are starting clean | §4 phases 1–11 in order |

Even on path A, read §4: it tells you what each part *must* do, which is what you verify against.

## 3. Path A: verifying the reference implementation

The reference code has never been executed. Do this in order and fix what breaks:

1. Copy the files in §10 into the repo (they are new or replace existing ones).
2. `cd backend && supabase start` then `supabase db reset` (applies all migrations including `20261201090000_staff_access_codes.sql` and the seed). Fix any SQL error.
3. Add `ADMIN_MASTER_CODE=<12+ random chars>` to `backend/supabase/.env.local`; run `supabase functions serve api --env-file supabase/.env.local`. Fix any Deno type/import error.
4. `cd backend && ADMIN_MASTER_CODE=<same> npm test`. Fix failures in `staff-access.test.mjs` (see [Test Plan](Auth_Test_Plan.md)).
5. `cd admin-web && npm install && npm run typecheck`. Fix type errors (the code was never compiled against real types).
6. `cd erp-app && npm install && npx tsc --noEmit && npx expo lint`. Fix errors. Restart `npx expo start` so typed routes regenerate.
7. Run the **manual test cases** in the Test Plan on both apps.
8. Work through the **adjustment checklist** in §9.

## 4. Build phases (the spec in build order)

Each phase lists what to build, rules, and **acceptance criteria (AC)**. Test IDs refer to the [Test Plan](Auth_Test_Plan.md).

### Phase 1: Database

**File:** `backend/supabase/migrations/20261201090000_staff_access_codes.sql`

Create four tables, all with RLS **enabled and no policies**, and `revoke all … from anon, authenticated`:

| Table | Key columns |
|---|---|
| `staff_access_codes` | `id`, `code_hash` (unique), `code_hint` (last 4 chars), `kind` (`invite`\|`recovery`), `role app_role`, `target_profile_id` (recovery), `invitee_name`, `invitee_phone` (`^07[0-9]{8}$`), `created_by`, `created_at`, `expires_at`, `consumed_at`, `consumed_by`, `revoked_at` |
| `staff_challenges` | `id`, `purpose` (`signup`\|`login`\|`recover`), `surface` (`admin`\|`erp`), `phone`, `otp_hash`, `attempts`, `profile_id`, `code_id`, `master bool`, `payload jsonb`, `expires_at`, `last_sent_at`, `consumed_at` |
| `staff_credentials` | `profile_id` PK → `profiles`, `password_hash`, `updated_at` |
| `staff_auth_attempts` | `id`, `bucket text`, `created_at` + index on `(bucket, created_at desc)` |

Constraints: recovery codes require `target_profile_id`; invite codes may not be for `customer` or `admin`.

Also create `public.staff_find_auth_user(p_email text) returns uuid`, `security definer`, `set search_path = public, auth, pg_temp`, reading `auth.users` case-insensitively; `revoke … from public, anon, authenticated; grant execute … to service_role`.

**AC:** `supabase db reset` succeeds. As `anon` and as an authenticated user, `select * from staff_access_codes` returns permission denied or nothing (T-DB-1). `staff_find_auth_user` is not callable by `authenticated` (T-DB-2).

### Phase 2: Edge-function core helpers

**File:** `backend/supabase/functions/api/staff-access.ts`, exporting `registerStaffRoutes(app, deps)`. `deps` supplies `admin` (service-role client), `anonAuth`, `session`, `fail`, `normalizePhone`, `serviceKey`, `otpDebug`. Register it from `index.ts` (before `/auth/refresh` is fine) and add `import { registerStaffRoutes } from './staff-access.ts'`.

Implement these helpers inside it:

| Helper | Behaviour |
|---|---|
| `sha256`, `safeEqual` | WebCrypto SHA-256 hex; constant-time string compare |
| `generateAccessCode()` | 12 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, formatted `XXXX-XXXX-XXXX`, via `crypto.getRandomValues` (32 symbols so `byte & 31` is unbiased) |
| `normalizeCode()` | uppercase, strip everything not `A-Z0-9` |
| `codeHash()` / `otpHash()` | `sha256(pepper + ':staff-code:' + code)` / `sha256(pepper + ':staff-otp:' + challengeId + ':' + otp)`. Pepper = `STAFF_CODE_PEPPER` else the service key |
| `isMasterCode()` | Refuse if `ADMIN_MASTER_CODE` is unset or < 12 chars. Compare the **hashes** of input and secret with `safeEqual` |
| `hashPassword()` / `verifyPassword()` | PBKDF2-SHA256, 210,000 iterations, 16-byte random salt, stored as `pbkdf2$iter$salt$hash` |
| `throttle(kind, key, max, windowMin)` | Count rows in `staff_auth_attempts` for `kind:key` in the window; if ≥ max throw 429 `too_many_attempts`; else insert. Occasionally (≈2%) delete rows older than 24 h |
| `startChallenge()` | Generate id + 6-digit OTP, insert challenge (10-minute expiry), send SMS, return the challenge response |
| `sendSms()` | POST `{to:"+256…", message}` to `STAFF_SMS_WEBHOOK_URL` (bearer from `STAFF_SMS_WEBHOOK_TOKEN`). **No webhook:** in echo mode (local stack, or `STAFF_OTP_ECHO=true`) do nothing, because the OTP is returned to the caller; otherwise **throw 503 `sms_not_configured`** (fail closed). **Never log the message** |
| `mintSession(authUserId)` | `admin.auth.admin.generateLink({type:'magiclink', email})` then `anonAuth().auth.verifyOtp({type:'magiclink', token_hash})` (the same pattern as the existing `/auth/otp/verify`) |
| `lockAuthPassword(authUserId)` | `admin.auth.admin.updateUserById(id, {password: <random 32 bytes>})` |
| `audit()` | Insert into `audit_log` with `table_name: 'staff_access'`; log (don't throw) on failure |

**AC:** T-AUTO-1 … T-AUTO-3 pass; code and OTP hashes are never equal across different challenge ids; `sendSms` fails closed with echo off (T-SEC-4).

### Phase 3: Sign-up (F1, F4)

`POST /staff/signup/start` (details in the API reference):

1. Throttle `code-ip` (30 / 15 min / IP).
2. Validate: code present, name 2–80 chars, email regex, phone via `normalizePhone`, password policy (≥ 8, a letter and a digit, ≠ email).
3. Decide the role:
   - If `isMasterCode(code)`: surface must be `admin`, else 403 `wrong_surface`; role = `admin`.
   - Else find an **open invite** by hash (`kind='invite'`, not consumed, not revoked, not expired). Not found → 400 `invalid_code` (one vague message for every reason). Role must be allowed on the surface, else 403 `wrong_surface`. If the code has `invitee_phone`, the entered phone must equal it, else 400 `phone_mismatch`.
4. Reject if the phone is already on any profile (409 `phone_in_use`) or the email already has an auth user (409 `account_exists`).
5. Start a `signup` challenge. Payload = `{fullName, email, role, passwordHash}`. The **password is hashed here**; the plain password is never stored.

`completeSignup` (called from OTP verify):

1. If the challenge has a code: **claim it atomically**: `update staff_access_codes set consumed_at = now() where id = :id and consumed_at is null and revoked_at is null and expires_at > now() returning id, role`. No row → 400 `invalid_code`. Use the role returned by the claim.
2. `admin.auth.admin.createUser({email, password: <random secret>, email_confirm: true, user_metadata:{full_name, phone}})`. The existing `handle_new_user` trigger creates the profile (and sets phone).
3. Update that profile: `full_name`, `phone`, `role`, `status='active'` (service role bypasses `guard_profile_privileges`).
4. Upsert `staff_credentials`. If role is `technician`, upsert `technician_profiles(user_id, display_name)`.
5. Set `consumed_by` on the code; write audit `staff_signup`.
6. **On any failure after step 1:** delete the auth user (cascades the profile) **and un-consume the code**, then return a 500 `signup_failed`.

**AC:** T-AUTO-2, T-AUTO-4, T-AUTO-5. A code redeemed concurrently by two requests creates exactly one account (T-AUTO-12).

### Phase 4: Sign-in with 2FA (F5)

`POST /staff/login`:

1. Throttle `login-ip` (40 / 15 min) and `login-email` (8 / 15 min).
2. Find the profile by email through `staff_find_auth_user`. **Unknown email:** compute a dummy `hashPassword` then return 401 `invalid_credentials` (same message and similar timing).
3. Verify the password:
   - **Has a `staff_credentials` row:** `verifyPassword`.
   - **No row (legacy account):** `anonAuth().auth.signInWithPassword`. On success: revoke that session (`admin.auth.admin.signOut(access_token)`, ignore errors), save a credentials row from the entered password, then `lockAuthPassword`. This migrates the account.
4. Then check, in this order: status `active` (403 `deactivated`), role allowed on the surface (403 `wrong_surface`), phone present (409 `no_phone`).
5. Start a `login` challenge. **Return no tokens.**

**AC:** T-AUTO-6 (no session before OTP; direct Supabase password grant fails afterwards); T-AUTO-7 (wrong app refused).

### Phase 5: Recovery (F2, F7)

`POST /staff/recover/start`:

1. Throttle `code-ip` and `recover-email` (6 / 15 min).
2. Validate email and the **new password** (hash it now).
3. Find the profile by email; none → the same generic 400 `invalid_code` mismatch message.
4. **Master code:** surface must be `admin`; the profile must be role `admin`.
   **Recovery code:** find an open code of kind `recovery` whose `target_profile_id` equals the profile; the profile must be `active` (403 `deactivated` otherwise); role must be allowed on the surface.
5. The profile must have a phone (409 `no_phone`). Start a `recover` challenge to **the phone already on file**, never one supplied by the caller.

`completeRecovery`:

1. If the challenge has a code, claim it atomically (as in Phase 3) and set `consumed_by`.
2. **Master path only:** set the profile to `role='admin'`, `status='active'`, clear `deactivated_at/by` (this is the "reinstate in position").
3. Save the new credentials hash; `lockAuthPassword`; audit `staff_recovered`.

**AC:** T-AUTO-8, T-AUTO-9. A used recovery code cannot be reused. A recovery code for person A is useless with person B's email.

### Phase 6: OTP verify and resend

`POST /staff/otp/verify`: throttle `otp-ip` (40 / 15 min); load challenge (must exist and not be consumed; vague error otherwise); reject expired (and mark consumed); reject `attempts >= 5` (429); compare hashes with `safeEqual`, **increment `attempts` on a miss**; **claim the challenge atomically** (`consumed_at is null`) before completing; dispatch by `purpose`; for `login` write audit `staff_login`; re-check status `active`; mint the session and return tokens + user.

`POST /staff/otp/resend`: reject expired; reject if `last_sent_at` is under 60 s ago (429 `otp_throttled`); new OTP hash, `attempts = 0`, new `last_sent_at`, extend expiry; send.

**AC:** T-AUTO-2 (wrong OTP rejected), T-MAN-OTP-* (resend countdown), T-SEC-2 (5 wrong tries lock the challenge).

### Phase 7: Owner routes (F3, F6, F8)

All require `session(c)` and `profile.role === 'admin'` (403 `forbidden` otherwise).

- `GET /staff/members`: non-customer profiles with masked phone, role, status.
- `GET /staff/codes`: last 100, with status derived (`revoked` > `used` > `expired` > `active`). **Never return the hash or plain code.**
- `POST /staff/codes`: invite (role must be in `manager, customer_relations, sales_operator, technician, laundry_operator`; optional name ≤ 80, optional valid phone, expiry default 168 h, max 720 h) or recovery (target must exist, not be `customer`, **not `admin`**, and be `active`; expiry default 24 h, max 72 h). Return the plain code **once**, with `201`. Audit it.
- `DELETE /staff/codes/:id`: set `revoked_at` only where unconsumed and unrevoked; else 404 `code_not_found`. Audit it.

**AC:** T-AUTO-4 (plain code never listed), T-AUTO-10 (non-owner 403), T-MAN-TEAM-*.

### Phase 8: Close the bypasses

In `index.ts`:
- `/auth/login`: after a successful password check and active check, if `profile.role !== 'customer'` return 403 `staff_sign_in`.
- `/auth/otp/verify`: same guard after the active check, before minting a session.

**AC:** T-AUTO-11. Existing customer tests in `api-contract.test.mjs` still pass.

### Phase 9: admin-web

See §6 for screen specs. Files:

- `src/lib/staff-api.ts`: typed client for every route. Public calls send the anon key as `apikey` and bearer; owner calls send the session token. Throws `StaffApiError(message, code, status)`.
- `src/lib/auth.ts`: remove password `signIn`; add `completeSignIn({accessToken, refreshToken})` which calls `supabase.auth.setSession`, then `restoreSession()` to derive the console role from the DB. Add `team` to the owner-only pages in `canViewPage` (operations role must not see it).
- `src/components/Login.tsx`: views `signin | signup | recover | otp`.
- `src/pages/Team.tsx`: owner-only page. Register `team` in `types.ts` (`PageId`), `App.tsx` (pages list, title, render with an owner-only guard), `Sidebar.tsx` (People group, icon `shield`). Add `shield` and `copy` icons.
- `src/styles/theme.css`: styles for `.auth-links`, `.auth-link`, `.auth-note`, `.otp-input`, `.code-input`, `.team-grid`, `.cell-person`, `.code-reveal*`.
- `tests/admin-smoke.spec.ts`: after submitting credentials, read the dev OTP from `[data-testid="debug-otp"]`, fill `#admin-otp`, submit.

**AC:** `npm run typecheck` and `npm run build` pass; T-MAN-ADMIN-* pass.

### Phase 10: erp-app

See §6 for screen specs. Files:

- `src/lib/staff-api.ts`: same contract, surface `erp`, base URL from `env.supabaseUrl`.
- `src/store/auth.tsx`: replace `signIn` with `beginSignIn`, `beginSignUp`, `beginRecovery`, `verifyOtp`, `resendOtp`, `cancelChallenge`, plus `challenge` state. `verifyOtp` installs the tokens with `supabase.auth.setSession`; the existing `onAuthStateChange` listener then flips status to `signedIn`. **Do not clear `challenge` after success** (it causes the verify screen to redirect for one frame); clear it in `signOut`.
- `src/components/auth/auth-shell.tsx`, `src/components/ui/password-field.tsx`: shared pieces.
- `src/components/ui/text-field.tsx`: add `maxLength`, `autoCapitalize: 'characters'`, and `autoComplete` values `new-password | name | tel | one-time-code`.
- Screens in `src/app/(auth)/`: `sign-in.tsx` (rewrite), `sign-up.tsx`, `recover.tsx`, `verify.tsx`. No change to `(auth)/_layout.tsx`: every file in the group is a screen.

**AC:** `npx tsc --noEmit` and `npx expo lint` pass; T-MAN-ERP-* pass on a device or emulator.

### Phase 11: Tests and docs

- Keep `backend/tests/staff-access.test.mjs` passing. It uses throwaway accounts only.
- Update `README.md` to link `Auth.md`.

## 5. Algorithms worth copying exactly

**Atomic claim (never read-then-write):**

```ts
const nowIso = new Date().toISOString();
const { data: claimed } = await admin
  .from('staff_access_codes')
  .update({ consumed_at: nowIso })
  .eq('id', codeId)
  .is('consumed_at', null)
  .is('revoked_at', null)
  .gt('expires_at', nowIso)
  .select('id, role')
  .maybeSingle();
if (!claimed) throw invalidCode();   // someone else used it, or it expired/was revoked
```

**Rollback after a failed sign-up:**

```ts
try { /* update profile, credentials, technician row … */ }
catch (e) {
  await admin.auth.admin.deleteUser(authUserId);                          // cascades profile
  await admin.from('staff_access_codes')
    .update({ consumed_at: null, consumed_by: null }).eq('id', codeId);   // give the code back
  throw signupFailed();
}
```

**Constant-time comparison:** compare equal-length hex digests with an XOR accumulator loop; never `===` on secrets.

## 6. Screen specifications

### 6.1 admin-web `Login` (one component, four views)

| View | Fields | Primary button | Links |
|---|---|---|---|
| **Sign in** | Work email, Password (show/hide) | Continue | "Create an account with a code", "Forgot your password?" |
| **Create account** | Access code, Full name, Work email, Phone (auto-formats `0772 123 456`), Password, Confirm password | Send verification code | Back to sign in |
| **Recover** | Recovery or master code, Work email, New password, Confirm | Send verification code | Back to sign in |
| **Enter your code** | 6-digit code (numeric, `autocomplete="one-time-code"`, large centred) | Sign in / Create account / Reset password (matches purpose); disabled until 6 digits | Resend code (disabled with "in Ns" countdown), Start over |

Behaviour:
- Client-side checks before calling: passwords match; phone valid (D25).
- Show server messages verbatim in a `role="alert"` box.
- If the challenge contains `debugCode`, show a notice with `data-testid="debug-otp"` containing the code in a `<strong>`. **Never render this when `debugCode` is absent.**
- After a wrong OTP, clear the field and keep the challenge so the user can retry (up to 5 times).
- "Start over" returns to the form for the same purpose and discards the challenge.
- On success call `completeSignIn`; if it returns an error (role not allowed on the console) show it.
- Keep the seeded-accounts helper visible only when `import.meta.env.DEV`.

### 6.2 admin-web `Team access` (owner only)

Layout: header, then a two-column grid (stacks under 1100 px), then a full-width table.

- **Issue an access code** card: Role select (5 invite roles, hint shows where it can be used), Person's name (optional), Their phone (optional, with the explanatory hint about locking), Valid for (24 h / 3 days / 7 days / 30 days), submit "Create access code". Validate the phone client-side.
- **Team** card: table of staff (name with avatar, role, masked phone, status chip). **Recovery code** button only for non-owner, active members.
- **Issued codes** table: masked code (`••••-••••-ABCD`), type (Sign-up / Recovery), for whom, role, expiry, status chip (Active green, Used blue, Revoked red, Expired grey), **Revoke** on active ones. Subtitle shows the count of unused codes.
- **Reveal modal** after issuing: the code in large monospace, **Copy code**, **Copy message** (a ready-to-send text including where to use it and the expiry), a note that it is shown only once, **Done**.
- Non-owners who reach `#/team` see a restricted-access card, and the sidebar item is hidden for them.

### 6.3 erp-app screens

All use `AuthShell` (green background, logo, white card). Inputs use `TextField` / `PasswordField`.

| Screen | Route | Fields | Button | Footer links |
|---|---|---|---|---|
| Sign in | `/sign-in` | Work email, Password | Continue | "New here? Create an account with a code", "Forgot your password?" |
| Create account | `/sign-up` | Access code (auto-uppercase), Full name, Work email, Phone (formatted), Password, Confirm | Send verification code | "Already have an account? Sign in" |
| Recover | `/recover` | Recovery code, Work email, New password, Confirm | Send verification code | "Back to sign in" |
| Verify | `/verify` | 6-digit code (`number-pad`, `maxLength` = `otpLength`) | Sign in / Create account / Reset password; plus a ghost **Resend** button with countdown | "Start over" |

Behaviour:
- After step one succeeds, `router.push('/verify')`. If `/verify` is opened with no pending challenge, `<Redirect href="/sign-in" />`. Call all hooks **before** that early return.
- Dev-only yellow note shows `debugCode` when present.
- "Start over" clears the challenge and returns to the originating screen.
- After a correct OTP the session lands and the root navigator (`Stack.Protected`) swaps to the app. No manual navigation.
- Sign-in keeps the 20-second timeout race so the button never spins forever.
- Keep screens thin: no business logic beyond validation and calling the store.

## 7. Common pitfalls

| Pitfall | Do this instead |
|---|---|
| Returning a session from `/staff/login` | Return only a challenge. Sessions come from `/staff/otp/verify`. |
| Leaving the Supabase password equal to the user's | Always `lockAuthPassword` after saving credentials (sign-up, recovery, legacy migration). |
| Read-then-write when redeeming a code | Use the atomic `update … where consumed_at is null … returning`. |
| Different error messages for "no such email" vs "wrong code" | One vague message; also equalise timing. |
| Letting the caller supply the OTP destination | Always use the phone on the profile (recovery/login) or the one validated at sign-up. |
| Clearing `challenge` right after `setSession` in the ERP | Causes a redirect flash; clear on sign-out. |
| Calling hooks after an early `return <Redirect/>` | Hooks first, then conditional returns. |
| Using the master code on the staff app | Refuse with `wrong_surface`. |
| Using `localStorage` for codes/OTP | Never persist secrets client-side; keep the challenge in memory only. |
| Forgetting `apikey` header on public calls | Gateway rejects the request; send both `apikey` and `Authorization: Bearer <anon>`. |
| Adding a default/test OTP | Not allowed. Dev uses echo mode only. |
| Editing an applied migration | Add a new one. |

## 8. Verification commands

```bash
# backend
cd backend && supabase start && supabase db reset
supabase functions serve api --env-file supabase/.env.local
ADMIN_MASTER_CODE=<value> npm test

# admin dashboard
cd admin-web && npm install && npm run typecheck && npm run build
npx playwright test            # needs the local stack and seed

# staff app
cd erp-app && npm install && npx tsc --noEmit && npx expo lint
npx expo start                 # restart once so typed routes regenerate
```

Manual checks are in the [Test Plan](Auth_Test_Plan.md).

## 9. Adjustment checklist (known items to confirm or fix)

Work through these on path A. Each is something the reference implementation intentionally leaves for you to confirm.

| # | Item | What to do |
|---|---|---|
| 1 | **Gateway JWT check** | Public `/staff/*` calls send the anon key as bearer. If your project uses new-style publishable keys (not JWTs) and the function has JWT verification on, calls will 401 at the gateway. Check how `client-app` calls `/auth/login` and match it, or set `verify_jwt = false` for the `api` function in `config.toml`. |
| 2 | **Type errors** | The code was only type-checked against stubs. Fix any real-type errors (`Context`, Supabase row types, expo-router typed routes). |
| 3 | **`generateLink` / `verifyOtp` settings** | Session minting reuses the magic-link exchange the customer OTP already uses. Confirm it works with the project's email settings. |
| 4 | **Phone uniqueness** | `profiles.phone` is unique. A customer already using a number blocks staff sign-up with that number. Decide the policy (see Operations). |
| 5 | **Existing sessions** | Staff already signed in keep their refresh tokens and bypass 2FA until those expire. At rollout, sign them all out (SQL in the Runbook). |
| 6 | **Recovery does not end other sessions** | Optional hardening; see Security §6. |
| 7 | **Challenge cleanup** | Expired challenges stay in the table. Add a scheduled cleanup if volume grows. |
| 8 | **Throttle key behind proxies** | Local requests share one `unknown` IP bucket. Confirm `x-forwarded-for` is set in production. |
| 9 | **SMS adapter** | Build the webhook receiver for the chosen provider (Runbook §4). Until then a hosted project fails closed by design unless you opt in to echo with `STAFF_OTP_ECHO=true` for testing (never in production). |
| 10 | **Deployed copy of seeded passwords** | Don't leave `gabfix2026` accounts in production. |

## 10. File inventory

**New:** `backend/supabase/migrations/20261201090000_staff_access_codes.sql`, `backend/supabase/functions/api/staff-access.ts`, `backend/tests/staff-access.test.mjs`, `admin-web/src/lib/staff-api.ts`, `admin-web/src/pages/Team.tsx`, `erp-app/src/lib/staff-api.ts`, `erp-app/src/components/auth/auth-shell.tsx`, `erp-app/src/components/ui/password-field.tsx`, `erp-app/src/app/(auth)/{sign-up,recover,verify}.tsx`.

**Changed:** `backend/supabase/functions/api/index.ts`, `admin-web/src/{App.tsx,types.ts}`, `admin-web/src/components/{Login,Sidebar,Icon}.tsx`, `admin-web/src/lib/auth.ts`, `admin-web/src/styles/theme.css`, `admin-web/tests/admin-smoke.spec.ts`, `erp-app/src/store/auth.tsx`, `erp-app/src/app/(auth)/sign-in.tsx`, `erp-app/src/components/ui/text-field.tsx`, `README.md`.

## 11. Definition of done

- [ ] Migration applies from scratch; auth tables unreadable by `anon`/`authenticated`.
- [ ] All automated tests pass, including the existing `api-contract.test.mjs` (on a fresh `db reset`).
- [ ] All manual cases in the Test Plan pass on admin-web and erp-app.
- [ ] `npm run typecheck`, `npm run build` (admin-web), `npx tsc --noEmit`, `npx expo lint` (erp-app) are clean.
- [ ] No OTP, code, password or master code appears in any log, response (outside echo mode) or client storage.
- [ ] Echo mode is **off** whenever `STAFF_SMS_WEBHOOK_URL` is set, and on a non-local project with neither the webhook nor `STAFF_OTP_ECHO=true` sign-in fails closed with `sms_not_configured` (T-SEC-4).
- [ ] Adjustment checklist (§9) reviewed and each item resolved or recorded as accepted.
- [ ] Runbook rollout steps rehearsed on a staging project.
