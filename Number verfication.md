# Number Verification: Implementation Guide

**Applies to:** `client-app` (customers), `erp-app` (technicians and staff), `admin-web`, `backend` (Supabase + the `api` edge function)
**Status:** Proposed design, based on the code in `gabfix-eco-main` as of 2026-12-11
**Related docs:** `Auth/Auth.md` (staff access), `SMS.md`, `SMS_Implementation_Plan.md`, `Auth_Google_Client.md`

---

## 0. The idea in one page

Gabfix deals with **two different kinds of phone number**. They must never be mixed up.

| | **Account number** | **Payment number** |
|---|---|---|
| What it is | The one number that identifies the owner of the account | A Mobile Money line (MTN or Airtel) used to pay |
| How many | **One** per account | **As many as the user wants** |
| Verified? | **Yes, always**, by SMS code | **No**, never asked |
| Used for | Recovering the account (OTP when credentials are forgotten), SMS sign-in, security alerts, booking contact | Receiving the Mobile Money prompt when paying |
| Where it lives | `profiles.phone` + new `profiles.phone_verified_at` | `saved_wallet_numbers` (already exists) |
| Can it send a recovery OTP? | Only once verified | **Never** |

Three rules sit on top of that table:

1. **A number that has not been verified can never receive a recovery code or a sign-in code.** Typing a number in is not proof of owning it.
2. **Every account must verify an account number, however it was created.** That includes Google sign-in, password sign-up, and old accounts made before this feature existed.
3. **A payment number can never become an account number by accident.** The two lists are separate and nothing reads one in place of the other.

The same rules apply to the customer app and the technician app. Technicians already verify their number at sign-up (see §2.3), so most of their work is tightening and adding the missing flag.

---

## 1. Requirements

| ID | Requirement |
|---|---|
| N1 | A phone number attached to an account must be **verified as the owner's** before it counts. |
| N2 | A verified account number is the destination for the **recovery OTP** when the user forgets their credentials. |
| N3 | A user can add **any number of payment numbers** (MTN or Airtel) with **no verification**. |
| N4 | **Google sign-in users** must be sent to a screen to enter and verify a phone number. |
| N5 | The same behaviour applies to **all apps**: client app and technician app (plus the admin console where it shows or manages numbers). |

---

## 2. What the code does today

I read the backend functions, migrations and both apps. Here is what is already in place, and what is missing.

### 2.1 Already built (reuse it)

| Piece | Where | Notes |
|---|---|---|
| SMS sender (Zavu) with daily cap and ledger | `backend/supabase/functions/api/sms.ts` | `deliverCode()`, `sms_events` table |
| OTP table, hashed codes, attempts, expiry | `phone_otp_codes` (`20261125140000_auth_otp.sql`) | Keyed by phone only; no purpose |
| Phone-add endpoints for signed-in customers | `customer-phone.ts`: `POST /me/phone/request`, `POST /me/phone/verify` | Blocks if the profile already has any phone |
| SMS sign-in | `POST /auth/otp/request`, `POST /auth/otp/verify` (`index.ts`, re-registered in `customer-phone.ts`) | Sends to any phone on an account |
| Throttling | `throttle()` in `staff-access.ts` | IP and per-number buckets |
| "Add phone" screen | `client-app/src/app/add-phone.tsx` | Has a **Not now** button |
| Google `needsPhone` flag | `/auth/google/exchange` returns `needsPhone: !profile.phone`; used by `use-google-sign-in.ts` and `auth/google-callback.tsx` | Only the Google route returns it |
| Payment numbers | `saved_wallet_numbers` table, `GET/POST/DELETE /wallet/numbers`, `client-app/src/store/payment-methods.ts`, `components/wallet/add-method-sheet.tsx` | Already unverified and per-user; matches N3 |
| Staff phone OTP challenge | `staff-access.ts` (`startChallenge`, `/staff/otp/verify`, `/staff/otp/resend`) | Staff phone is confirmed before the profile is created |

### 2.2 Gaps and bugs this guide fixes

**Release blockers (fix first, §10 Phase 0):**

| # | Finding | Evidence | Why it matters |
|---|---|---|---|
| B1 | `debugAllowed()` always returns `true`. In that mode the API echoes the OTP in the response, accepts the default code `1234` for **any** number, and the staff flow skips sending the SMS. | `sms.ts` (`debugAllowed`), `index.ts` (`OTP_DEFAULT_CODE`), `staff-access.ts` (`deliverOtp`) | Anyone can sign in to any customer account with `phone + 1234`. Staff 2FA is also bypassed. Verification means nothing until this is reverted. |
| B2 | A signed-in user can change their own `profiles.phone` directly through the database API. The RLS policy `profiles update own` has no column limit, and `guard_profile_privileges` only protects `role` and `status`. | `20261123120200_portal_rls.sql`, `20261123120000_portal_core.sql` | They could set any number without going through verification. |
| B3 | `sms_events.purpose` has a CHECK constraint listing six purposes. New purposes would fail the insert, and `record()` swallows the error. | `20261207130000_sms_events.sql`, `sms.ts` (`record`) | The cost ledger and the daily SMS cap would silently stop counting. |

**Functional gaps:**

