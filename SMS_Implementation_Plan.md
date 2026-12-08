# SMS (Zavu) Implementation Plan

**Companion to:** [`SMS.md`](SMS.md) (the full design/spec for this work), plus the existing auth docs under `Auth/` (for context on staff flows).

**Purpose.** Turn the design in `SMS.md` into a concrete, ordered build plan with gates, file-level changes, commands, and acceptance checks. This plan does **not** re-argue the design; it sequences delivery so the highest-risk security holes (customer OTP echo/default code) are closed first, then the shared SMS module is introduced, then wiring is completed, then tests/docs/rollout follow.

**Status (current, as read from repo).**  
- No `sms.ts`, no `sms_events` migration, no `ZAVU_*` envs/secrets referenced anywhere in code/config beyond docs.  
- Customer OTP today: `POST /auth/otp/request` in `backend/supabase/functions/api/index.ts` generates a 4-digit code, inserts into `phone_otp_codes`, logs it to the console, and **always returns `debugCode`** (S2). Default code `1234` is accepted when `OTP_DEBUG_RESPONSE` is true (derived from `OTP_DEBUG`/`OTP_SMS_PROVIDER`/local heuristics) (S3). `backend/supabase/functions/api/customer-phone.ts` also has OTP request/verify helpers with debug behavior.  
- Staff OTP today: `backend/supabase/functions/api/staff-access.ts` uses `sendSms()` to POST to `STAFF_SMS_WEBHOOK_URL` + bearer `STAFF_SMS_WEBHOOK_TOKEN`; if no webhook, uses echo mode (`echoMode()`) when local stack or `STAFF_OTP_ECHO=true`; otherwise throws `sms_not_configured` (caught and mapped inconsistently in places).  
- Apps: client shows debug codes in some places; admin/erp already gate debug display behind dev flags in practice (per `SMS.md`).

**Non-goals / out of scope (from `SMS.md`).** Changing OTP lengths now (Q5), provider choice beyond Zavu request shape as specified, Android SMS User Consent API, delivery receipts handling beyond status logging, email fallback for staff outages (Q3), moving customer codes 4→6 digits.

---

## 0. Decisions / constraints to lock before coding

These are called out in `SMS.md` §2.1/§7/§12. Record deviations here if made.

| # | Decision | Default (from SMS.md) | Impact on plan |
|---|----------|------------------------|----------------|
| D-S1 | Single module `sms.ts` is the only code that talks to Zavu | Yes | All sends route through `deliverCode()` |
| D-S2 | Secrets: `ZAVU_API_KEY`, `ZAVU_SENDER_ID`, optional `ZAVU_API_URL` | Yes | No app holds keys; env only |
| D-S3 | Text: `Hey ${firstName}, your Gabfix code is ${code}` | Yes | Message template fixed |
| D-S4 | First name rule (cleaned, capped, fallback `there`) | Yes | Implement in `sms.ts` |
| D-S5 | Debug gate: `debugAllowed()` true only when Zavu not configured AND (local stack OR `OTP_DEBUG=true`) | Yes | Closes S2/S3 |
| D-S6 | Hosted with no Zavu keys → fail closed 503 `sms_not_configured` | Yes | Errors mapped via `smsHttpError` |
| D-S7 | Customer request sends only to existing active customer accounts; others return `{ ok: true }` with no store/send | Yes | Closes S6 (enumeration/pumping surface reduction) |
| D-S8 | Limits: per-IP per hour + per-phone per day + daily cap table `sms_events` | Yes | Uses existing `throttle()` pattern + new ledger |
| D-S9 | One attempt, 8s timeout, no retry; 502 on failure | Yes | `AbortSignal.timeout(8000)` |
| D-S10 | No code/text/full number/reply body in logs | Yes | Log status/error names only |
| D-S11 | `sms_events` ledger for attempts | Yes | New migration + recording |
| D-S12 | Treat `STAFF_OTP_ECHO` as alias for one release then remove (optional transitional) | Optional | Plan notes alias removal in docs/cleanup if used |

