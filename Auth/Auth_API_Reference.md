# Auth: API Reference

All staff-access routes live in the existing `api` edge function.

- **Base URL:** `<SUPABASE_URL>/functions/v1/api`
- **Content type:** `application/json`
- **Errors:** every failure is `{ "error": { "code": "…", "message": "…" } }` with an HTTP status. Show `message` to people; branch on `code`.
- **CORS:** `*`, methods include `GET, POST, PATCH, DELETE`.

## 1. Authentication of the calls themselves

| Route group | Headers |
|---|---|
| Public (`login`, `signup/start`, `recover/start`, `otp/verify`, `otp/resend`) | `apikey: <anon key>` and `Authorization: Bearer <anon key>` |
| Owner (`members`, `codes`) | `apikey: <anon key>` and `Authorization: Bearer <owner access token>` |

The `surface` field in the body (`"admin"` or `"erp"`) tells the server which app is calling. Anything else returns 400 `invalid_surface`.

## 2. Shared shapes

**Challenge** (returned by `login`, `signup/start`, `recover/start`, `otp/resend`)

```json
{
  "challengeId": "5b0c1c4e-…",
  "phoneMasked": "0772 ••• 456",
  "otpLength": 6,
  "resendAfterSeconds": 60,
  "debugCode": "123456"
}
```

`debugCode` is present **only in echo mode** (no SMS channel, and a local stack or `STAFF_OTP_ECHO=true`). Clients must render it only when present, and must never depend on it.

**Session** (returned by `otp/verify`)

```json
{
  "accessToken": "…",
  "refreshToken": "…",
  "user": { "id": "profile-uuid", "name": "Daniel O.", "phone": "0772123456", "email": "d@gabfix.ug", "role": "technician" }
}
```

Install it on the client with `supabase.auth.setSession({ access_token, refresh_token })`.

**Phone format:** send `07XXXXXXXX`. The server also accepts `7XXXXXXXX` and `+2567XXXXXXXX` and normalises to `07XXXXXXXX` (rule D25).

**Password policy:** at least 8 characters, at least one letter and one digit, not equal to the email.

## 3. Public routes

### `POST /staff/signup/start`

Start creating an account with a master code or an invite code.

```json
{
  "surface": "admin",
  "code": "ABCD-EFGH-JKLM",
  "fullName": "Daniel Okello",
  "email": "daniel@gabfix.ug",
  "phone": "0772123456",
  "password": "Str0ng-pass"
}
```

**200:** Challenge. The OTP was sent to `phone`.

| Status | Code | When |
|---|---|---|
| 400 | `missing_code` / `invalid_name` / `invalid_email` / `invalid_phone` / `weak_password` | Input validation |
| 400 | `invalid_code` | Code unknown, used, revoked or expired (single vague message) |
| 400 | `phone_mismatch` | Invite was locked to a different phone |
| 403 | `wrong_surface` | Master code used in the staff app, or the invite's role isn't allowed on this app |
| 409 | `phone_in_use` | Phone already belongs to a profile |
| 409 | `account_exists` | Email already has an account |
| 429 | `too_many_attempts` | Throttled |
| 503 | `sms_not_configured` | No SMS channel and echo is off |

Nothing is created until `otp/verify` succeeds.

### `POST /staff/recover/start`

Start resetting a password with a master code (owners, `admin` surface) or a recovery code.

```json
{ "surface": "erp", "code": "WXYZ-2345-6789", "email": "daniel@gabfix.ug", "newPassword": "N3w-strong-pass" }
```

**200:** Challenge. The OTP goes to the **phone already on the account**.

| Status | Code | When |
|---|---|---|
| 400 | `invalid_code` | Code and email don't match an account, or the code is used/expired/revoked, or the master code was used for a non-owner (one vague message) |
| 400 | `weak_password` / `invalid_email` / `missing_code` | Input validation |
| 403 | `wrong_surface` | Master code on the staff app, or the account's role isn't allowed on this app |
| 403 | `deactivated` | Recovery code for a deactivated account (master code reinstates owners instead) |
| 409 | `no_phone` | Account has no phone to text |
| 429 | `too_many_attempts` | Throttled |

### `POST /staff/login`

First factor of sign-in.

```json
{ "surface": "admin", "email": "daniel@gabfix.ug", "password": "Str0ng-pass" }
```

**200:** Challenge. **No tokens are returned.**

| Status | Code | When |
|---|---|---|
| 400 | `missing_credentials` | Empty email or password |
| 401 | `invalid_credentials` | Wrong email or password (identical for unknown emails) |
| 403 | `deactivated` | Profile status is not `active` |
| 403 | `wrong_surface` | Role isn't allowed on this app |
| 409 | `no_phone` | No phone on the account |
| 429 | `too_many_attempts` | Throttled |

First sign-in of an account created before this feature silently migrates its password (see Guide, Phase 4).

### `POST /staff/otp/verify`

Second factor; completes whichever flow created the challenge.

```json
{ "challengeId": "5b0c1c4e-…", "code": "123456" }
```

**200:** Session.