| # | Finding | Evidence |
|---|---|---|
| G1 | There is **no "verified" flag**. The app treats "has a phone" as "verified" (`book()` checks `session.user.phone`). | `client-app/src/app/service/[slug].tsx` |
| G2 | `/auth/register` writes the typed phone to the profile **before any verification**. The number can then be used for SMS sign-in. | `index.ts` (`/auth/register`, `handle_new_user` trigger) |
| G3 | `/me/phone/request` and `/me/phone/verify` return `phone_already_set` when the profile has any phone, so a password user whose number was saved at sign-up has **no way to verify it**. | `customer-phone.ts` |
| G4 | **Number squatting:** `profiles.phone` is `unique`, and an unverified claim blocks the real owner (`account_exists` / `phone_in_use`). | `portal_core.sql`, `/auth/register` |
| G5 | **Forgot password is a mock.** `verifyCode` compares against `'0000'`, and `savePassword` is a `setTimeout`. There is no backend endpoint that resets a customer password. | `client-app/src/app/forgot-password.tsx` |
| G6 | OTP rows are keyed by phone only. A code issued for one purpose (verify a number) can be used for another (sign in). | `phone_otp_codes`, `checkPhoneOtp` |
| G7 | Customer OTP is **4 digits** and hard-coded as `4` in `add-phone.tsx`, `otp.tsx` and `forgot-password.tsx`. Staff OTP is 6 digits. | Client screens, `OTP_CODE_LENGTH` |
| G8 | Only the Google route tells the app a phone is missing. Password and SMS sign-ins do not. | `index.ts` |
| G9 | Profile edit lets the user type a different phone and says it is "saved on this device". It never reaches the server, and it implies a change that is not real. | `client-app/src/app/profile/edit.tsx` |
| G10 | `profiles` also holds **offline customers** (`auth_user_id is null`: walk-ins and staff-created bookings) with a phone number. They block real sign-up with that number. | `portal_core.sql` comment on `profiles` |
| G11 | Backend accepts a 6-character password; the app requires 8. | `/auth/register` vs `sign-up.tsx` |

### 2.3 Technician app (erp-app) today

Staff sign-up and recovery already confirm the phone with a 6-digit OTP before access is granted (`/staff/signup/start` → `/staff/otp/verify`), and the profile phone is written only after that (`staff-access.ts`, the `profile_update` step). So technicians' numbers are **effectively verified**, but nothing records it. Gaps: no `phone_verified_at`, `no_phone` is a dead end ("Contact support"), the OTP echo bug (B1) applies, and nothing stops a staff user changing the number through the database (B2).

---

## 3. Design decisions

| # | Decision | Reason |
|---|---|---|
| D1 | Add `profiles.phone_verified_at timestamptz`. `null` means unverified. | One explicit source of truth. Stops G1. |
| D2 | `profiles.phone` stays, but is only unique **among verified numbers** (partial unique index). | Ends squatting (G4) without a data migration. |
| D3 | **Verified claim wins.** When someone verifies a number, any other profile holding the same number unverified has it cleared. | The person who can receive the SMS is the owner. |
| D4 | Every OTP row records a **purpose** and, where known, a **profile id**. A code only works for the purpose it was issued for. | Fixes G6. |
| D5 | One endpoint family, `/me/phone/*`, verifies the account number for **everyone**: Google, password and old accounts. | One path to test and secure. |
| D6 | New password sign-ups are **signed in right after registering** and land on the verify screen. They no longer go through the SMS sign-in screen to prove the number. | Same path as Google users (D5). |
| D7 | The client shows a **non-skippable** "Verify your number" screen while `phoneVerified` is false. The server also refuses cost-bearing actions (bookings, payments) until verified. | The app gate can be bypassed; the server gate cannot. |
| D8 | Changing a **verified** number needs proof of the current number (OTP to it) **and** an OTP to the new one. | A stolen session alone cannot hijack recovery. |
| D9 | Recovery and SMS sign-in only ever send to `phone_verified_at is not null`. | The core rule. |
| D10 | Payment numbers are **never** verified, never read for recovery, never written to `profiles`. | The user's explicit requirement. Rate limits protect the person who receives the prompt (§8). |
| D11 | OTP length becomes **6 digits**, and the apps read the length from the API. | 4 digits with 5 tries is 1 in 2,000 per code. The apps already hard-code `4`, so make it dynamic. |
| D12 | Legacy accounts get a **grace period** controlled by a server setting, then are gated. | Avoids locking out existing customers on day one. |

---

## 4. Data model

One migration: `backend/supabase/migrations/20261211120000_phone_verification.sql`.

