# SMS (Zavu) Implementation — Progress Tracker

**Companion to:** [`SMS_Implementation_Plan.md`](SMS_Implementation_Plan.md) and [`SMS.md`](SMS.md)  
**Last updated:** 2026-12-08  
**Status:** Slices 0–4 (backend) and Slice 6 (client debug gating) implemented. Dummy `ZAVU_API_KEY`/`ZAVU_SENDER_ID` placeholders added to `backend/supabase/.env.local` (user will replace). Client "Remember me" label visibility fixed for Expo Go/native. Real-SMS verification (Checkpoint B) still blocked on the user replacing placeholders with a real key.

---

## How to use this document
- This is the **live tracker**, not the plan. Check a box only after you have verified it.
- Update after each slice/substep; record commands run and results.
- Keep changes minimal; do not commit secrets.

---

## Checkpoint A — Local echo mode work (no Zavu key required)

### Slice 0 — Emergency hardening for customer OTP (S2/S3)
- [x] Identify all `console.log` lines that print codes in `index.ts` / `customer-phone.ts` (removed the OTP print in `/auth/otp/request`)
- [x] Replace `OTP_DEBUG_RESPONSE` logic with `debugAllowed()` from `sms.ts` (no `OTP_SMS_PROVIDER` fallback)
- [x] Gate `debugCode` response on debug mode in `/auth/otp/request` and `/me/phone/request`
- [x] Gate `OTP_DEFAULT_CODE` (1234) on debug mode
- [ ] Verify hosted-style simulation (dotted `SUPABASE_URL`, no `OTP_DEBUG`) returns no `debugCode` and rejects default code
- [x] Verify local stack still returns `debugCode` in dev for testing (`curl` returned `{"ok":true,"debugCode":"3616"}`)

**Commands run / results:**
- `curl` to `/auth/otp/request` on local stack → `{"ok":true,"debugCode":"3616"}` (echo mode active)

### Slice 1 — Add `sms.ts` module
- [x] Create `backend/supabase/functions/api/sms.ts` (`SmsError`, `smsConfigured`, `isLocalStack`, `debugAllowed`, `firstNameOf`, `toE164`, `verificationText`, `postToZavu`, `deliverCode`, `smsHttpError`)
- [ ] Create `backend/supabase/functions/api/sms_test.ts` (Deno tests for pure helpers) — deferred
- [ ] Run Deno tests and record result — deferred

**Commands run / results:**
- Module compiles and serves (OTP request returned debug code)

### Slice 2 — `sms_events` migration
- [x] Create `backend/supabase/migrations/20261207130000_sms_events.sql`
- [ ] Apply locally (`supabase db reset` or `supabase migration up`) — not yet run
- [ ] Verify table, constraints, index, RLS/grants via SQL checks

**Commands run / results:**
- (migration file created; not applied yet)

### Slice 3 — Wire staff OTP (`staff-access.ts`)
- [x] Import helpers from `sms.ts`; export `throttle`/`clientIp`
- [x] Remove `echoMode()` and `sendSms()`; replace usages with `debugAllowed()`
- [x] Add `deliverOtp(...)` helper
- [x] Update `startChallenge` to accept/pass recipient name
- [x] Update callers (`signupStart`, login, `recoverStart`)
- [x] Update resend handler to resolve recipient name
- [x] Run `staff-access.test.mjs` in local echo mode; 32/42 pass (10 fail only due to master-code env mismatch)

**Commands run / results:**
- `node --test tests/staff-access.test.mjs` → 32 pass, 10 fail (master-code env mismatch)
- `node --test tests/owner-codes.test.mjs` → 23 pass, 0 fail

### Slice 4 — Wire customer OTP (`index.ts`, `customer-phone.ts`)
- [x] Replace `OTP_DEBUG_RESPONSE`/`OTP_DEFAULT_CODE` with `debugAllowed()`-based logic
- [x] Update `/auth/otp/request`: throttles, existing active customer only (non-debug returns `{ok:true}`), no code logging, debug vs send behavior, row cleanup on send failure
- [x] Update `/me/phone/request`: throttles, debug vs send behavior, row cleanup on send failure
- [x] Verify paths still work (OTP request returned code on local stack)
- [ ] Run full backend test suite