| Status | Code | When |
|---|---|---|
| 400 | `invalid_code` | Wrong OTP, unknown/used challenge (attempt counter increments on a wrong OTP) |
| 400 | `code_expired` | OTP older than 10 minutes |
| 400 | `invalid_code` | (sign-up/recovery) the access code was consumed or revoked in the meantime |
| 409 | `account_exists` | (sign-up) email taken in the meantime |
| 429 | `too_many_attempts` | 5 wrong tries on this challenge, or IP throttle |
| 403 | `deactivated` | Account deactivated before completion |

A challenge can be completed once. After any failure that happens *after* the OTP was accepted (rare), start again from step one.

### `POST /staff/otp/resend`

```json
{ "challengeId": "5b0c1c4e-…" }
```

**200:** Challenge with a fresh OTP (attempts reset, expiry extended).

| Status | Code | When |
|---|---|---|
| 400 | `code_expired` | Challenge expired, start again |
| 429 | `otp_throttled` | Less than 60 seconds since the last send |

## 4. Owner routes

Require an access token whose profile has role `admin`; otherwise 403 `forbidden`.

### `GET /staff/members`

```json
{ "members": [ { "id": "…", "fullName": "…", "phoneMasked": "0772 ••• 456", "role": "technician", "status": "active", "secured": true } ] }
```

`secured` = the person has a `staff_credentials` row (has signed in through the new flow).

### `GET /staff/codes`

Last 100 codes, newest first.

```json
{
  "codes": [
    {
      "id": "…", "kind": "invite", "role": "technician", "hint": "JKLM",
      "inviteeName": "Daniel", "inviteePhoneMasked": "0772 ••• 456",
      "targetName": null, "usedBy": null, "createdBy": "Owner",
      "createdAt": "…", "expiresAt": "…",
      "status": "active"
    }
  ]
}
```

`status` ∈ `active | used | expired | revoked`. The plain code and its hash are **never** returned.

### `POST /staff/codes`

Invite:

```json
{ "kind": "invite", "role": "technician", "inviteeName": "Daniel", "inviteePhone": "0772123456", "expiresInHours": 168 }
```

Recovery:

```json
{ "kind": "recovery", "profileId": "…", "expiresInHours": 24 }
```

**201:**

```json
{ "id": "…", "code": "ABCD-EFGH-JKLM", "kind": "invite", "role": "technician", "expiresAt": "…" }
```

`code` is returned **only here, once**.

| Field | Rule |
|---|---|
| `role` (invite) | one of `manager`, `customer_relations`, `sales_operator`, `technician`, `laundry_operator` |
| `inviteeName` | optional, trimmed, ≤ 80 chars |
| `inviteePhone` | optional; if present must be valid, and the sign-up must use it |
| `expiresInHours` | invite default 168, max 720; recovery default 24, max 72 |
| `profileId` (recovery) | existing, non-customer, **non-admin**, `active` |

| Status | Code | When |
|---|---|---|
| 400 | `invalid_role` | Role not invitable |
| 400 | `invalid_phone` | Bad phone |
| 400 | `owner_recovery` | Recovery requested for an owner (use the master code) |
| 400 | `deactivated` | Recovery requested for a deactivated account |
| 404 | `account_not_found` | Unknown or customer profile |

### `DELETE /staff/codes/:id`

**200** `{ "ok": true }` if the code was unused and is now revoked. **404** `code_not_found` if it is already used, revoked or unknown.

## 5. Customer routes affected

| Route | Change |
|---|---|
| `POST /auth/login` | After a valid password and active check, a non-customer profile gets **403 `staff_sign_in`** |
| `POST /auth/otp/verify` | Same guard before a session is minted |

All other routes are unchanged.

## 6. Limits and timings

| Item | Value |
|---|---|
| Access code | 12 chars, `XXXX-XXXX-XXXX`, alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` |
| OTP | 6 digits, valid 10 minutes, 5 wrong tries, resend after 60 s |
| Invite validity | default 7 days, max 30 days |
| Recovery validity | default 24 h, max 72 h |
| Throttle: code attempts | 30 / 15 min / IP |
| Throttle: sign-in | 40 / 15 min / IP and 8 / 15 min / email |
| Throttle: recovery | 6 / 15 min / email |
| Throttle: OTP verify and resend | 40 / 15 min / IP |
| Password hash | PBKDF2-SHA256, 210,000 iterations |

## 7. Audit log entries

Written to `audit_log` with `table_name = 'staff_access'`:

| `action` | Written when | `new_value` includes |
|---|---|---|
| `staff_signup` | Account created | `role`, `via` (`master_code`/`invite_code`), `code_id`, `surface` |
| `staff_login` | OTP accepted on a sign-in | `surface` |
| `staff_recovered` | Password reset completed | `via`, `code_id`, `surface` |
| `staff_invite_code_issued` | Owner issues an invite | `role`, `invitee_name`, `expires_at` |
| `staff_recovery_code_issued` | Owner issues a recovery code | `role`, `target_profile_id`, `expires_at` |
| `staff_code_revoked` | Owner revokes | none |

Failed attempts are not audited; they are visible as rows in `staff_auth_attempts` (short-lived).
