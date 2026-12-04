# Auth: Implementation Plan

**Companion to** [Auth.md](Auth.md) (the spec), [Auth_Implementation_Guide.md](Auth_Implementation_Guide.md) (the how-to), [Auth_API_Reference.md](Auth_API_Reference.md), [Auth_Security.md](Auth_Security.md), [Auth_Test_Plan.md](Auth_Test_Plan.md) and [Auth_Operations_Runbook.md](Auth_Operations_Runbook.md).

This plan answers *what we will do, in what order, with what acceptance and test evidence*, across the three surfaces in scope:
- **backend** — Supabase + the existing `api` edge function + one new migration
- **admin-web** — the admin dashboard (owner + manager + customer_relations surfaces)
- **erp-app** — the technician/staff app (all staff roles)

It does **not** touch the customer app (`client-app`) behaviour beyond the two documented guards in `index.ts`, and does **not** change any existing customer-facing test or screen. Those are explicitly out of scope in Auth.md §1 and protected by the regression checks.

---

## 0. How to read this plan

The Auth docs form a family with a deliberately asymmetric contract:

| Doc | Role in the family | Read it when… |
|---|---|---|
| **Auth.md** | The single source of requirements, roles, flows and design decisions; the index for the rest | You want to know *what* we are building and *why* |
| **Auth.md §9 (Traceability)** + this plan | The same requirements, re-expressed as a build and test roadmap | You are about to start work and want the sequence and the evidence |
| **Auth_Implementation_Guide.md** | Phase-by-phase build instructions with acceptance criteria | You are writing or verifying code, screen by screen |
| **Auth_API_Reference.md** | Exact wire shapes, status codes, limits | You are writing the client, or the edge function handlers |
| **Auth_Security.md** | Threat model, controls and the "rules you must not break" | You are touching `staff-access.ts`, the migration, or the auth screens |
| **Auth_Test_Plan.md** | Database, automated and manual test cases with IDs | You are running or writing the proof |
| **Auth_Operations_Runbook.md** | Config, deploy, rollout, day-to-day ops, SQL helpers | You are standing the feature up or operating it live |

This plan sits between the spec and the guide: it orders the work, names the gates, and records the traceability from requirement → phase → test. It does not repeat the screen specs (those are in the guide §6) or the wire shapes (those are in the API reference).

---

## 1. Current state (as read from the repository)

### 1.1 What already exists

- Four independent apps: `client-app`, `erp-app`, `admin-web`, `backend`.
- A single existing Hono `api` edge function in `backend/supabase/functions/api/index.ts`.
- Existing Supabase Auth, `profiles`, `role_capabilities`, RLS, audit, and the existing customer auth routes (`/auth/login`, `/auth/otp/verify`).
- An existing `phone.ts` helper in each app that enforces the Ugandan phone rule D25.
- A reference implementation draft in `gabfix-eco-staff-access.zip` (project root `gabfix-eco-main/`). Per Auth.md §8 and §3 of the guide, **it has never been run**. It has had syntax checks and a stubbed type-check; it has **not** had a real type-check, lint, migration applied, tests run, or any UI run. Treat it as a strong draft to verify, not as proven.

### 1.2 What must be created or changed

From Auth_Implementation_Guide.md §10:

**New files**
- `backend/supabase/migrations/20261201090000_staff_access_codes.sql`
- `backend/supabase/functions/api/staff-access.ts`
- `backend/tests/staff-access.test.mjs`
- `admin-web/src/lib/staff-api.ts`
- `admin-web/src/pages/Team.tsx`
- `erp-app/src/lib/staff-api.ts`
- `erp-app/src/components/auth/auth-shell.tsx`
- `erp-app/src/components/ui/password-field.tsx`
- `erp-app/src/app/(auth)/{sign-up,recover,verify}.tsx`

**Changed files**
- `backend/supabase/functions/api/index.ts`
- `admin-web/src/{App.tsx,types.ts}`
- `admin-web/src/components/{Login,Sidebar,Icon}.tsx`
- `admin-web/src/lib/auth.ts`
- `admin-web/src/styles/theme.css`
- `admin-web/tests/admin-smoke.spec.ts`
- `erp-app/src/store/auth.tsx`
- `erp-app/src/app/(auth)/sign-in.tsx`
- `erp-app/src/components/ui/text-field.tsx`
- `README.md`