```sql
-- 1. Verified flag ---------------------------------------------------------
alter table public.profiles
  add column phone_verified_at timestamptz;

alter table public.profiles
  add constraint profiles_verified_needs_phone
  check (phone_verified_at is null or phone is not null);

-- 2. Uniqueness only for verified numbers (D2) -----------------------------
-- The default name for `phone text unique` is profiles_phone_key. Confirm with
--   select conname from pg_constraint where conrelid = 'public.profiles'::regclass;
alter table public.profiles drop constraint profiles_phone_key;

create unique index profiles_phone_verified_uidx
  on public.profiles (phone) where phone_verified_at is not null;
create index profiles_phone_idx on public.profiles (phone);

-- 3. Backfill ----------------------------------------------------------------
-- Staff proved their number through the sign-up OTP challenge.
update public.profiles
   set phone_verified_at = coalesce(created_at, now())
 where phone is not null
   and role <> 'customer'
   and auth_user_id is not null;
-- Customers stay unverified on purpose: nothing recorded that they proved it.

-- 4. Protect the columns from direct writes (fixes B2) -----------------------
create or replace function public.guard_profile_phone()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return new;          -- service role (the API) and SQL editor
  end if;
  if new.phone is distinct from old.phone
     or new.phone_verified_at is distinct from old.phone_verified_at then
    raise exception 'phone can only be changed through the verification API'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_phone
  before update on public.profiles
  for each row execute function public.guard_profile_phone();

-- 5. OTP codes know what they are for (D4) -----------------------------------
alter table public.phone_otp_codes
  add column purpose text not null default 'login'
    check (purpose in ('login', 'verify_phone', 'change_phone_proof', 'recover')),
  add column profile_id uuid references public.profiles (id) on delete cascade;

create index phone_otp_codes_purpose_idx
  on public.phone_otp_codes (phone, purpose, created_at desc);

-- 6. Short-lived single-use tickets (password reset, phone-change proof) -----
create table public.auth_tickets (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('password_reset', 'phone_change')),
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);
alter table public.auth_tickets enable row level security;
revoke all on public.auth_tickets from public, anon, authenticated;
grant select, insert, update, delete on public.auth_tickets to service_role;

-- 7. Audit trail for number changes --------------------------------------------
create table public.phone_events (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  event       text not null check (event in
                ('verified', 'changed', 'cleared', 'recovery_requested', 'recovery_completed')),
  phone_last4 text check (phone_last4 ~ '^[0-9]{4}$'),
  created_at  timestamptz not null default now()
);
alter table public.phone_events enable row level security;
revoke all on public.phone_events from public, anon, authenticated;
grant select, insert on public.phone_events to service_role;

-- 8. Let the SMS ledger record the new purposes (fixes B3) ---------------------
alter table public.sms_events drop constraint sms_events_purpose_check;
alter table public.sms_events add constraint sms_events_purpose_check check (purpose in (
  'customer_otp', 'customer_phone', 'staff_login', 'staff_signup', 'staff_recover', 'staff_resend',
  'customer_phone_verify', 'customer_phone_change', 'customer_recover', 'customer_security_notice',
  'staff_phone_setup'
));

-- 9. Atomic "this person owns this number" (D3) --------------------------------
create or replace function public.claim_verified_phone(p_profile uuid, p_phone text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Unverified claims by others lose. A verified holder makes the next update
  -- fail on the unique index (23505); the API turns that into phone_in_use.
  update public.profiles
     set phone = null
   where phone = p_phone and id <> p_profile and phone_verified_at is null
     and auth_user_id is not null;

  update public.profiles
     set phone = p_phone, phone_verified_at = now()
   where id = p_profile;
end;
$$;

revoke all on function public.claim_verified_phone(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_verified_phone(uuid, text) to service_role;
```

Notes:

- The `handle_new_user` trigger can keep copying `phone` from the sign-up metadata. It never sets `phone_verified_at`, so a typed number stays unverified.
- Offline profiles (`auth_user_id is null`, G10) are **not** cleared by `claim_verified_phone`, because they hold booking history. See Open question Q1.
- `sms_events` and `phone_otp_codes` already reject all client access; keep it that way.

---

## 5. Backend API

All new code goes in `customer-phone.ts` (customer routes) and small edits in `index.ts` and `staff-access.ts`. Responses use the existing `fail(c, status, code, message)` shape.

### 5.1 Shared helpers

Replace the single-purpose `checkPhoneOtp` with purpose-aware helpers.

```ts
type OtpPurpose = 'login' | 'verify_phone' | 'change_phone_proof' | 'recover';

// Issue: one live code per (phone, purpose). Older unconsumed ones are retired.
async function issueOtp(a: {
  phone: string; purpose: OtpPurpose; profileId: string | null;
  name: string | null; smsPurpose: SmsPurpose;
}): Promise<{ debugCode?: string }> {
  // 1. If a code for this phone+purpose was created < OTP_RESEND_SECONDS ago -> 429 otp_throttled
  // 2. Retire older unconsumed rows for the same phone+purpose (set consumed_at)
  // 3. code = random OTP_CODE_LENGTH digits (crypto.getRandomValues)
  // 4. insert { phone, purpose, profile_id, code_hash: otpHash(`${purpose}:${phone}`, code), expires_at }
  // 5. deliverCode(admin, { phone, name, code, purpose: a.smsPurpose })
  //    - on failure, delete the row and throw smsHttpError(error)
  // 6. return { debugCode } ONLY when debugAllowed() (never on a hosted project)
}

async function checkOtp(
  phone: string, purpose: OtpPurpose, code: string, profileId: string | null,
): Promise<{ valid: true; id: string } | { error: string; code: string }> {
  // Same logic as today (expiry, attempts, hash compare), plus:
  //   .eq('purpose', purpose)
  //   and, when profileId is given, .eq('profile_id', profileId)
  // The hash input includes the purpose, so a code for one purpose never matches another.
  // No OTP_DEFAULT_CODE branch outside debugAllowed().
}
```

### 5.2 Endpoint summary

| Method and path | Auth | Purpose |
|---|---|---|
| `GET /me` | session | Now also returns `phoneVerified` and `phoneVerifyRequired` |
| `POST /me/phone/request` | session | Send a code to verify the **current unverified** number, a **new** number, or (with a proof ticket) a replacement for a verified number |
| `POST /me/phone/verify` | session | Check the code and mark the number verified |
| `POST /me/phone/proof/request` | session | Send a code to the **current verified** number (step 1 of a change) |
| `POST /me/phone/proof/verify` | session | Check it and return a short-lived `proofToken` |
| `POST /auth/recover/request` | public | Start password recovery by phone or email |
| `POST /auth/recover/verify` | public | Check the recovery code, return a single-use `resetToken` |
| `POST /auth/recover/reset` | public | Set the new password with the `resetToken` |
| `POST /auth/otp/request`, `/auth/otp/verify` | public | SMS sign-in, now **verified numbers only** |
| `GET/POST/DELETE /wallet/numbers` | session | **Unchanged**: payment numbers, no verification |

