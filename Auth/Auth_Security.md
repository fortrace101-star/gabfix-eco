# Auth: Security

The threat model, the controls that answer it, and the rules an implementer must not break. Read this before changing anything in `staff-access.ts`, the migration, or either app's auth screens.

---

## 1. What we protect

| Asset | Why it matters |
|---|---|
| **Owner accounts** | Full control of bookings, money, staff and catalogue. |
| **The master code** | Creates or recovers owners. Equivalent to a root password. |
| **Issued access and recovery codes** | Each one is a ticket to an account with a role. |
| **Staff sessions** | Access to customer data, cash handovers and job costs. |
| **The phone second factor** | The only thing standing between a stolen password and a session. |

## 2. Attackers considered

| Attacker | Starting position |
|---|---|
| A. Outsider | Knows the public URLs and the anon key. |
| B. Code thief | Has seen or intercepted one issued code. |
| C. Credential thief | Has a staff member's email and password (phished, reused, leaked). |
| D. Malicious or curious insider | A low-privilege staff member. |
| E. Database reader | Can read table contents (backup leak, over-broad access). |
| F. Log reader | Can read edge-function logs. |

## 3. Threats and controls

| # | Threat | Control |
|---|---|---|
| T1 | A guesses codes to create an account | 60-bit codes; 30 attempts / 15 min / IP; every failure returns one vague message; codes expire. |
| T2 | A guesses the master code | Secret must be ≥ 12 chars or the feature is disabled; same throttle; compared by hash in constant time. Operate it as a root password. |
| T3 | B uses a stolen invite | Phone binding (optional) makes it useless on another phone; the OTP still goes to the phone entered, so bind it for sensitive roles; short expiry; revocable; single use. |
| T4 | B races the legitimate owner of a code | The code is claimed with an atomic update; only one redemption can win. |
| T5 | C signs in with a stolen password | Sign-in requires the OTP on the registered phone. Passwords never produce a session on their own. |
| T6 | C bypasses 2FA via Supabase's password grant | Staff Supabase Auth passwords are random secrets nobody knows; the real hash is in `staff_credentials`. Customer routes `/auth/login` and `/auth/otp/verify` refuse staff profiles. |
| T7 | C or A brute-forces the OTP | 6 digits, 5 tries per challenge, 10-minute life, IP throttle, single-use challenge. |
| T8 | A replays an OTP | The challenge is claimed atomically at verification and cannot be completed twice. |
| T9 | C changes the OTP destination | The destination is always server-side: the phone on the profile (login, recovery) or the one validated at sign-up. Callers cannot supply it for existing accounts. |
| T10 | A enumerates accounts | Same message for unknown email and wrong password; dummy hash for unknown emails; vague recovery mismatches. Exception: sign-up reports `phone_in_use` and `account_exists` (needed so people can fix their input; accepted residual risk, behind a valid code). |
| T11 | D escalates by issuing codes | `/staff/codes` and friends require role `admin`; checked server-side per request. `profiles` role changes remain guarded by the existing trigger. |
| T12 | D or A creates an owner | Invites can never be for `admin`; only the master code (admin surface) can. |
| T13 | E reads codes from the database | Only SHA-256 + pepper hashes of codes and OTPs; passwords as PBKDF2 (210k). Plain codes exist only in the one HTTP response that issues them. |
| T14 | E or any client reads the auth tables | RLS on, **no policies**, all privileges revoked from `anon`/`authenticated`; only the service role (edge function) touches them. |
| T15 | F reads OTPs or codes from logs | The server never logs OTPs, codes, passwords or SMS bodies. In echo mode it logs only that an OTP was returned. |
| T16 | A half-created account after a failure | Sign-up rolls back: deletes the auth user and un-consumes the code. |
| T17 | A deactivated person returns via recovery | Issued recovery codes refuse deactivated accounts. Master-code recovery reinstates **owners only**, by design. |
| T18 | A recovery code for one person used for another | Recovery codes carry `target_profile_id`; the email must resolve to that profile. |
| T19 | Production silently runs with a fake second factor | With no SMS channel, echo needs a local stack or an explicit `STAFF_OTP_ECHO=true`; otherwise sending fails closed (`sms_not_configured`). |

## 4. Rules you must not break