### 1.3 What is deliberately deferred (open decisions from Auth.md §7)

| ID | Question | Status in this plan |
|---|---|---|
| O1 | Which SMS provider (ties to D12)? | Use the generic webhook contract. Build the adapter after the provider is chosen. Until then, local dev uses echo mode; staging may use `STAFF_OTP_ECHO=true`; production must have a real webhook. |
| O2 | Rotate or remove the master code after the first owner exists? | Leave it active but treat it as a root secret. Record the decision in operations when the first owner exists. |
| O3 | Sign-out other devices on recovery? | Not implemented (per spec). Document as residual risk. |
| O4 | Staff self-service phone change? | No. Manual DB change by an owner (Runbook §5.5). |
| O5 | "Remember this device"? | No. Every login requires the OTP (per spec). |

### 1.4 Environment assumptions

- Local development: Supabase local stack with echo mode on automatically. The master code lives in `backend/supabase/.env.local` (git-ignored).
- Staging: separate master code, echo permitted only with `STAFF_OTP_ECHO=true` set on purpose.
- Production: master code unique and private, echo off, real SMS webhook required. Fail closed (`sms_not_configured`) when there is no webhook and no explicit echo opt-in.

---

## 2. Sequencing principle

The spec is two-step by design (start → OTP verify → session). That means the earliest useful end-to-end signal is *not* "sign-up form submits", it is "a challenge appears and, in echo mode, a code is shown". Work is therefore sequenced so that the earliest phase that can be manually observed is Phase 1 + Phase 2 together on the backend, then Phase 9 / Phase 10 UI, then Phase 3–8 logic integrated against a running stack.

 Concretely:
1. Make the backend able to start and serve the new routes with echo mode, even before the UI calls them.
2. Make each app able to render the screens and call the routes, using echo mode for local verification.
3. Complete the edge-function logic for every flow.
4. Close the bypasses in `index.ts`.
5. Run the automated and manual test suites.
6. Rehearse rollout on staging per the runbook.

This avoids writing UI that calls routes that do not yet exist, and avoids writing route logic that has no observable surface yet.

---

## 3. Paths

Auth_Implementation_Guide.md §2 offers two paths. This plan assumes **Path A (verify and harden the reference implementation)**, because the zip is available and the doc explicitly recommends it. If the zip is not available or is unusable, the same plan applies with Path B (implement from the spec), using §4 phases 1–11 as the checklist.

On Path A, the first action is **§3 step 1 of the guide**: copy the files in §10 into the repo. From that point on, every subsequent step in this plan is "verify and fix what breaks", not "write from scratch". Where the reference implementation is incomplete or intentionally left for you to confirm (guide §9 adjustment checklist), this plan names the confirmation as a gate.

---

## 4. Workstreams

Three workstreams run in lockstep but have different entry points and gates.

### W1 — Backend (migration, edge function, tests)

**Goal:** the four new tables exist and are unreadable by clients; the new routes exist on the `api` function and behave per the API reference; the automated suite passes; the existing customer suite still passes.

Phases in build order (guide §4):