### 5.3 `POST /me/phone/request`

Replaces the current handler.

```
Body:    { phone: "0772123456", proofToken?: "..." }
200:     { ok: true, otpLength: 6, resendAfterSeconds: 60, debugCode?: "123456" }  // debugCode: local only
```

Rules, in order:

1. `normalizePhone(phone)` or `400 invalid_phone`.
2. Limits before anything is stored or sent (reuse `throttle`): `otp-req-ip` 20/hour, `otp-req-phone` 10/day, new `otp-req-profile` 5/hour.
3. If `profile.phone_verified_at` and `phone === profile.phone` → `409 already_verified`.
4. If `profile.phone_verified_at` and `phone !== profile.phone` → a valid `proofToken` of kind `phone_change` for this profile is required, otherwise `403 proof_required`.
5. If another profile holds `phone` **verified** → `409 phone_in_use` (same wording as today: "That phone is already on another Gabfix account. Sign in with it instead.").
6. Otherwise `issueOtp({ purpose: 'verify_phone', profileId: profile.id, smsPurpose: 'customer_phone_verify' })`.
7. **Do not** write to `profiles` yet. The number is only stored on success.

An unverified current number (from sign-up) can be re-verified or replaced freely, because nothing depends on it yet.

### 5.4 `POST /me/phone/verify`

```
Body:    { phone, code, proofToken? }
200:     { ok: true, phone: "0772123456", phoneVerified: true }
400:     invalid_code | code_expired      429: too_many_attempts
409:     phone_in_use | already_verified   403: proof_required
```

1. `checkOtp(phone, 'verify_phone', code, profile.id)`.
2. Re-run rules 3, 4 and 5 from §5.3 (state may have changed since the request).
3. Remember `oldPhone = profile.phone` if it was verified.
4. `admin.rpc('claim_verified_phone', { p_profile, p_phone })`. If it throws `23505`, return `409 phone_in_use`.
5. Consume the OTP row and the proof ticket. Insert a `phone_events` row (`verified`, or `changed` when `oldPhone` existed).
6. If `oldPhone` existed, send it a notice SMS (`customer_security_notice`): "Your Gabfix number was changed. If this wasn't you, contact support." A notice failure must not fail the request.
7. Return the new state. The app updates its stored user (`phone`, `phoneVerified: true`).

### 5.5 Proof of the current number (changing a verified number)

- `POST /me/phone/proof/request`: requires a verified number on the profile. `issueOtp({ purpose: 'change_phone_proof', phone: profile.phone, smsPurpose: 'customer_phone_change' })`.
- `POST /me/phone/proof/verify { code }`: `checkOtp(profile.phone, 'change_phone_proof', code, profile.id)`. On success create an `auth_tickets` row (`kind = 'phone_change'`, random 32-byte token, store only its hash, expires in 10 minutes) and return `{ proofToken }`.

### 5.6 Customer password recovery (replaces the mock)

```
POST /auth/recover/request   { identifier: "0772123456" | "name@mail.com" }
  -> always 200 { ok: true, otpLength: 6, resendAfterSeconds: 60 }

POST /auth/recover/verify    { identifier, code }
  -> 200 { resetToken }   |  400 invalid_code / code_expired  |  429 too_many_attempts

POST /auth/recover/reset     { resetToken, newPassword }
  -> 200 { ok: true }     |  400 weak_password / invalid_token
```

`request`:

1. Throttle by IP and by identifier (same style as `/auth/otp/request`).
2. Resolve the profile: by `phone` where `phone_verified_at is not null`, or by the auth email. Must be `status = 'active'` and `role = 'customer'`.
3. **Send only if the profile has a verified number.** Send to `profile.phone`, never to an address or number the caller typed.
4. Whatever happened, return the same `200`. Do not reveal whether the account exists, or the number on file. (Today `/auth/otp/request` already behaves this way outside debug mode; keep it.)
5. Insert `phone_events` (`recovery_requested`).

`verify`: re-resolve the profile, `checkOtp(profile.phone, 'recover', code, profile.id)`, then create an `auth_tickets` row (`password_reset`, 10 minutes, single use) and return the raw token once.

`reset`:

1. Look up the ticket by hash; it must be unconsumed and unexpired.
2. Enforce the same password rule as the app (8+ characters). Align `/auth/register` to 8 as well (G11).
3. `admin.auth.admin.updateUserById(profile.auth_user_id, { password })`.
4. Consume the ticket, then **sign out all devices** using the existing device-session mechanism (`20261206100000_device_sessions.sql`).
5. Insert `phone_events` (`recovery_completed`) and send a notice SMS to the verified number: "Your Gabfix password was changed."

**What if the person has no verified number?** They get the same `200` and no SMS. The app's "didn't get a code?" help text sends them to Gabfix Support through the existing support chat. Support can use the admin tool in §9.3 to reset the profile.

**Google-only accounts** have no password. Recovery for them is "Sign in with Google" or "Sign in with an SMS code" (the verified number). After signing in they can create a password from Security settings.

### 5.7 SMS sign-in uses verified numbers only

In `/auth/otp/request` and `/auth/otp/verify`:

```ts
.from('profiles')
.select(...)
.eq('phone', phone)
.not('phone_verified_at', 'is', null)   // new
.eq('status', 'active')
```