1. **No default or test OTP.** Never add a hard-coded code, "magic number" or bypass flag. Development uses echo mode only.
2. **`/staff/login` never returns tokens.** Sessions come only from `/staff/otp/verify`.
3. **Always lock the Supabase password** (`lockAuthPassword`) whenever staff credentials are written.
4. **Redeem codes with an atomic update**, never read-then-write.
5. **The OTP destination is never caller-supplied** for an existing account.
6. **Never log or persist secrets** (OTP, access/recovery code, password, master code) in server logs, client storage, analytics or error reports.
7. **Never return a code hash or the plain code** from any list endpoint. The plain code is returned once, at issue time.
8. **The master code is refused on the `erp` surface** and only recovers accounts whose role is `admin`.
9. **Do not add RLS policies** to the four auth tables or grant them to client roles.
10. **Keep error messages vague** where listed in the API reference (`invalid_code`, `invalid_credentials`).
11. **Do not weaken throttles** without replacing them with something equivalent.
12. **Do not edit applied migrations.**

## 5. Secrets handling

| Secret | Where it lives | Rotation effect |
|---|---|---|
| `ADMIN_MASTER_CODE` | Supabase function secret | Old value stops working immediately. No data migration. |
| `STAFF_CODE_PEPPER` (optional) | Supabase function secret | Changing it **invalidates all unused codes and in-flight OTPs**. Existing passwords are unaffected (PBKDF2 has its own salts). If unset, the service key is the pepper, so **rotating the service key also invalidates unused codes**. |
| `STAFF_SMS_WEBHOOK_TOKEN` | Supabase function secret | Update the receiver at the same time. |
| Service role key | Supabase | Never ship to a client. Only the edge function uses it. |

How to hand over the master code: give it to the first owner by a private channel, once. Do not put it in email threads, tickets, chat channels, repo files or screenshots. After the first owner exists, decide (Auth.md O2) whether to keep it, rotate it, or unset it to disable owner sign-up and recovery.

## 6. Residual risks (accepted, with mitigations)

| Risk | Detail | Mitigation / option |
|---|---|---|
| **Master code is a single secret** | Anyone holding it can create another owner. | Keep it long and private; rotate after use; audit `staff_signup` with `via: master_code`; consider unsetting it when not needed. |
| **SIM swap / phone loss** | 2FA by SMS is only as strong as the phone number. | Owners can change a phone in the DB; consider an authenticator app later. |
| **SMS interception** | SMS is not end-to-end encrypted. | Acceptable for this threat level; short OTP life; limited tries. |
| **Other sessions survive recovery** | Resetting a password doesn't end sessions on other devices. | Optional: after recovery, delete that user's rows in `auth.sessions` (needs a SQL function). |
| **Pre-existing sessions at rollout** | Staff already signed in keep working until their refresh tokens end. | Sign them all out at rollout (Runbook §6). |
| **Account-existence hints at sign-up** | `phone_in_use` / `account_exists`. | Only reachable with a valid code. |
| **No captcha** | Throttling is by IP and email. | Add Turnstile/hCaptcha if abuse appears. |
| **Shared IP bucket locally** | Without `x-forwarded-for`, all requests share `unknown`. | Fine locally; verify the header in production. |
| **Phone uniqueness vs customers** | A customer with the same phone blocks staff sign-up. | Resolve manually (Runbook §7). |
| **Challenge rows accumulate** | Expired challenges aren't pruned. | Scheduled cleanup (Runbook §8). |
| **Throttle check isn't atomic** | Two parallel requests can both pass a check at the limit. | Acceptable at these limits; use a SQL function with a lock if tightening. |

## 7. Logging and privacy

- Phone numbers are shown masked (`0772 ••• 456`) in every API response and UI list.
- Audit entries contain IDs, roles and the way an account was created, **not** phone numbers or codes.
- Function logs may contain request metadata but must never contain bodies of the staff routes.
- Retention: `staff_auth_attempts` self-prunes after 24 h; challenges and used codes are small and may be purged after 30 days.

## 8. Reviewing a change

Ask these before merging any change to staff auth:

1. Can any path now produce a session without both a correct first factor **and** an OTP?
2. Can a code be redeemed twice, or by someone it wasn't issued for?
3. Does any response, log line or client store now contain a code, OTP, password or master code?
4. Does a new error message reveal whether an account exists (outside the accepted sign-up cases)?
5. Did a throttle get weaker, or a new route skip throttling?
6. Does a new table or function expose data to `anon`/`authenticated`?
7. Do the security cases in the [Test Plan](Auth_Test_Plan.md) still pass?