| Phase | What it is | Gate before moving on | Key test IDs | Security rules most relevant |
|---|---|---|---|---|
| 1 — Database | New migration, four tables, RLS on / no policies, `revoke … from anon, authenticated`, `staff_find_auth_user` security definer | `supabase db reset` succeeds from scratch; `anon` and `authenticated` cannot read the tables; `staff_find_auth_user` not callable by `authenticated` | T-DB-1, T-DB-2, T-DB-5 | D-A14, D-A9, rule R14, rule R9 |
| 2 — Edge-function core helpers | `staff-access.ts` with `registerStaffRoutes`, all helpers in guide §2 | T-AUTO-1 … T-AUTO-3 pass; code/OTP hashes differ across challenge ids; `sendSms` fails closed with echo off | T-AUTO-1, T-AUTO-3, T-SEC-4 | Rule R6 (no logging), D-A12, D-A13 |
| 3 — Sign-up (F1, F4) | `POST /staff/signup/start` + `completeSignup` | T-AUTO-2, T-AUTO-4, T-AUTO-5; concurrent redemption creates exactly one account | T-AUTO-2, T-AUTO-4, T-AUTO-5, T-AUTO-12 | D-A6, D-A7, D-A16, atomic claim |
| 4 — Sign-in with 2FA (F5) | `POST /staff/login` returns a challenge only | T-AUTO-6 (no tokens; direct Supabase password grant fails); T-AUTO-7 (wrong surface) | T-AUTO-6, T-AUTO-7, T-AUTO-19 | D-A7, D-A9, rule R2, rule R6 |
| 5 — Recovery (F2, F7) | `POST /staff/recover/start` + `completeRecovery` | T-AUTO-8, T-AUTO-9; used recovery code cannot be reused; code for A is useless with B's email | T-AUTO-8, T-AUTO-9, T-AUTO-15 | D-A10, rule R8 |
| 6 — OTP verify and resend | `POST /staff/otp/verify`, `POST /staff/otp/resend` | T-AUTO-2 (wrong OTP rejected); T-MAN-OTP-*; T-SEC-2 (5 tries lock) | T-AUTO-2, T-SEC-2, T-MAN-OTP-* | D-A11, rule R5, rule R11 |
| 7 — Owner routes (F3, F6, F8) | `GET/POST/DELETE /staff/codes`, `GET /staff/members` | T-AUTO-4 (plain code never listed); T-AUTO-10 (non-owner 403); T-MAN-TEAM-* | T-AUTO-4, T-AUTO-10, T-MAN-TEAM-* | D-A3, rule R7, rule R12 |
| 8 — Close the bypasses | Guards in `index.ts` for `/auth/login` and `/auth/otp/verify` | T-AUTO-11; existing `api-contract.test.mjs` still passes | T-AUTO-11, T-AUTO-20 | D-A9, rule R10 |
| 11 — Tests and docs | Keep `staff-access.test.mjs` passing; update `README.md` | All T-AUTO (existing + added) pass; README links Auth.md | T-AUTO-1 … T-AUTO-20 | — |

**Added automated cases to write** (guide §3 test table, "➕ add"): T-AUTO-5, T-AUTO-11, T-AUTO-12, T-AUTO-13, T-AUTO-14, T-AUTO-15, T-AUTO-16, T-AUTO-17, T-AUTO-18, T-AUTO-19. Each follows the existing file's style: throwaway accounts, unique emails/phones, cleanup in `after`, never seeded staff.

### W2 — Admin dashboard (owner + manager + customer_relations)

**Goal:** the admin dashboard can sign in owners, create accounts from codes, recover owner accounts, issue and revoke codes, view team, and correctly refuse non-owner access to the team page. The four-view `Login` component and the `Team` page behave per guide §6.1 and §6.2.

Files in scope (guide §9): `staff-api.ts`, `auth.ts`, `Login.tsx`, `Team.tsx`, `App.tsx`, `types.ts`, `Sidebar.tsx`, `Icon.tsx`, `theme.css`, `admin-smoke.spec.ts`.

Gates:
- `npm run typecheck` clean
- `npm run build` clean
- T-MAN-ADMIN-* pass on the local stack (echo mode)
- T-MAN-TEAM-* pass on the local stack
- Admin smoke test passes: after submitting credentials, reads the dev OTP from `[data-testid="debug-otp"]`, fills `#admin-otp`, submits

Exposure to security rules: rule R6 (never persist codes/OTP in client storage), rule R10 (show server messages verbatim, no new enumeration), guide §6.1 behaviour (challenge stays in memory only, cleared on start over, not cleared wrongly).

### W3 — Technician app (all staff roles)

**Goal:** the staff app can sign in, sign up from an invite code, recover from a recovery code, and complete 2FA. The four screens in `src/app/(auth)/` behave per guide §6.3. The auth store replaces `signIn` with the two-step challenge flow.

Files in scope (guide §10): `staff-api.ts`, `store/auth.tsx`, `auth-shell.tsx`, `password-field.tsx`, `text-field.tsx`, `sign-in.tsx`, `sign-up.tsx`, `recover.tsx`, `verify.tsx`.