**Environment note (important).** The user says: **“I'll be waiting for an env.local API key variable to paste the key”**. Treat this as a blocking input for any real-SMS local verification and for hosted rollout steps that require secrets. The plan includes explicit checkpoints:
- **Checkpoint A (now):** implement code changes that work in **local echo mode** (no Zavu keys) so behavior remains testable.
- **Checkpoint B (when key is pasted):** set `ZAVU_API_KEY`, `ZAVU_SENDER_ID` (and optional `ZAVU_API_URL`) in `backend/supabase/.env.local` (git-ignored), restart `supabase functions serve`, then run manual T-MAN-SMS-* and stub/integration tests as applicable.

Do **not** commit any key to git; confirm `.env.local` remains ignored.

---

## 1. Current state summary (verified)

### 1.1 Backend files of interest
- `backend/supabase/functions/api/index.ts`
  - `/auth/otp/request` (customer): generates 4-digit code, inserts into `phone_otp_codes`, logs code, returns `{ ok: true, debugCode: code }` (S2). Also defines `OTP_DEBUG_RESPONSE`, `OTP_DEFAULT_CODE` (defaults to `1234` when debug true) (S3).
  - `/auth/otp/verify`: verifies against hash or default code (S3 behavior).
  - `/auth/google/*`, `/auth/register`, `/auth/login` (guards exist for staff roles in some paths), `/auth/refresh`, plus many other routes.
- `backend/supabase/functions/api/customer-phone.ts`
  - Authenticated `/me/phone/request` and `/me/phone/verify`, plus shared OTP check. Uses `OTP_DEBUG_RESPONSE` and logs code in debug path.
- `backend/supabase/functions/api/staff-access.ts`
  - `echoMode()` and `sendSms()` (webhook or echo/fail closed). SMS message templates duplicated in send/resend logic. Throttle helpers exist (`throttle`, `clientIp`) and are reused conceptually.
- `backend/supabase/config.toml`
  - Contains `[auth.sms]` / `[auth.sms.twilio]` sections (Supabase built-in SMS provider config) — **separate** from this custom Zavu integration via edge function. Do not conflate; this plan targets the edge-function Zavu flow described in `SMS.md`.
- `backend/package.json` / test setup: Node tests under `backend/tests/` (e.g. `staff-access.test.mjs`, `api-contract.test.mjs`).

### 1.2 Migrations
- No `sms_events` table yet. No `sms_*` migration files present.

### 1.3 Apps
- Client app: `client-app/src/app/otp.tsx`, `add-phone.tsx`, `login.tsx`, `sign-up.tsx`, `forgot-password.tsx`, `lib/api/auth.ts`, `lib/api/cutover-inventory.ts`. `code-input.tsx` already sets `textContentType="oneTimeCode"` and `autoComplete="sms-otp"` on first input (good for iOS autofill).
- Admin web: `admin-web/src/components/Login.tsx` shows dev code only when `import.meta.env.DEV` (per SMS.md). `staff-api.ts` needs error message surfacing checked.
- ERP app: `erp-app/src/app/(auth)/verify.tsx` gates code behind `__DEV__`. `staff-api.ts` needs error message surfacing checked.

---

## 2. Target architecture (from SMS.md §2)

- **New module:** `backend/supabase/functions/api/sms.ts` (only place that talks to Zavu).
- **New migration:** `backend/supabase/migrations/20261207130000_sms_events.sql` (ledger: no codes, no text, no full numbers; `phone_last4`).
- **New test helper (optional):** `backend/tests/helpers/zavu-stub.mjs` (local HTTP stub for integration tests).
- **Wiring changes:** `staff-access.ts` (remove `echoMode`/`sendSms`, add `deliverOtp`, export `throttle`/`clientIp` if needed), `index.ts` (customer `/auth/otp/request`), `customer-phone.ts` (`/me/phone/request`).  
- **Debug rule:** `debugAllowed()` = Zavu not configured AND (local stack OR `OTP_DEBUG=true`). Replace `OTP_DEBUG_RESPONSE` and the legacy `STAFF_OTP_ECHO` handling per plan (honor alias one release if desired).  
- **Error mapping:** `SmsError` + `smsHttpError()` return proper HTTPExceptions (503 for not configured/cap reached, 502 for send failed) so global error handler does not turn them into 500.