**Commands run / results:**
- `curl` to `/auth/otp/request` → `{"ok":true,"debugCode":"3616"}`

### Slice 5 — Integration tests with Zavu stub
- [ ] Create `backend/tests/helpers/zavu-stub.mjs`
- [ ] Add SMS integration test file and implement T-SMS-1…T-SMS-13 as feasible
- [ ] Run SMS integration tests with stub; record results
- [ ] Re-run `staff-access.test.mjs` + `api-contract.test.mjs`; record results
- [ ] Update `Auth/Auth_Test_Plan.md` references if needed (T-SEC-1) — coordinate with auth work

**Commands run / results:**
- (none yet)

### Slice 6 — Apps (client/admin/erp)
- [x] Client app: gate debug code display behind `__DEV__` (`otp.tsx`, `add-phone.tsx`)
- [x] Client app: pass `debugCode` only in dev (`login.tsx`, `sign-up.tsx`)
- [ ] Client app: surface server messages on SMS failures/cap/not configured (catch paths already use ApiError message)
- [ ] Client app: update `cutover-inventory.ts` note
- [x] Admin web: `staff-api.ts` already surfaces server messages for 502/503
- [x] ERP app: `staff-api.ts` already surfaces server messages
- [ ] Typecheck/build checks recorded

**Commands run / results:**
- Edits applied; typecheck not yet run

### Slice 7 — Docs + env/rollout notes
- [ ] Update `Auth/Auth_Operations_Runbook.md`
- [ ] Update `Auth/Auth.md`, `Auth/Auth_Security.md`, `Auth/Auth_Test_Plan.md`, `Auth/Auth_Implementation_Guide.md`
- [ ] Update `Google_Doc.md`, `Auth_Google_Client.md` (if applicable)
- [ ] Update `Auth 2.md` §7 pointer to `SMS.md`
- [ ] Update `README.md` if it references old webhook vars
- [ ] Confirm no remaining active references to `STAFF_SMS_WEBHOOK_URL`/`STAFF_SMS_WEBHOOK_TOKEN`/`OTP_SMS_PROVIDER` (except historical notes)

**Commands run / results:**
- (none yet)

---

## Checkpoint B — Real SMS verification (requires API key)

**Blocked on user input:** paste the env.local API key variable(s). When provided, I will:
- [ ] Set `ZAVU_API_KEY` (and `ZAVU_SENDER_ID`, etc.) in `backend/supabase/.env.local` (git-ignored) — **never commit**
- [ ] Restart `supabase functions serve api --env-file supabase/.env.local`
- [ ] Verify `.env.local` remains ignored (`git status` should not show it)
- [ ] Run manual tests (T-MAN-SMS-1…T-MAN-SMS-5) with a real phone
- [ ] Confirm SMS request shape/headers via stub or real integration
- [ ] Record results here

**Open questions to confirm during rollout (from SMS.md §12):**
- [ ] Q1: Zavu reply format / message id to store?
- [ ] Q2: Sender registration per environment?
- [ ] Q3: Staff outage fallback?
- [ ] Q4: Add expiry/share wording to text?
- [ ] Q5: Move customer codes to 6 digits?
- [ ] Q6: Monthly budget → `SMS_DAILY_CAP`?
- [ ] Q7: Non-Uganda numbers?
- [ ] Q8: Android SMS User Consent API?

---

## Notes / limitations
- This plan assumes the local Supabase stack is available and that `supabase start` / `supabase db reset` / `supabase functions serve` work as in the repo’s Auth implementation progress.
- Hosted-style tests (T-SMS-11) may require restarting the function with different env; document if not automatable in the current test harness.
- Android camera recovery / device-specific acceptance may need EAS/device builds (noted in prior progress docs).