Gates:
- `npx tsc --noEmit` clean
- `npx expo lint` clean
- T-MAN-ERP-* pass on a device or emulator
- No redirect flash after correct OTP (challenge not cleared immediately after `setSession`)
- `/verify` with no pending challenge redirects to `/sign-in`
- Expo version and conventions respected (guide ground rule 3): read `erp-app/AGENTS.md`, check `expo` major version in `erp-app/package.json`, read matching docs, use `npx expo install` for packages, never create/edit `ios/` or `android/`.

Exposure to security rules: rule R2 (no tokens from `/staff/login`), rule R5 (OTP destination never caller-supplied), rule R6 (no persistence of secrets; challenge in memory only), guide §6.3 behaviour (hooks before early return, dev-only yellow note only when `debugCode` present).

---

## 5. Order of work

The three workstreams are not fully independent because the backend must be able to start and serve the new routes before the apps can meaningfully call them, and because echo mode is the local verification mechanism. The recommended order is:

1. **W1 Phase 1** — migration. This is the only phase that must exist before any other phase can be tested against a real stack. Gate: `supabase db reset` from scratch.
2. **W1 Phase 2** — core helpers and route registration. Gate: the function serves; T-AUTO-1, T-AUTO-3, T-SEC-4 pass.
3. **W2 + W3 UI scaffolding** in parallel — the apps get `staff-api.ts`, the auth state changes, and the new screens. They call the routes, which at this point only need to *start* challenges (echo mode shows the code). This is the first point where a human can see a screen move to "Enter your code" with a visible code in echo mode.
4. **W1 Phases 3–7** — complete the logic for sign-up, sign-in, recovery, OTP, owner routes. As each phase lands, the relevant app screens stop being stubs and start passing their manual cases.
5. **W1 Phase 8** — close the bypasses. Gate: T-AUTO-11 and the customer suite still pass.
6. **W2 + W3 manual verification** — run T-MAN-ADMIN-* and T-MAN-ERP-* on the local stack with echo mode.
7. **W1 Phase 11** — keep the automated suite passing; update README.
8. **Operations rehearsal** — Runbook §3 (first deployment), §5 (day-to-day), §6 (rollout) on a staging project.

This ordering means we never write app code against routes that throw 500, and we never complete backend logic that has no screen to observe it.

---

## 6. Acceptance criteria, mapped to requirements

Each requirement from Auth.md §2 is satisfied by specific flows and decisions. This plan treats those as the non-negotiable acceptance criteria.

| R | What "done" looks like | Where it is proven |
|---|---|---|
| R1 | Entering the master code on the admin dashboard opens a sign-up page that creates an account with full administrator rights, same as the existing administrator | F1; W2 T-MAN-ADMIN-1/2/4; W1 T-AUTO-2; D-A1, D-A2 |
| R2 | Owner forgot credentials: same master code recovers the account and reinstates them in their position | F2; W2 T-MAN-ADMIN-9; W1 T-AUTO-9, T-AUTO-15; D-A10 |
| R3 | All other accounts created through the administrator; admin creates a code, gives it to the person; code assigned to a role | F3, F4; W2 T-MAN-TEAM-1/2/4/5; W1 T-AUTO-4; D-A3 |
| R4 | Person creates account with that code; system holds that person's account and information with the role the code carried | F4; W1 T-AUTO-4, T-AUTO-5; guide §4 Phase 3 AC |
| R5 | Same workflow on the technician app; no account without a code; code's role decides what the app shows | F4/F5/F7 on `erp`; W3 T-MAN-ERP-3/4/5/10/11; D-A2 |
| R6 | Forgot credentials: ask administrator for a random on-the-fly code, which lets them recover | F6, F7; W2 T-MAN-TEAM-7/8; W3 T-MAN-ERP-10; W1 T-AUTO-8 |
| R7 | 2FA: after entering the code, verify with OTP sent to the registered phone; access only after OTP verified | Two-step flow (D-A6), D-A7, D-A9, D-A11; W1 T-AUTO-6, T-SEC-2; W2 T-MAN-ADMIN-6; W3 T-MAN-ERP-5/8 |

---

## 7. Test coverage plan

The test plan is already written in [Auth_Test_Plan.md](Auth_Test_Plan.md). This plan adds *scheduling* and *ownership*, not new cases.

### 7.1 Automated