---

## 3. Slices (ordered implementation)

Each slice has: goal, files, internal steps, local gates, commands, and done criteria. Build in order; do not skip Slice 0 security fixes if you want to close S2/S3 early, but the plan recommends doing Slice 0 first (can be a hotfix), then Slice 1+.

---

### Slice 0 — Emergency hardening for customer OTP (closes S2/S3 fast) — **recommended first**

**Goal.** Stop returning/debug-echoing codes in production-like behavior immediately, even before full Zavu wiring, by tightening the debug/default-code gate.

**Why first.** `SMS.md` §1 S2/S3 are account-takeover/default-code risks today. Slice 0 reduces exposure quickly.

**Files changed**
- `backend/supabase/functions/api/index.ts`
- `backend/supabase/functions/api/customer-phone.ts` (if it duplicates logic)

**Steps**
1. Introduce a single “debug allowed” decision:
   - Preferred: create a minimal temporary helper in a shared place (or duplicate carefully) that mirrors `debugAllowed()` intent from `SMS.md`: if any Zavu keys exist later, debug is false; for now, set debug true only when running on local stack OR `OTP_DEBUG=true` (and explicitly set `OTP_DEBUG=false` for hosted prod to disable).  
   - Concretely: replace `OTP_DEBUG_RESPONSE` logic so it is **not** true merely because `OTP_SMS_PROVIDER` is absent in the old sense. Use:
     - `const debugAllowedNow = isLocalStackOrExplicitOtpDebug();` where local stack is detected via `SUPABASE_URL` host being loopback or docker service name with no dot (match `echoMode()` logic in `staff-access.ts`) OR `Deno.env.get('OTP_DEBUG') === 'true'`.
2. In `/auth/otp/request` (index.ts):
   - Remove `console.log('[api] OTP for ...')` that prints the code.
   - Only return `debugCode` when `debugAllowedNow` is true; otherwise return `{ ok: true }` with no `debugCode`.
3. Set `OTP_DEFAULT_CODE` only when `debugAllowedNow` is true; otherwise empty (reject default code).
4. In `customer-phone.ts` `/me/phone/request`:
   - Keep returning `debugCode` only in debug mode (already gated by `OTP_DEBUG_RESPONSE` in current code path in that file? Inspect carefully: current code sets `OTP_DEBUG_RESPONSE` similarly; align to the same rule). Remove any code-printing logs.
5. Document/env notes: recommend setting `OTP_DEBUG=false` in hosted prod until Zavu is live (temporary safety). After Slice 1 lands, `debugAllowed()` becomes authoritative.

**Local gates**
- Local stack (`supabase start`) with no Zavu keys: debug behavior still works (code returned in response for local testing) if `OTP_DEBUG=true` or local detected.
- Hosted-style test (simulate by setting `SUPABASE_URL` to a dotted domain, no `OTP_DEBUG`): `/auth/otp/request` returns `{ ok: true }` with no `debugCode`; default code `1234` is not accepted.

**Commands (examples)**
- `cd backend && supabase start`
- Serve functions: `cd backend && supabase functions serve api --env-file supabase/.env.local`
- Quick curl tests against local API (adjust host/port as per your setup).

**Done criteria**
- No code is logged in customer OTP flows.
- No `debugCode` returned in hosted-style non-debug config.
- Default code `1234` not accepted outside debug mode.

---

### Slice 1 — Add `sms.ts` module (core, no route changes yet)

**Goal.** Introduce the shared Zavu sender module per `SMS.md` §3, with pure helpers testable in isolation.

**Files created**
- `backend/supabase/functions/api/sms.ts`
- `backend/supabase/functions/api/sms_test.ts` (Deno tests for pure helpers)