and use `purpose: 'login'`. Drop the "send to anything in debug mode" branch.

### 5.8 Phone + password sign-in with the new non-unique number

`/auth/login` looks up a profile by phone with `.maybeSingle()`. With unverified duplicates now possible, that call can error. Use this order:

1. Profiles where `phone = x` and `phone_verified_at is not null` (at most one).
2. Otherwise profiles where `phone = x` and unverified, **limit 3**.
3. Try `signInWithPassword` against each candidate's email; the first success wins. Keep the generic `invalid_credentials` reply.

### 5.9 Session payloads tell the app the number state

- Add `phone_verified_at` to `PROFILE_COLUMNS` in `index.ts` and `customer-phone.ts`.
- `authSession()` adds `user.phoneVerified: boolean` and the top-level `needsPhone: !phone_verified_at`. Every sign-in route (`/auth/login`, `/auth/google/exchange`, legacy `/auth/google`, `/auth/otp/verify`, `/auth/refresh`) now returns it, not just Google. This closes G8.
- `GET /me` returns `phoneVerified` and `phoneVerifyRequired` (see §5.10).

### 5.10 Server-side gate (D7, D12)

Setting (function secrets): `PHONE_VERIFY_ENFORCE` = `off` | `soft` | `hard`, and `PHONE_VERIFY_GRACE_UNTIL` = ISO date for accounts created before the rollout.

```ts
const phoneVerifyRequired = (p: Profile) =>
  p.role === 'customer' && !p.phone_verified_at && enforcementActive(p);
// enforcementActive: mode 'hard' => true
//                    mode 'soft' => account created after rollout date, or grace date passed
```

Add a guard that returns `403 phone_verification_required` and call it at the top of: `POST /bookings`, `POST /bookings/:id/payments/intents`, `POST /bookings/:id/payments`, quote requests, and referral or promo redemption. Allow `/me`, `/me/phone/*`, `/auth/*`, `/wallet/*`, support chat and account deletion.

Staff and admin roles are not gated by this (they are verified at sign-up, §7).

### 5.11 Payment numbers: what must not change

`/wallet/numbers` stays as it is, with these guardrails (D10):

- No OTP, no `phone_verified_at`, no link to `profiles.phone`.
- Cap saved numbers per user, for example 10 (`409 wallet_limit`).
- Rate-limit prompts sent to one number across all users (see §8, item 6).
- Recovery and SMS sign-in code must never query `saved_wallet_numbers`. Add a test for that (§11, T-P3).

### 5.12 Config changes