Run `ADMIN_MASTER_CODE=<value> npm test` in `backend` after each W1 phase that changes the edge function. Keep the existing `api-contract.test.mjs` passing by reseeding before it runs (the manual flows replace seeded accounts' Supabase passwords).

The "➕ add" cases in the test plan are part of this implementation, not optional extras:
- T-AUTO-5 (technician sign-up creates `technician_profiles`)
- T-AUTO-11 (staff profile with valid known password cannot sign in via customer routes)
- T-AUTO-12 (concurrent redemption creates exactly one account)
- T-AUTO-13 (revoked code can't be used; revoking a used code → 404)
- T-AUTO-14 (expired code can't be used)
- T-AUTO-15 (recovery refused for deactivated; master recovery reinstates owner)
- T-AUTO-16 (OTP lockout and resend timing)
- T-AUTO-17 (login email throttle)
- T-AUTO-18 (weak password rejected at start)
- T-AUTO-19 (legacy migration)

### 7.2 Security cases

Run T-SEC-1 through T-SEC-12 as a block after the backend is complete and before manual UI sign-off. T-SEC-4 is the critical one for production readiness: a hosted-style config with no webhook and no echo must return 503 `sms_not_configured` and create nothing.

### 7.3 Manual

Admin dashboard: T-MAN-ADMIN-1 through T-MAN-ADMIN-12, T-MAN-TEAM-1 through T-MAN-TEAM-11.
Staff app: T-MAN-ERP-1 through T-MAN-ERP-16, T-MAN-OTP-1.

Manual runs are the first place the screen specs (guide §6) are proven. They are also the point where the adjustment checklist (guide §9) gets real answers.

---

## 8. The adjustment checklist as part of the plan

Guide §9 lists ten items that the reference implementation intentionally leaves for you to confirm. Each is a gate, not a nice-to-have.

| # | Item | Gate |
|---|---|---|
| 1 | Gateway JWT check | Public `/staff/*` calls must reach the function. If the project uses new-style publishable keys and the function has JWT verification on, calls 401 at the gateway. Match how `client-app` calls `/auth/login`, or set `verify_jwt = false` for the `api` function in `config.toml`. |
| 2 | Type errors | Fix any real-type errors after copying the reference files (Context, Supabase row types, expo-router typed routes). Gate for W2/W3 typecheck. |
| 3 | `generateLink` / `verifyOtp` settings | Session minting reuses the magic-link exchange the customer OTP already uses. Confirm it works with the project's email settings. |
| 4 | Phone uniqueness | `profiles.phone` is unique. A customer with the same number blocks staff sign-up. Decide the policy per Runbook §7. |
| 5 | Existing sessions | Staff already signed in keep their refresh tokens and bypass 2FA until they expire. At rollout, sign them all out (Runbook §6 SQL). |
| 6 | Recovery does not end other sessions | Document as residual risk (Security §6). |
| 7 | Challenge cleanup | Expired challenges stay in the table. Add scheduled cleanup if volume grows (Runbook §8). |
| 8 | Throttle key behind proxies | Local requests share one `unknown` IP bucket. Confirm `x-forwarded-for` in production. |
| 9 | SMS adapter | Build the webhook receiver for the chosen provider (Runbook §4). Until then, hosted projects fail closed by design unless you opt into echo with `STAFF_OTP_ECHO=true` for staging tests only. |
| 10 | Deployed copy of seeded passwords | Do not leave `gabfix2026` accounts in production. |

---

## 9. Definition of done (integrated)

This is the guide §11 definition, restated as a single checklist with the traceability behind each line.

- [ ] Migration applies from scratch; auth tables unreadable by `anon`/`authenticated` (T-DB-1, T-DB-5).
- [ ] `staff_find_auth_user` not callable by `authenticated` (T-DB-2).
- [ ] All automated tests pass, including existing `api-contract.test.mjs` on a fresh `db reset` (T-AUTO-20), and the added cases T-AUTO-5 … T-AUTO-19.
- [ ] All security cases pass (T-SEC-1 … T-SEC-12), including T-SEC-4 (fail closed when no webhook and no echo).
- [ ] All manual cases pass on admin-web (T-MAN-ADMIN-*, T-MAN-TEAM-*) and erp-app (T-MAN-ERP-*, T-MAN-OTP-*).
- [ ] `npm run typecheck` and `npm run build` (admin-web) clean; `npx tsc --noEmit` and `npx expo lint` (erp-app) clean.
- [ ] No OTP, code, password or master code appears in any log, response (outside echo mode) or client storage.
- [ ] Echo mode is off whenever `STAFF_SMS_WEBHOOK_URL` is set, and on a non-local project with neither the webhook nor `STAFF_OTP_ECHO=true` sign-in fails closed with `sms_not_configured`.
- [ ] Adjustment checklist (guide §9) reviewed; each item resolved or recorded as accepted.
- [ ] Runbook rollout steps rehearsed on a staging project (Runbook §3, §6).
- [ ] Each requirement R1–R7 has a passing trace (this plan §6).
- [ ] README links Auth.md.

---

## 10. Risks and residual risks we are carrying

These are not blockers; they are the risks the spec already accepted, restated as things to watch.

- **Master code is a single secret.** Operate it as a root password; audit `staff_signup` with `via: master_code`; decide O2 when the first owner exists.
- **SMS 2FA is only as strong as the phone number.** SIM swap / phone loss is a real residual risk; document O4 (no self-service phone change) and consider an authenticator app later.
- **Pre-existing sessions at rollout.** Roll out the staff app first, then the admin dashboard, then cut over by ending all staff sessions (Runbook §6).
- **Phone uniqueness vs customers.** A customer with the same phone blocks staff sign-up; resolve manually per Runbook §7.
- **Degraded production if SMS is down.** 503/502 in function logs means staff cannot sign in; watch for it (Runbook §8).
- **Challenge rows accumulate.** Schedule cleanup (Runbook §8); acceptable at low volume.

---

## 11. What we are not doing in this plan

- Customer app behaviour changes except the two documented guards in `index.ts`.
- Any shared package between apps (architecture rule; guide ground rule 1).
- Any edit to an applied migration (guide ground rule 4).
- Any secret in code or git (guide ground rule 6).
- Any RLS policy on the four auth tables (guide ground rule 5; rule R9).
- Any modification of seeded accounts' data or `seed.sql` to make tests pass (guide ground rule 8).
- Decision O1 (SMS provider) — implemented as the generic webhook contract; adapter built after provider chosen.
- Decisions O3, O4, O5 — left as the spec states.

---

## 12. First concrete actions

If we are following Path A, the first actions are:

1. Copy the reference files in guide §10 into the repo (new and changed files as listed in §1.2).
2. Apply the migration locally: `cd backend && supabase start && supabase db reset`. Fix any SQL error.
3. Add `ADMIN_MASTER_CODE=<12+ random chars>` to `backend/supabase/.env.local`; serve the function with `supabase functions serve api --env-file supabase/.env.local`. Fix any Deno type/import error.
4. Run `cd backend && ADMIN_MASTER_CODE=<same> npm test`. Fix failures in `staff-access.test.mjs`.
5. `cd admin-web && npm install && npm run typecheck`. Fix type errors.
6. `cd erp-app && npm install && npx tsc --noEmit && npx expo lint`. Fix errors; restart `npx expo start` so typed routes regenerate.
7. Run the manual test cases on both apps.
8. Work through the adjustment checklist (guide §9).

If we are following Path B, replace steps 1–3 with "implement phases 1–11 in order per guide §4", using the same gates.

---

## 13. Reading order for the team

If someone is picking this up, the fastest non-redundant reading order is:

1. **Auth.md** — requirements, roles, flows, decisions, traceability. Stop at §8 if you only need the spec.
2. **Auth_Implementation_Guide.md §1 (ground rules)** and **§2 (choose your path)** — these are the rules that prevent wasted work.
3. **This plan** — sequence, gates, test scheduling, what is in and out.
4. **Auth_API_Reference.md** — only when writing the client or the handlers.
5. **Auth_Implementation_Guide.md §4 phases** — only when actually building or verifying that phase.
6. **Auth_Security.md** — before touching `staff-access.ts`, the migration, or the auth screens.
7. **Auth_Test_Plan.md** — when running or writing the proof.
8. **Auth_Operations_Runbook.md** — when standing the feature up or operating it live.

The "guide to them all" is Auth.md. This plan is the build and test map layered on top of it.