**Steps**
1. Implement in `sms.ts`:
   - `SmsError` with codes `sms_not_configured | sms_send_failed | sms_cap_reached`.
   - `smsConfigured()`, `isLocalStack()`, `debugAllowed()` (and optionally honor `STAFF_OTP_ECHO` alias for one release with a comment).
   - `firstNameOf(fullName)`, `toE164(phone)`, `verificationText(firstName, code)`.
   - `postToZavu(to, text)` using `fetch` + `AbortSignal.timeout(8000)`, headers `Authorization: Bearer ${ZAVU_API_KEY}`, `Zavu-Sender`, body `{to, channel:'sms_oneway', text}`. Use `ZAVU_API_URL` override or default `https://api.zavu.dev/v1/messages`.
   - `deliverCode(db, {phone, name, code, purpose})`: checks configured, checks cap (requires `sms_events` table — see Slice 2), sends, records outcome, throws `SmsError`.
   - `smsHttpError(error)` returning `HTTPException` 503 for not configured/cap reached, 502 for send failed.
   - `capReached(db)`, `record(db, ...)` using `sms_events`.
2. Implement `sms_test.ts` (Deno) for:
   - `firstNameOf` cases (names, accents, empty/null, long names).
   - `toE164('0779740511') => '+256779740511'`.
   - `verificationText` length sanity.
   - Optionally test `debugAllowed()` logic by mocking env (if structured for testability) — otherwise document as integration-tested.
3. Do **not** call Zavu in production code paths yet except through this module; do not wire routes in this slice except maybe exporting helpers.

**Local gates**
- `deno test` (or the project’s Deno test command for functions) passes for `sms_test.ts`.

**Commands (from repo root or `backend` as appropriate)**
- If using Deno locally: `cd backend/supabase/functions/api && deno test sms_test.ts` (adjust based on your Deno setup and permissions).
- Or run via Supabase/Deno toolchain if specified in project docs.

**Done criteria**
- Pure helpers covered by tests and passing.
- Module compiles/lints in the Deno/edge function context.

---

### Slice 2 — Add `sms_events` migration + ledger behavior

**Goal.** Persist attempt ledger for cap, observability, and abuse detection (no sensitive data).

**Files created**
- `backend/supabase/migrations/20261207130000_sms_events.sql`

**Steps**
1. Create migration exactly as specified in `SMS.md` §4.4:
   - Table `public.sms_events` with `id`, `created_at`, `purpose` (check constraint), `phone_last4` check, `outcome` (`sent|failed|cap_reached`), `http_status`.
   - Index on `created_at desc`.
   - RLS enabled; revoke all from public/anon/authenticated; grant select/insert/delete to `service_role`.
   - Comment.
2. Apply migration locally:
   - `cd backend && supabase db reset` (or `supabase migration up` depending on workflow). Prefer `db reset` in dev if safe to rebuild, but be aware it affects local data; follow project conventions.
3. Verify table exists and permissions are locked down (manual SQL checks).

**Local gates**
- Migration applies cleanly.
- As `anon`/`authenticated` (if tested), cannot access table (service role only by design).

**Commands**
- `cd backend && supabase start`
- `cd backend && supabase db reset` (or `supabase migration up`)
- Quick psql checks via `supabase db psql` or connect to local DB.

**Done criteria**
- `sms_events` table present with correct constraints/indexes/RLS/grants.
- `deliverCode()` can record attempts (verified in Slice 3 integration tests).

---

### Slice 3 — Wire staff OTP (`staff-access.ts`) to `deliverCode`

**Goal.** Replace webhook-only `sendSms`/`echoMode` path with `deliverOtp` using `sms.ts`; cover both apps (admin + erp) via shared routes.

**Files changed**
- `backend/supabase/functions/api/staff-access.ts`
- Optionally `backend/supabase/functions/api/index.ts` only if exports/registration notes change (likely not necessary)