| Setting | Change |
|---|---|
| `debugAllowed()` in `sms.ts` | **Revert to real gating** (B1): true only on a local stack, or when `OTP_DEBUG=true` **and** Zavu is not configured. Never true on a hosted project with Zavu keys. |
| `OTP_DEFAULT_CODE` | Remove from hosted environments. It must be empty unless `debugAllowed()`. |
| `OTP_CODE_LENGTH` | `4` → `6` |
| `OTP_PEPPER` | Set a dedicated secret (today it falls back to the service role key) |
| `staff-access.ts` `deliverOtp` | Echo only when `debugAllowed()` is true (it already calls it; B1's fix repairs this) |

---

## 6. Customer app flows (`client-app`)

### 6.1 Sign up with a password

```
Sign-up form (name, phone, password, ...)
  -> POST /auth/register                (account made, number UNVERIFIED)
  -> POST /auth/login {phone, password} (the app already has the password)
  -> startSession(...)
  -> router.replace('/add-phone?from=signup')   // phone prefilled, code auto-requested
  -> enter code -> POST /me/phone/verify -> phoneVerified = true -> /home
```

Change in `sign-up.tsx`: after `register()`, call `login()` and `startSession()`, then go to the verify screen. Remove the `requestOtp()` call and the push to `/otp`. `/otp` stays as the **SMS sign-in** screen only.

### 6.2 Sign in with Google (N4)

```
Google OAuth -> POST /auth/google/exchange
  -> response has needsPhone = !phone_verified_at
  -> needsPhone ? /add-phone?from=google : /welcome-back
```

The route is already wired in `use-google-sign-in.ts` and `auth/google-callback.tsx`. What changes: `add-phone` becomes mandatory (§6.3), and the guard in §6.4 catches the case where the user force-quits the app and reopens it.

### 6.3 The verify screen (`src/app/add-phone.tsx`)

Keep the file and route (other screens link to it). Changes:

| Change | Detail |
|---|---|
| Remove **Not now** | The screen is a gate. Offer **Sign out** instead. |
| Prefill | If the profile has an unverified number (sign-up), prefill it and let the user edit. |
| Dynamic code length | Read `otpLength` from the request response. Remove the hard-coded `codeLength = 4`. |
| Resend | 60-second countdown, matching `resendAfterSeconds`. Use `ApiError.code === 'otp_throttled'` to show the wait. |
| Debug hint | Render `debugCode` only when `__DEV__` is true. |
| Errors | Map `phone_in_use`, `invalid_code`, `code_expired`, `too_many_attempts`, `sms_*` to plain copy (§12). |
| Success | `updateSessionUser({ phone, phoneVerified: true })`, then `router.replace('/home')`. |
| Change mode | `?mode=change` runs the proof step first (§6.5). |

Suggested copy: **"Verify your phone number"**, body: **"We'll text you a 6-digit code. This number is how you recover your account if you forget your password."** Add a one-line note: **"This is separate from the Mobile Money numbers you pay with. Those don't need verifying."**

### 6.4 Route guard (D7)

In the authenticated routing decision (the root `src/app/_layout.tsx`), if `useAuthUser()?.phoneVerified === false` and `phoneVerifyRequired`, redirect every route except `add-phone`, sign-out, policies, and help to `/add-phone`. On app start, `restoreSession()` in `store/session.ts` must call `GET /me` and refresh `phoneVerified`, so a number verified or cleared on the server is reflected without a new sign-in.

Replace the proxy check in `src/app/service/[slug].tsx`:

```ts
// before
if (!session?.user?.phone) { router.push('/add-phone'); return; }
// after
if (!session?.user?.phoneVerified) { router.push('/add-phone'); return; }
```

### 6.5 Changing a verified number

Entry: **Profile → Edit → Phone number → Change** (`src/app/profile/edit.tsx`).

```
add-phone?mode=change
  Step 1  "We'll text a code to 0772 ••• 456 to confirm it's you"
          -> POST /me/phone/proof/request -> enter code -> POST /me/phone/proof/verify -> proofToken
  Step 2  enter the NEW number -> POST /me/phone/request {phone, proofToken}
  Step 3  enter the code sent to the new number -> POST /me/phone/verify {phone, code, proofToken}
  Done    old number gets a notice SMS
```

In `profile/edit.tsx`, make the phone field read-only with a **Verified ✓** badge (or **Not verified** with a Verify button), and remove the local "saved on this device" phone edit (G9).

### 6.6 Forgot password (replaces the mock)

Rewrite `src/app/forgot-password.tsx` against the endpoints in §5.6.

| Step | Screen | Call |
|---|---|---|
| 1 | Phone or email | `POST /auth/recover/request` |
| 2 | Code (length from API, resend timer) | `POST /auth/recover/verify` → keep `resetToken` in memory only |
| 3 | New password and confirm | `POST /auth/recover/reset` |
| 4 | Done → sign in | clear token and form state |

Copy for step 1, **always the same** whether or not the account exists: **"If that matches an account with a verified phone number, we've sent a code to it."** Add a link: **"No access to that number? Contact support."**

Delete the fake `code === '0000'` check and the `setTimeout` save.

### 6.7 Payment numbers (N3)

No flow change. Make the intent clear in the UI:

- `components/wallet/add-method-sheet.tsx`: helper text **"Payment numbers don't need to be verified. You'll approve each payment on your phone."**
- Label these **"Payment numbers"** or **"Mobile Money numbers"** everywhere, and never "phone number" alone.
- `payment/momo-number-picker.tsx`: offer the verified account number as a **suggestion**, but let the user pick or type any saved number.
- A payment number equal to the account number is fine. They are separate records.

### 6.8 Client files to touch

| File | Change |
|---|---|
| `src/lib/api/auth.ts` | `AuthUser.phoneVerified`, `needsPhone` on `AuthSession`; add `requestPhoneProof`, `verifyPhoneProof`; extend `requestMePhone` / `verifyMePhone` (`proofToken`, `otpLength`); add `recoverRequest`, `recoverVerify`, `recoverReset` |
| `src/store/session.ts` | Persist `phoneVerified`; refresh from `/me` in `restoreSession()` |
| `src/app/_layout.tsx` | Route guard (§6.4) |
| `src/app/add-phone.tsx` | §6.3 and §6.5 |
| `src/app/sign-up.tsx` | §6.1 |
| `src/app/otp.tsx` | SMS sign-in only; read `otpLength`; hide debug hint outside `__DEV__` |
| `src/app/forgot-password.tsx` | §6.6 |
| `src/app/profile/edit.tsx` | §6.5 |
| `src/app/service/[slug].tsx` | `phoneVerified` check |
| `src/app/profile/security/two-factor.tsx` | Offer the SMS method only when the number is verified |
| `src/components/wallet/*`, `payment/momo-number-picker.tsx` | Copy changes (§6.7) |

---

## 7. Technician and staff app (`erp-app`)

Same rules, different mechanics, because staff already prove their number through a challenge before the account exists.

### 7.1 Sign-up and recovery

| Item | Change |
|---|---|
| Sign-up | In `staff-access.ts`, in the same step that writes `phone` to the profile after the OTP (`profile_update`), also set `phone_verified_at = now()`. |
| Invite phone | If an invite code has `invitee_phone`, the existing `phone_mismatch` check already forces the same number. Keep it. |
| Recovery and sign-in OTP | In `recoverStart` and `login`, refuse unless `profile.phone_verified_at` is set: `409 phone_unverified`. Replace the dead-end `no_phone` message with the setup path below. |
| OTP echo | Fixed by B1. Verify there is no echo on a hosted project. |
| Direct edits | Fixed by B2 (the trigger covers staff too). |

### 7.2 Phone setup for a staff member with no verified number

Today `no_phone` says "Contact support." Replace it with an admin-assisted path, since staff cannot self-serve a number change (a technician who loses their phone should not be able to redirect their own recovery):

1. Admin opens the person in **Team** and clicks **Reset phone** (§9.2). The API clears `phone` and `phone_verified_at`, writes a `phone_events` row (`cleared`), and issues a one-time recovery code bound to that profile (the existing `staff_access_codes` kind `recovery`).
2. The technician opens `erp-app` → **Recover**, enters the code, then **enters their new number**.
3. The API starts a challenge with purpose `phone_setup` (added to `startChallenge`), sends the OTP to the new number (`staff_phone_setup`), and on success sets `phone` and `phone_verified_at`, then lets them set a new password.

### 7.3 Screens

| Screen | Change |
|---|---|
| `(auth)/verify.tsx` | Already handles the OTP step. Read the length from the challenge (it already does: `challenge.otpLength`). |
| `(auth)/recover.tsx` | Add the "enter new number" step for the `phone_setup` case. |
| `(app)/profile.tsx` | Show **Verified ✓** next to the number (line that shows `formatUGPhone(profile.phone)`). No edit control. Add text: "To change your number, ask your administrator." |

### 7.4 Payout or payment numbers for technicians

I found no payout-number feature in `erp-app`. If one is added later, treat it exactly like customer payment numbers (D10): unverified, separate table, never used for recovery.

### 7.5 What does not apply to staff

Staff do not use Google sign-in (blocked by `custom_access_token_hook`), so there is no Google phone prompt in `erp-app`. The server gate in §5.10 only targets customers.

---

## 8. Security and abuse controls

1. **Purpose binding** (D4): a code is valid only for the purpose and profile it was issued for.
2. **Attempts and expiry:** 5 attempts and 10 minutes per code, as today. 6 digits makes a guess 1 in 200,000 per attempt.
3. **Throttles** (all before anything is stored or sent): per IP, per number, per profile (§5.3), and for recovery per identifier.
4. **No enumeration:** recovery and SMS sign-in return the same reply for unknown, unverified and inactive accounts. Do not return masked numbers to unauthenticated callers.
5. **Step-up for changes:** a stolen session cannot swap the recovery number without the old number's OTP (D8). The old number is told after a change.
6. **Payment prompts are a harassment vector.** Because payment numbers are unverified, a user could trigger Mobile Money prompts to a stranger. Add a limit in the intent route: at most about 5 prompts per target number per hour and 3 failed or expired prompts per number per day, across all users. Return `429 payment_number_busy`.
7. **SMS budget:** the daily cap and `sms_events` ledger stay. Extend the CHECK (B3) or the cap will not see the new traffic.
8. **Logging:** never log codes or full numbers. `sms_events` keeps `phone_last4` only; `phone_events` does the same.
9. **Session revocation:** a password reset signs out all devices (§5.6).
10. **Secrets:** `ZAVU_*`, `OTP_PEPPER`, `PHONE_VERIFY_ENFORCE` live in function secrets only.

---

## 9. Admin console (`admin-web`)

### 9.1 Customers page (`pages/Customers.tsx`)

Show **Verified** or **Unverified** next to the phone. Add a filter and a count. Admin cannot mark a number verified by hand.

### 9.2 Team page (`pages/Team.tsx`)

Replace the `secured` boolean (currently "has a phone") with "phone verified". Add the **Reset phone** action from §7.2, behind the same capability that already guards recovery codes.

### 9.3 Support tool for customers

For a customer with no access to their verified number, support needs a safe path. Recommended: an admin action **Clear phone** (`POST /staff/customers/:id/phone/clear`, requires support or admin role, writes `phone_events` `cleared` with the actor id). It clears `phone` and `phone_verified_at`; the customer then signs in with their password or Google and verifies a new number. Require the support agent to confirm identity through the existing support chat first (for example, a recent booking reference and the address on it). Never let support set a number to a value of their choosing.

---

## 10. Rollout plan

| Phase | Work | Done when |
|---|---|---|
| **0. Blockers** | Fix B1 (real `debugAllowed`), remove `OTP_DEFAULT_CODE` on hosted, set `OTP_PEPPER`. Ship B2 trigger and B3 constraint (these are in the §4 migration; ship them first if the full set is not ready). | `1234` no longer works on the hosted project; a signed-in user cannot patch `profiles.phone` |
| **1. Database** | Apply the §4 migration. Verify the unique-constraint name before dropping it. | Backfill counts look right (staff verified, customers not) |
| **2. API** | §5: helpers, `/me/phone/*`, proof, recovery, verified-only sign-in, session payload, gate in `off` mode, OTP length 6 | Contract tests pass (§11) |
| **3. Client** | §6 behind `PHONE_VERIFY_ENFORCE=off` | New sign-ups and Google users verify; forgot-password works end to end |
| **4. Technician app** | §7 | Staff `phone_verified_at` set on new sign-ups; recovery refuses unverified |
| **5. Admin** | §9 | Badges and reset actions live |
| **6. Enforce** | `soft` (new accounts gated now, old accounts after `PHONE_VERIFY_GRACE_UNTIL`), announce in-app, then `hard` | Unverified customer count trending to zero; support load acceptable |

Ship order matters: **API before apps** (apps read new fields), and **apps before enforcement** (otherwise users are locked out of a screen that does not exist yet). Old app builds that do not know `phoneVerified` will hit `403 phone_verification_required` once enforcement is on; keep `off` until the minimum supported build includes the gate screen.

---

## 11. Test plan

Add to `backend/tests/api-contract.test.mjs` (and a new `phone-verification.test.mjs`) unless noted.

| ID | Case | Expected |
|---|---|---|
| T-V1 | Verify a new number with the right code | 200; `phone_verified_at` set; `phone_events: verified` |
| T-V2 | Wrong code 5 times | 6th attempt `429 too_many_attempts` |
| T-V3 | Expired code | `400 code_expired` |
| T-V4 | Code issued for `login` used on `/me/phone/verify` | `400 invalid_code` (purpose binding) |
| T-V5 | Another profile holds the number **verified** | `409 phone_in_use` |
| T-V6 | Another profile holds the number **unverified** | Verification succeeds; the other profile's phone is cleared |
| T-V7 | Re-verify own unverified number from sign-up | Succeeds (G3 fixed) |
| T-V8 | Resend within 60 seconds | `429 otp_throttled` |
| T-C1 | Change verified number without `proofToken` | `403 proof_required` |
| T-C2 | Full change with proof | New number verified; old number gets a notice SMS |
| T-C3 | Reuse or expire a `proofToken` | Rejected |
| T-R1 | Recovery for a verified number | SMS sent; reset works; old password fails, new works |
| T-R2 | Recovery for an unverified number | Same `200` reply; **no** SMS in `sms_events` |
| T-R3 | Recovery for an unknown identifier | Same `200` reply; no SMS |
| T-R4 | Reuse a `resetToken` | `400 invalid_token` |
| T-R5 | Password reset | Other device sessions are signed out |
| T-S1 | SMS sign-in to an unverified number | No code issued; no session |
| T-S2 | Direct PATCH of `profiles.phone` with a user JWT | Rejected (B2) |
| T-S3 | `1234` and echoed `debugCode` on a hosted-style config | Not accepted / not returned (B1) |
| T-G1 | Google sign-in with no verified number | Response has `needsPhone: true`; `POST /bookings` returns `403 phone_verification_required` when enforcement is on |
| T-G2 | Password sign-in, number unverified | Response has `needsPhone: true` (G8) |
| T-P1 | Add 3 Mobile Money numbers | All saved; no OTP asked; `profiles` unchanged |
| T-P2 | Wallet cap and duplicate | `409 wallet_limit`, `409 duplicate` |
| T-P3 | Recovery and sign-in code paths | Never read `saved_wallet_numbers` (assert by test data: a wallet-only number gets no SMS) |
| T-P4 | Many prompts to one number | `429 payment_number_busy` |
| T-E1 | Staff sign-up | `phone_verified_at` set |
| T-E2 | Staff recovery with unverified phone | `409 phone_unverified` |
| T-E3 | Admin **Reset phone**, then staff recovery with the new number | Number verified and password set |

Manual checks on a device: Google sign-in on a fresh account lands on the verify screen and cannot reach Home by back-swipe or deep link; killing the app mid-verification returns to the same screen; the debug code never appears in a release build.

---

## 12. Error codes and copy

| Code | HTTP | Message shown |
|---|---|---|
| `invalid_phone` | 400 | Use a 10-digit number starting with 07. |
| `invalid_code` | 400 | That code isn't right. Check the SMS and try again. |
| `code_expired` | 400 | That code has expired. Ask for a new one. |
| `too_many_attempts` | 429 | Too many tries. Ask for a new code. |
| `otp_throttled` | 429 | Wait a moment before asking for another code. |
| `phone_in_use` | 409 | That number is already on another Gabfix account. Sign in with it instead. |
| `already_verified` | 409 | This number is already verified. |
| `proof_required` | 403 | Confirm your current number first. |
| `phone_verification_required` | 403 | Verify your phone number to continue. |
| `phone_unverified` (staff) | 409 | This number isn't verified. Ask your administrator to reset it. |
| `invalid_token` | 400 | That reset link has expired. Start again. |
| `wallet_limit` | 409 | You've reached the limit of saved payment numbers. Remove one to add another. |
| `payment_number_busy` | 429 | Too many payment requests to that number. Try again later. |
| `sms_not_configured`, `sms_cap_reached`, `sms_send_failed` | 503 / 502 | Existing messages from `smsHttpError`. |

---

## 13. Open questions for you

| # | Question | My recommendation |
|---|---|---|
| Q1 | **Walk-in customers** (`auth_user_id is null`) hold a phone number and booking history. When a real person verifies that same number, should their history be attached to the new account? | Yes. A verified OTP proves ownership, so move the offline profile's bookings to the new account in a tested SQL function, then retire the offline profile. Not included in §4 because it touches financial history and needs its own review. |
| Q2 | How long should legacy customers have before they are gated? | 14 days of soft prompts, then `hard`. |
| Q3 | Should a customer with a **verified** number be allowed to use a **different** payment number than the account's? | Yes, as specified. Payment numbers are independent. |
| Q4 | Is WhatsApp or voice-call fallback wanted when SMS does not arrive? | Later. First measure SMS delivery in `sms_events`. |
| Q5 | Should staff be allowed to change their own number with the old number's OTP, like customers? | Not at first. The admin-assisted path (§7.2) is safer for roles that handle cash. |

---

## 14. Acceptance checklist

- [ ] `1234` and echoed codes are impossible on the hosted project; staff OTP SMS is actually sent (B1).
- [ ] No signed-in user can change `profiles.phone` or `phone_verified_at` directly (B2).
- [ ] New SMS purposes are recorded in `sms_events` and counted by the daily cap (B3).
- [ ] A number typed at sign-up or entered after Google sign-in is **unverified** until the SMS code is entered.
- [ ] Recovery and SMS sign-in codes go **only** to verified numbers, and never to a payment number.
- [ ] Google users cannot reach Home without verifying a number; the screen survives an app restart.
- [ ] Forgot password works end to end for a customer and signs out other devices.
- [ ] Changing a verified number needs the old number's OTP and the new number's OTP, and notifies the old number.
- [ ] A user can add many MTN and Airtel payment numbers and is never asked to verify them.
- [ ] Technician sign-up sets `phone_verified_at`; technician recovery refuses unverified numbers.
- [ ] Admin console shows verified status and offers Reset phone / Clear phone with an audit row.
- [ ] OTP length is 6 and all three apps read it from the API.
- [ ] Contract tests T-V1 to T-E3 pass.