**Steps (follow SMS.md §4.1)**
1. Import `debugAllowed`, `deliverCode`, `smsHttpError` from `./sms.ts`; export `throttle` and `clientIp` if not already exported (needed by other modules/tests).
2. Delete `echoMode()` and `sendSms()` and related header comments about webhook URL.
3. Replace all `echoMode()` usages with `debugAllowed()`.
4. Add `deliverOtp(db, phone, recipientName, otp, purpose)` helper:
   - If `debugAllowed()`: log `[staff] otp returned in echo mode` (no code), return.
   - Else call `deliverCode(...)` wrapped to throw `smsHttpError(error)`.
5. In `startChallenge`: add `recipientName` parameter (or derive as specified), call `deliverOtp` with purpose `staff_login|staff_signup|staff_recover` as appropriate.
6. Update callers (`signupStart`, login path, `recoverStart`) to pass names they already have.
7. In resend handler: load challenge payload/profile to resolve name; on success path behavior as today; on send failure, consider rollback strategy described in SMS.md §4.1 (delete new challenge row or restore `last_sent_at`) to avoid 60s lockout on failed send. Implement carefully to avoid breaking existing behavior.
8. Ensure challenge rows are not left in a “sent” state that blocks resend if send failed in the new flow (match SMS.md guidance).

**Local gates**
- Local stack with no Zavu keys: `debugAllowed()` true → challenge returns `debugCode` when echo applies (behavior preserved for local dev/tests).
- Existing staff-access tests still behave in echo/local mode (they rely on debug echo).

**Commands**
- `cd backend && supabase start`
- `cd backend && supabase functions serve api --env-file supabase/.env.local`
- `cd backend && npm test` (or run `staff-access.test.mjs` specifically) — expect existing echo-based tests to still pass.

**Done criteria**
- No references to old `STAFF_SMS_WEBHOOK_URL`/`sendSms` logic remain in `staff-access.ts`.
- Staff flows work in local echo mode.
- Send failures map to 502/503 via `smsHttpError` (verified by tests/stub in Slice 5).

---

### Slice 4 — Wire customer OTP routes (`index.ts`, `customer-phone.ts`) to `deliverCode`

**Goal.** Close S2/S3/S5/S6: stop echoing codes/leaking defaults in prod, send via Zavu when configured, enforce limits and “existing active customer only” rule for `/auth/otp/request`.

**Files changed**
- `backend/supabase/functions/api/index.ts`
- `backend/supabase/functions/api/customer-phone.ts`

**Steps (follow SMS.md §4.2, §4.3)**
1. In `index.ts`:
   - Replace `OTP_DEBUG_RESPONSE` and `OTP_DEFAULT_CODE` logic with `debugAllowed()` from `sms.ts` (or shared helper). Ensure default code `1234` exists only when debug allowed.
   - In `/auth/otp/request`:
     - Add throttles: per-IP (e.g. 20/hour) and per-phone per day (e.g. 10/day) using existing `throttle()`/`clientIp` patterns (export/import as needed from `staff-access.ts` or move shared helpers to a common module — prefer minimal refactor; document choice).
     - Look up existing active customer profile by phone (`role='customer'`, `status='active'`). If not found and not in debug mode, return `{ ok: true }` with **no** code stored/sent (D-S7). If in debug mode, you may still allow local testing behavior per SMS.md guidance — be precise: “For any other number the response is the same `{ ok: true }` and nothing is stored or sent.” (applies broadly); debug mode is for local dev convenience — clarify in code comments. SMS.md says “Only an active customer account gets a text…” and also shows debug returning `debugCode` in debug mode; read carefully and follow the text: in debug mode the example shows returning `debugCode` — so debug is a developer escape hatch (local). Apply rule consistently.
     - Remove `console.log('[api] OTP for ...')`.
     - Generate code (4 digits as today), insert into `phone_otp_codes` as before.
     - If debug allowed: return `{ ok: true, debugCode: code }` (no send). If not: call `deliverCode(db, {phone, name: recipient.full_name, code, purpose:'customer_otp'})`; on error delete the inserted row (no code nobody received) and throw `smsHttpError(error)`.
2. In `customer-phone.ts` `/me/phone/request`:
   - Add throttles (IP + phone/day) similar to above.
   - Use `debugAllowed()`; if debug allowed return `debugCode`. Else call `deliverCode` with `purpose: 'customer_phone'`, `name: profile.full_name`. On failure delete inserted row and throw `smsHttpError(error)`.
   - Remove any `console.log` of codes.
3. Ensure `/me/phone/verify` and `checkPhoneOtp` still work (they use `OTP_DEFAULT_CODE` from constants — update constants accordingly).
4. Consider moving `throttle` and `clientIp` to a shared module (e.g. `sms.ts` or `throttle.ts`) if importing from `staff-access.ts` creates awkward coupling; if doing so, keep changes minimal and update imports in `staff-access.ts` too.

**Local gates**
- Local echo/debug mode: customer OTP flows still return `debugCode` (or behave as before for local dev) so existing local tests/manual flows are not broken.
- Hosted-style simulation: no `debugCode`, default code rejected, unknown/non-customer numbers get `{ ok: true }` with no SMS and no stored OTP row (in non-debug mode).

**Commands**
- `cd backend && supabase start`
- `cd backend && supabase functions serve api --env-file supabase/.env.local`
- Run existing backend tests: `cd backend && npm test` (some may assume `debugCode` in local echo — verify they still pass).

**Done criteria**
- S2/S3 closed: no `debugCode`/default code in non-debug (Zavu-or-production-like) behavior.
- S5/S6 addressed: throttles + “no account → no send/store (non-debug)” behavior.
- S7 error mapping in place via `smsHttpError`.

---

### Slice 5 — Integration tests with Zavu stub + update existing tests

**Goal.** Verify the full send path, error paths, and that no sensitive data leaks; keep existing suites green in echo mode.

**Files created/changed**
- New `backend/tests/helpers/zavu-stub.mjs` (as in SMS.md §8.2)
- New SMS integration test file(s), e.g. `backend/tests/sms-integration.test.mjs` (naming flexible; follow project test conventions)
- Update `backend/tests/staff-access.test.mjs` and/or `backend/tests/api-contract.test.mjs` if they assert on old webhook env vars or on `debugCode` behavior assumptions that changed (review carefully)

**Steps**
1. Implement `zavu-stub.mjs`: simple HTTP server that records calls and returns configurable status.
2. Write tests per SMS.md §8.2 table (T-SMS-1 … T-SMS-13), adapted to your test runner (Node test framework used in `backend/tests/*.mjs`):
   - Start stub, set `ZAVU_API_KEY`, `ZAVU_SENDER_ID`, `ZAVU_API_URL` to stub URL (note: from inside local Supabase container the host may be `host.docker.internal`; ensure the stub is reachable from the function runtime — document how to run).
   - Verify request shape, headers, body format.
   - Verify responses: no `debugCode` when keys set; default code `1234` rejected; unknown/staff phones in customer flow do not trigger send; etc.
   - Verify error handling (500 from stub → 502 to client, row cleanup, `sms_events` entries).
   - Verify timeout behavior (T-SMS-8) is hard to test deterministically; consider a stub that delays past 8s or documents as manual.
   - Verify throttles/caps (T-SMS-9, T-SMS-10) — may need DB setup/cleanup.
   - Verify hosted-style config (T-SMS-11) — may require restarting function with different env; document if not automatable in current test harness.
   - T-SMS-12: assert no sensitive strings in captured logs/output (best effort in Node test context).
   - T-SMS-13: grep build outputs for `zavu` (can be a script/test step).
3. Update T-SEC-1 in `Auth/Auth_Test_Plan.md` context if it referenced `STAFF_SMS_WEBHOOK_URL` (note: this plan is for SMS.md work; coordinate with auth test plan updates in Slice 6).
4. Ensure existing suites still pass on local echo mode (no Zavu keys): `cd backend && npm test`.

**Local gates**
- All new SMS integration tests pass with stub.
- Existing `staff-access.test.mjs` and `api-contract.test.mjs` still pass (after any necessary adjustments).

**Commands**
- `cd backend && npm test`
- Run specific SMS test file once added, e.g. `node --test tests/sms-integration.test.mjs` (adjust to actual test command in `package.json`).

**Done criteria**
- T-SMS-1–7,9–11,13 covered by automated tests where feasible; others documented/manual.
- No regressions in existing backend tests.

---

### Slice 6 — Client/admin/erp app changes + copy/error handling

**Goal.** Apps stop showing debug codes in production builds, surface server messages clearly, and align copy with new backend behavior.

**Files changed (client-app)**
- `client-app/src/app/otp.tsx` — show debug box only in dev: `{__DEV__ && debugCode ? ... : null}`
- `client-app/src/app/add-phone.tsx` — gate debug display behind `__DEV__`
- `client-app/src/app/login.tsx`, `client-app/src/app/sign-up.tsx` — pass `debugCode` only in dev
- `client-app/src/lib/api/auth.ts` — update comments (debugCode only on local stack)
- `client-app/src/app/forgot-password.tsx`, `login.tsx`, `sign-up.tsx`, `add-phone.tsx` — surface `message` for 502 `sms_send_failed` / 503 `sms_not_configured` / `sms_cap_reached` (confirm catch paths)
- `client-app/src/lib/api/cutover-inventory.ts` — replace “No SMS provider yet (D12)” note

**Files changed (admin-web)**
- `admin-web/src/lib/staff-api.ts` — ensure server `message` surfaced for 502/503 cases
- `admin-web/src/components/Login.tsx` — copy: say “We texted a 6-digit code to …” (confirm existing behavior)

**Files changed (erp-app)**
- `erp-app/src/lib/staff-api.ts` — same error-message check
- `erp-app/src/app/(auth)/verify.tsx` — already gates debug behind `__DEV__` (verify)

**Local gates**
- Typecheck/build for each app as appropriate:
  - `cd client-app && npx tsc --noEmit` (or project command)
  - `cd admin-web && npm run typecheck && npm run build`
  - `cd erp-app && npx tsc --noEmit` (and `expo lint` if required by project rules)
- Manual sanity: in dev, debug code still visible when backend returns it (local echo). In a simulated prod build behavior, no debug code shown.

**Done criteria**
- No debug code shown in release/production builds.
- User-facing error messages for SMS failures/cap/not configured are clear (use server messages where appropriate).

---

### Slice 7 — Env/config, rollout docs, and operational runbook updates

**Goal.** Document and operationalize Zavu secrets, update `Auth/*` docs and other referenced docs per `SMS.md` §10.

**Files changed (docs/config notes)**
- `Auth/Auth_Operations_Runbook.md` — replace webhook vars with `ZAVU_API_KEY`, `ZAVU_SENDER_ID`, `ZAVU_API_URL`, `SMS_DAILY_CAP`, `OTP_DEBUG`; update behavior matrix to §2.3 of SMS.md; replace “SMS webhook contract” section with Zavu request; update env table and deploy steps.
- `Auth/Auth.md` — close O1 (Zavu).
- `Auth/Auth_Security.md` — update T19 to `debugAllowed()`; add T-S1..T-S10 mapping.
- `Auth/Auth_Test_Plan.md` — update T-SEC-1 to use Zavu stub.
- `Auth/Auth_Implementation_Guide.md` — `sendSms()` description becomes `deliverCode()` in `sms.ts`.
- `Google_Doc.md`, `Auth_Google_Client.md` (if they mention `OTP_SMS_PROVIDER`/`OTP_DEBUG=false`) — update per SMS.md §10.
- `Auth 2.md` §7 — point to `SMS.md` for option A.
- `client-app/src/lib/api/cutover-inventory.ts` — already touched in Slice 6; ensure note is final.
- `README.md` or other project docs if they mention old webhook vars (search and update).

**Env/local setup (do this when key is provided)**
- In `backend/supabase/.env.local` (git-ignored), add (only when you have the key):
  ```bash
  ZAVU_API_KEY=<paste_key_here>
  ZAVU_SENDER_ID=kd7fr16q3xdzh4k38tg2w523h98kqa0f
  # optional
  # ZAVU_API_URL=https://api.zavu.dev/v1/messages
  # SMS_DAILY_CAP=500
  # OTP_DEBUG=true  # only for staging echo, never production with keys set
  ```
- Restart `supabase functions serve api --env-file supabase/.env.local`.
- Confirm `.env.local` is not committed.

**Hosted rollout (high level, follow SMS.md §9)**
1. (If prod had customers) apply step 0 emergency changes (Slice 0) if not already done.
2. Apply `20261207130000_sms_events.sql`.
3. Deploy to staging with staging key or `OTP_DEBUG=true`; run T-SMS tests + manual.
4. Set production secrets via `supabase secrets set ...`, redeploy `api`.
5. Release app updates (Slice 6).
6. Monitor `sms_events` for failures/spikes.

**Done criteria**
- Docs updated to match implementation.
- Runbook reflects Zavu env vars and new behavior.
- No remaining references to `STAFF_SMS_WEBHOOK_URL`/`STAFF_SMS_WEBHOOK_TOKEN`/`OTP_SMS_PROVIDER` as the active mechanism (except historical notes if intentionally kept).

---

## 4. Verification checklist (from SMS.md §11, adapted)

- [ ] Every code generated in backend is sent via `sms.ts` with template `Hey <first name>, your Gabfix code is <code>`.
- [ ] Zavu request matches spec: POST, headers `Content-Type`, `Authorization: Bearer ...`, `Zavu-Sender`, `to` in `+256…`, `channel: "sms_oneway"`.
- [ ] `ZAVU_API_KEY`/`ZAVU_SENDER_ID` only in env/secrets; never in code/apps/git.
- [ ] With keys set: no `debugCode` in responses; default code `1234` rejected.
- [ ] Hosted without keys: 503 `sms_not_configured`, no echo.
- [ ] No logs contain code/text/full number/reply body; old code-logging lines removed.
- [ ] Customer requests for non-customer numbers send nothing, return same `{ ok: true }` (non-debug).
- [ ] Limits and daily cap enforced; `sms_events` records attempts without sensitive data.
- [ ] Client/admin/erp: no debug code in release builds; errors surfaced clearly.
- [ ] T-SMS automated tests pass alongside existing suites; docs updated.

---

## 5. Open questions / things to confirm with you (when key arrives)

These mirror `SMS.md` §12 and need answers/confirmation during rollout:
- Q1: Zavu reply format / message id worth storing in `sms_events`? (plan uses HTTP status only)
- Q2: Sender registration per environment?
- Q3: Staff outage fallback (second provider/email)? (not built)
- Q4: Add expiry/share wording to text? (default: keep exact format)
- Q5: Move customer codes to 6 digits? (not in this plan)
- Q6: Monthly budget → `SMS_DAILY_CAP` value?
- Q7: Non-Uganda numbers? (not supported)
- Q8: Android SMS User Consent API? (not built)

**Checkpoint B request:** when you paste the env.local API key variable(s), tell me:
- the exact variable name(s) you want set in `backend/supabase/.env.local` (I’ll use `ZAVU_API_KEY`, `ZAVU_SENDER_ID` per plan unless you specify otherwise),
- whether you want to test on local stack now (set in `.env.local`) or only configure secrets for staging/hosted later.

---

## 6. Suggested execution order (practical)

1. **Slice 0** (fast security fix) — can be done immediately.
2. **Slice 1 + Slice 2** — `sms.ts` + `sms_events` migration + Deno tests.
3. **Slice 3** — staff wiring (uses `sms.ts`).
4. **Slice 4** — customer wiring.
5. **Slice 5** — stub tests + adjust existing tests.
6. **Slice 6** — app changes.
7. **Slice 7** — docs + env/rollout notes; then do Checkpoint B with your key.

If you want, I can start implementing **Slice 0 now** (small, high-impact) and then proceed slice by slice, updating the progress doc after each step.