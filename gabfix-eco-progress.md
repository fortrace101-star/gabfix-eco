# Gabfix Ecosystem Progress

Method and register of record: `Master_Watcher_Plan.md`.

| | |
|---|---|
| **Last updated** | 2026-12-16 |
| **Session (2026-12-16, Notifs & State)** | Built and verified (local stack, typecheck, Deno check) the Notifs & State work across ERP, client, Admin Web and backend: live Alerts + push pipeline (`events`/`event_recipients`/`push_deliveries`, `push-dispatch`, `push-receipts`), ERP realtime `LiveProvider`, role tabs and screens (admin Money · Staff · Activity, manager Dispatch · Approvals · Team, sales Leads · Follow-ups · Customers · Commission), Admin Web PWA + Web Push, and the sales workspace with notifications and follow-up reminders. The last three migrations were applied to production on 2026-12-16. Full record and percentages: `Notifs_State_Progress.md` (~69% overall). Real-device and production-browser checks are still open. |
| **Previous session (2026-11-29, M team)** | M landed: a booking now carries a team — one lead plus helpers — assigned together from the desk drawer and checked member by member against the same 30-minute turnaround, before and after existing jobs. The customer sees the whole team as circular avatars under **Technicians** in a horizontally scrollable row. The admin no longer fabricates `@gabfix.ug` customer emails, and booking chats show `Geoffrey (Customer)` / `Daniel (Gabfix Team)`. New RPC `assign_booking_team`; `backend npm test` is now **21/21** |
| **Previous session (K2)** | K2 landed: a technician now needs a 30-minute turnaround between assignments. `20261128200000_technician_turnaround.sql` adds `technician_turnaround_interval()` and `technician_schedule_conflict()`, and `assign_technician` refuses an assignment whose booking starts inside another job's finish + 30 minutes (or would leave less than 30 minutes before the next job). `GET /availability` and fixed-price booking capacity apply the same buffer; cancelled bookings and removed assignments no longer block. The refusal names the conflicting booking and its window; `backend npm test` is now **20/20** |
| **Earlier session (K1)** | K1 landed: desk-managed promo codes drive the client dashboard carousel and Promotions page, redeem at booking through `promo_apply`, and every profile has a shareable referral code whose friend is rewarded once their first booking completes. A corrective migration fixed shared-code redemption, the credit upsert index and the promo function; promo/referral contract tests bring the backend suite to 19 |
| **Earlier session (G1)** | G1: app payments now go through a provider-neutral gateway adapter with a fake provider, an intent is recorded before the customer approves, and the ledger row is written only by a replay-safe settlement function behind an HMAC-verified webhook; the audit-log and delete-account screens were also re-checked at 1280/1024 and in the Expo web build |
| **Earlier session (payments)** | App payments now reach the desk ledger (new `POST /bookings/:id/payments`) and were clicked through in the Expo web build, the ledger keeps the exact payment method (Visa/MTN/Airtel) instead of the retry key, registration now refuses a number that already has an active account, plus quote expiry + push delivery, accepted quotes visible to the assigned cleaner and the customer, client deposit/balance payment with a typed amount, assignment refresh on booking detail, and the ERP release-build crash fixed from `portal_fix.md` |

**Living document.** Ecosystem-level view across the three apps, the backend and the architecture
decisions. Updated at the end of every session that changes more than one area, and whenever a
milestone on the setup checklist closes.

| | |
|---|---|
| **Last updated** | 2026-11-26 (admin sign-in now has a Show/Hide password toggle, and customer account creation works locally again: the client `.env.local` had been pointing at the deployed API, which never echoes the development OTP, so `EXPO_PUBLIC_API_BASE_URL` is back on the local stack and the OTP screen refreshes the dev code after a resend; cash the cleaner records in the ERP now reaches the customer’s own dashboard and wallet as a confirmed cash payment, and service images can finally be uploaded from the admin catalogue; a job completed by the cleaner in the ERP now moves to Completed in the customer app; admin Bookings rows are clickable and open one dialog with the full booking and the cleaner assignment; the wallet's Pay balance drawer takes a typed amount up to the balance due, like the booking detail; in-app checkout/deposit/balance payments now write a `payments` row so the desk ledger sees them, verified by clicking the balance flow in the Expo web build, with the exact method kept in `provider` and sign-up refusing a number that already has an active account; quote expiry every 15 min and Expo push on quote send; accepted quotes show the assigned cleaner in the client and on the ERP dashboard; booking detail now re-pulls dispatch’s assignment; client part-payments accept a typed amount up to the balance due; ERP `env.ts` no longer reads `window.location` on native, which was crashing the release APK) |
| **Repository** | `gabfix-eco` — `client-app/`, `erp-app/`, `admin-web/`, `backend/` (independent folders, no workspaces) |
| **Branch / commits** | `main`, 34 commits (`6bb4dc8` last); the previous sessions' tree is committed, this session's G1 batch is uncommitted (see §7) |
| **Status legend** | ⬜ Not started · 🟨 In progress · ✅ Done and verified · 🚫 Blocked |
| **Session (2026-11-28, K2 technician turnaround)** | **K2:** the 30-minute turnaround is server-authoritative. `20261128200000_technician_turnaround.sql` adds the interval constant and a conflict reader that ignores removed assignments and cancelled bookings, then makes `assign_technician` raise a readable error naming the existing reference and its window. `GET /availability` drops a slot within 30 minutes of an existing job, and fixed-price `POST /bookings` uses the same buffered capacity. Verified: `backend npm test` **20/20**, including a 09:15–10:45 assignment → 11:00 slot and booking refused, 11:15 accepted, 12:00 slot bookable, and a direct RPC refused with “30 minutes between jobs”. No client/admin code changed. |
| **Session (2026-11-28, K1 promos/referrals)** | **K1:** `promo_codes`/`promo_redemptions`/`referral_credits` (migration `20261128160000`) hold campaign rules, seed `WELCOME20`/`CLEAN10`, expose active dashboard codes to the app and gate writes on `manage_catalogue`. `referral_assign_code`, `referral_claim` and a first-completed-booking trigger (`20261128170000`) issue a stable code and write a UGX 10,000 credit; `promo_apply` + `referral_redeem` (`20261128180000`) validate and persist redemptions. A corrective migration (`20261128190000`) allows one invite per friend under the same code, adds the credit upsert index, codes new profiles at insert, resolves claims against `profiles.referral_code`, recreates `promo_apply` without the non-existent `first_booking_only` column and adds `bookings.promo_code`/`promo_discount`. API: `GET /promos`, `GET /promos/:code`, `POST /referrals/redeem`, `GET /referrals` (masked friend phones), `GET /referrals/:code`; booking create claims a referral and applies the promo after the booking row exists, then saves the discounted total. Hourly/quote requests hold the code and redeem it when the desk quote is accepted. Client Home carousel and `/profile/promos` read live codes with the bundled list as fallback; `/refer` reads the live code/friends/credits and accepts a friend's code; review validates the code through the API and confirmation shows the server discount. Admin Promos reads/writes `promo_codes` directly with an App-carousel toggle, browser-verified by Playwright. Verified: `backend npm test` **19/19**, client `tsc` clean, admin typecheck + build, admin Playwright 1/1. Not verified: client device/browser pass of the carousel, promo and referral screens. |
| **Latest session (2026-11-28, G1 payments)** | **G1:** new `payment_intents` table (booking, customer, amount, method, kind, provider reference, retry key, status, expiry, linked payment) and two service-role functions — `payment_intent_settle()` is the only settlement path (requeues the amount, replay-safe, writes exactly one `payments` row) and `payment_intent_fail()` closes a declined or expired attempt. `backend/supabase/functions/api/payment-gateway.ts` is the provider-neutral adapter (`createIntent`, `verifyEvent`) with a fake provider that approves instantly unless `FAKE_GATEWAY_AUTO_APPROVE=false`, so a real provider is a module swap once D12 is decided. Routes: `POST /bookings/:id/payments/intents`, `GET /payments/intents/:id` and `POST /payments/webhook` (public, HMAC-SHA256 over `timestamp.body`, 5-minute skew, amount and reference matched). Client `recordBookingPayment` creates an intent, polls to settlement and reuses the attempt key on retry, so "Try again" cannot charge twice. **Follow-ups closed:** the audit page was re-checked at 1280 and 1024 (25 rows, no overflow) and the delete screen was opened in the Expo web build as `customer@gabfix.ug` with live blockers. The console Payments page now also lists pending and declined attempts from `payment_intents` with their provider reference (Failed tab and its count included) and orders the table newest first. Verified: `backend npm test` **15/15**, `client-app` tsc + eslint clean, `admin-web` typecheck + build and a headless-Chrome pass on `#/payments` with probe intents. Not verified: a real provider, wallet/tip intents, native device pass. |
| **Session (2026-11-28, first batch)** | Final implementation phase, first batch. **M2:** the console has an owner-only Audit log (`/audit`) with entity/action/actor/record/date filters, 25-row paging, an expandable before/after diff per row and a CSV export that reuses the current filters; reads go through three new security-definer functions (`audit_log_page`, `audit_log_tables`, `audit_log_summary`) because `audit_log` lost its `profiles` FK, and manager/customer roles get 403. **C2:** permanent customer deletion — `GET /account/deletion` reports blockers (upcoming bookings, unpaid balance, open cash dispute), `POST /account/delete` re-checks them, confirms the password through a real Supabase sign-in, blanks the profile/addresses/tokens/message text/review comments/booking name snapshots, keeps bookings, payments, referrals and audit, stores an HMAC phone code, and deletes the Auth user last so every session ends. The client Profile row now opens a full `profile/delete-account` screen instead of the local-only confirm. Verified: `backend npm test` 14/14, live API probe, headless Chrome on the audit page, admin typecheck/build, client tsc + eslint. Not verified: the client delete screen on a device or Expo web build. |
| **Session (2026-11-27)** | Booking chat (one thread per booking, created by the assignment trigger; customer and lead write, desk reads) and update badges on both tab bars — ERP Chat/Jobs/Cash and client Bookings/Messages — with per-booking stage beacons in the client. The ERP opens on Home, booking references are now `GBX-` + 10 alphanumerics, the order flow's back button steps back instead of prompting to save a draft (only stage one or the X does), cash handovers read red/green by state, and the admin console uses the company logo plus per-section nav badges. The local stack came back: the **edge-runtime container had exited**, so every `/functions/v1/api` call was 503; it is running again and the three unapplied migrations were applied with `psql -f`. |

Detail behind each figure lives in the per-area sources: `client-app/Gabfix_UI_Progress.md`
(per-page ledger; restored from its parent commit on 2026-11-24 after the committed copy was found
zero-filled), `Technician_App_Setup_Checklist.md` (the 42-item setup backlog),
`erp-app/ERP_Release_Readiness_Checklist.md` (ERP release gates and the EAS quota block),
`Full_App_Architecture_2.md` (decisions and schema),
`client-app/Client_App_Ecosystem_Alignment.md` (cross-app documentation/code alignment), and
`client-app/Phase_2_Unified_Implementation_Checklist.md` (the merged Phase 2 Stages 1–3 execution
checklist across client, backend, admin and ERP). This file summarises and links; it does not
restate them.

---

## 1. Where the project stands

| Area | What it is | Progress | Status | Evidence / blocker |
|---|---|---|---|---|
| **Architecture decisions** | 25 numbered decisions (D1–D25) | **72%** (18/25) | 🟨 | Decided: D1–D10, D13, D14, D15, D16, D17, D20, D24, D25. Open: D11 (late fees/tips/promos/referrals), D12 (payment + SMS provider), D18 (laundry), D19 (legacy data), D21 (live tracking), D23 (staff GPS trail). D22 (Vite + React console) is implemented but has no written decision text. Reconciled with the client alignment doc on 2026-11-25; the earlier “14/25” counted D13–D17 as open. Source: `Full_App_Architecture_2.md` |
| **Client app** (`client-app/`) | Customer Expo app, 40 page builds | **69%** (68.9% weighted) | 🟨 | All 40 page builds exist and pass tsc/lint; Phase 1 closed with a mock API, a style gate and the 360/390/430 dp gallery sign-off; 0 of 40 device-verified; 15 Jest suites / 112 tests pass; the Expo web build now accepts a quote into a confirmed booking and pays a 30 % deposit through `/payment/[id]` (verified in headless Chrome). Booking detail now shows the whole assigned crew under **Technicians** as circular avatars with names in a horizontally scrollable row, and booking chat titles use `Daniel (Gabfix Team)`. Source: its own progress doc |
| **Admin web** (`admin-web/`) | React 19 + Vite 7 SPA for admin, manager, customer relations | **~71%** of its checklist (5/7) | 🟨 | Audit log page (`pages/Audit.tsx` + `lib/audit.ts`) is owner-only and reads through `audit_log_page`/`audit_log_tables`/`audit_log_summary`: entity/action/actor/record/date filters, 25-row paging, expandable before/after diff and a CSV export that reuses the filters; browser-verified at 1440 (665 events, payments filter → 38 rows, 39-line CSV) with manager/customer refused 403 and re-checked at 1280/1024. The Payments page also lists pending and declined `payment_intents` (provider reference on the row, Retry/Reconcile on failures, Failed tab and its count now include real attempts) and orders the table newest first; browser-verified at 1440 with one pending and one failed probe intent.  Supabase Auth, role mapping (admin/manager/customer_relations→support), live bookings/items/assignments/addresses/profiles/technicians/payments/handovers/disputes, client typography; booking-form builder with version history published live against `service_form_definitions`; catalogue CRUD for categories and services (parent nesting, order, pricing mode, skill, popular rank/tag, image upload, active toggles) writes straight to `categories`/`services`; quotes/inspections queue (`pages/Quotes.tsx` + `lib/quotes.ts`) sends priced quotes, requests/schedules inspections, reads a submitted inspection report read-only and records accept/decline; approvals queue (`pages/Approvals.tsx` + `lib/approvals.ts`) confirms desk bookings, cancels with a reason and approves/declines cancellation requests through security-definer RPCs; catalogue browser-verified with category drag reorder and a pricing-mode change warning; shared modal portalled to `document.body`; promos now read/write live `promo_codes` (create, pause, App-carousel toggle), browser-verified end to end by Playwright (create → toggle off/on → cleanup); the booking drawer now assigns a whole team (one lead plus helpers) through `assign_booking_team`, and customer emails are no longer rewritten to `@gabfix.ug`; while rate card/settings/notifications remain mock; audit log, report export, browser a11y pass and deploy open |
| **ERP / technician app** (`erp-app/`) | Expo SDK 58 staff app, all roles, per-role screens | **~79%** (15/19 checklist items) | 🟨 | Foundation done: client-app tokens/fonts, auth gate, role-filtered tabs, live queries for jobs/schedule/cash/alerts/profile. Shell matches app-1 (65px flush tab bar, bell/avatar order, home hero, 16px/26-34px page titles); Alerts is a hidden route, not a tab. Jobs run On the way → Start → Complete with photos, cash on a job (`record_cash_payment`), cash+handover screen, AsyncStorage action queue replaying status/cash on reconnect, and Query cache persistence with a Profile "Waiting to sync" list. Inspection capture is in (`inspections/` list + `[id]` checklist, findings, measurements, hours/crew, photos to the private `inspection-media` bucket, `submit_inspection`) and the home screen counts visits waiting for a report. The release-APK startup crash is fixed: `src/lib/env.ts` reads `window.location` only on web, so a native build no longer throws before the first render. An accepted quote becomes `confirmed`, and once dispatch assigns it the ERP home/jobs query returns it for the assigned cleaner (checked against the local DB; no new ERP screen was needed). Booking chats now title the customer by first name, e.g. `Geoffrey (Customer)`. The laundry workspace is now in the ERP: a `laundry` tab with stage counts/search/shop takings, walk-in order entry with the price-list picker, order detail with the forward-only stepper, payments, no-VAT ticket and manual Ready message, plus price-list and machine screens; manager/admin see it read-only. Open: push (B11), native pass, dispute resolution, sales screens, the H1 sign-in browser pass |
| **Backend** (`backend/`) | Supabase local stack + migrations, seed, functions | **~89%** of M2 scope | 🟨 | M2 and C2 landed on 2026-11-28: `20261128120000_audit_log_view.sql` (owner-gated audit reads + entity list), `20261128140000_audit_log_summary.sql` (totals), `20261128130000_account_deletion.sql` (`account_deletions`, blocker/status functions, service-role-only `finalise_customer_deletion`) and `GET /account/deletion` + `POST /account/delete` on the Hono API. G1 landed on 2026-11-28: `20261128150000_payment_intents.sql` (`payment_intents` + RLS, `payment_intent_settle`, `payment_intent_fail`), `functions/api/payment-gateway.ts` (provider-neutral adapter, fake provider, HMAC callback verification) and `POST /bookings/:id/payments/intents`, `GET /payments/intents/:id` and `POST /payments/webhook`. `backend/tests/api-contract.test.mjs` is now **21 tests**, including the 30-minute technician turnaround and team assignment, owner-only audit reads/filters, the full deletion path, the payment intent/webhook contract, promo eligibility, referral issue/redemption, a fixed-price promo redemption at booking and a quote-held promo redeemed on quote acceptance. K1 promos/referrals landed on 2026-11-28: `20261128160000_promos_referrals.sql` (promo codes, redemptions, credit ledger, codes, RLS, seeds), `20261128170000_promos_referrals_api.sql` (claim/settlement), `20261128180000_promos_referrals_api.sql` (`promo_apply`, credits) and `20261128190000_promos_referrals_fixes.sql` (shared-code invites, credit upsert index, profile code default, function fixes); routes `GET /promos`, `GET /promos/:code`, `POST /referrals/redeem`, `GET /referrals`, `GET /referrals/:code` and promo/referral handling in `POST /bookings`. K2 turnaround landed on 2026-11-28: `20261128200000_technician_turnaround.sql` (`technician_turnaround_interval`, `technician_schedule_conflict`, `assign_technician` refusal) with matching buffers in `GET /availability` and booking capacity. M team assignment landed on 2026-11-29: `20261128203000_assign_booking_team.sql` replaces a booking's crew atomically (one lead, helpers, turnaround per member, omitted members removed, accepted statuses preserved).  43 migration files, 54 tables, RLS and audit triggers, capabilities/RPCs, private media buckets, catalogue seed mirrored to client and `npx supabase db reset` clean. Hono `api` is live locally for health/profile/auth/catalogue/services/search/availability/bookings/quotes/support/notifications. Auth batch added this session: `/auth/login`, `/auth/register`, `/auth/otp/request`, `/auth/otp/verify` (hashed `phone_otp_codes`, no SMS provider yet), `/auth/refresh`. Booking create enforces 3-hour lead + technician capacity, validates answers against the negotiated current form definition (409 `form_version_stale`), and writes the snapshot; `GET /services/:slug/form` resolves service-level then category definitions. `booking_media` + signed target/complete/refresh/delete with 10-item/25 MB/30 s/mime limits. Automated `backend/tests/api-contract.test.mjs` (19 tests) covers auth, media, booking, forms, cross-customer RLS, receipts RLS, quotes, support threads, notifications, payments, promos and referrals. `20261125160000_audit_log_actor_null.sql` drops the `audit_log.actor_id` FK so account deletion is not blocked by append-only audit rows. Catalogue reads, service detail/form and `POST /bookings` all drop services whose category is inactive. `20261125204000_quote_expiry_and_push.sql` adds `pg_cron` quote expiry, a `quotes` notification/push trigger, `queue_expo_push()` over `pg_net`, and `POST /device-tokens` registers a handset; `GET /bookings`/`GET /quotes` now include the assigned crew. Remaining: wallet/payouts, security/sessions, review routes, SMS delivery, real-device push delivery. D11 still decides the referral payout rail. |
| **Setup checklist** | `Technician_App_Setup_Checklist.md` | **34 of 49 done, 7 partial, 8 open** (re-checked 2026-12-19, C-5) | 🟨 | A1–A10, B1–B10, C1, C3, C4, C5, C6, D1, D2, F2, F3, F4 closed. Partial: `erp-app` foundation, `admin-web` mock reads, D3, D4, D7, B11 (no phone push yet), C7 (support row missing). Open: C2 (map link, form snapshot), C8, D5, D6, E1–E3, F1 (blocked on C-1) |

**Reading the numbers:** the 69% client-app figure is a weighted score across five tracks, where
"screen builds" (45% weight) is already 100% but device acceptance (15%) is 25% and backend contracts
(15%) are 19%. The three other areas are not on that rubric and are measured only against the setup
checklist, so an ecosystem-wide weighted percentage would be misleading. Use the row that matters for
the question being asked.

**Plan-register reading (2026-11-30, latest):** the architecture plan's §11.3 register tracks 28 work
items — 7 🟦 ready for verification (A1, A2, F1, C2, G1, H1, M2), 20 🟨 and 1 ⬜ (Z1 release pass).
With partial credit that is **14.25/28 ≈ 51% of the plan** (27 of 28 items touched at all, none
release-verified). H1 moved ⬜→🟦 on 2026-11-30 with backend tests, a live DB probe and an ERP web
export; its only open runtime evidence is the signed-in browser walkthrough and print. The plan's
remaining untouched batch is the release gate (Z1). Decision counts are still reconciled at
18/25 (see §1) — the earlier plan figure of 20/25 and this file's 14/25 were both wrong.

---

## 2. What has actually been verified

Only work with a passing check is listed here.

- **Promos and referrals (2026-11-28):** `cd backend && npm test` runs **19/19** against the local
  stack. The promo case reads `GET /promos` anonymously and finds `WELCOME20` flagged for the
  dashboard, validates it at UGX 100,000 for `home-clean` (valid, 20,000 discount), refuses the same
  code for `deep-clean` (`promo_wrong_service`) and an unknown code (`promo_invalid`). The referral
  case gets the customer's issued code from `GET /referrals`, refuses self-redemption, has a second
  fresh customer redeem it (`stage = joined`), refuses the duplicate, and reads the referrer's list
  back with the friend, stage and masked phone. The booking case creates a desk-style 10%
  carpet-clean code, books it for UGX 85,000, receives `valid` with an 8,500 discount, and reads back
  a 76,500 `total_price`, the stored code and exactly one redemption row. A quote case posts an
  hourly `WELCOME20` request, sees the code held at 0, prices the quote at 100,000, accepts it and
  reads back 80,000 with one 20,000 redemption. `client-app` `tsc --noEmit` is clean and `admin-web`
  typecheck + build pass; `admin-web` Playwright creates a promo, toggles its App-carousel switch off
  and on, and deletes the probe row (1/1). No device/browser pass and no booking-screen visual check yet.
- **Payment adapter + verified webhook (2026-11-28):** `cd backend && npm test` runs **15/15** against the local stack; the new case creates a 100,000 booking, refuses `cash` as an intent method (400) and another customer's attempt (404), opens a 40,000 MTN deposit intent which the fake provider settles instantly (201, `paid` 40,000, balance 60,000), repeats the same `Idempotency-Key` and proves one ledger row, refuses an over-balance 70,000 (400 `amount_too_high`), then inserts a pending intent the way a real provider leaves it: a callback signed with the wrong secret gets 401, the right signature settles it, the same callback replayed answers `replayed: true` with no second row, a 1,000 callback on a 10,000 intent gets 400 `amount_mismatch`, and a signed `failed` callback closes the intent with `failure_reason = Insufficient funds` and no payment row; reads are scoped to the customer (another customer gets 404). `client-app` `npx tsc --noEmit` and eslint on the touched file are clean. No real provider exists yet (D12 open), so only the fake path is exercised.
- **Payments page attempts + newest-first order (2026-11-28):** `admin-web` `npm run typecheck` and `npm run build` pass after `database.types.ts` was regenerated with `payment_intents`. Headless Chrome as `admin@gabfix.ug` at 1440 on `#/payments` with one `pending` and one `failed` probe intent: the failed attempt was the first row (provider reference, `Failed payment`, `Failed` chip, `Retry`/`Reconcile`, `Review failed (1)`), the pending attempt second (`Deposit`, `Pending`), then the ledger rows in descending `paid_at`/`created_at`; the Failed tab showed exactly the declined intent and the page logged no console or page errors. Probe intents were deleted afterwards.
- **Audit log + permanent deletion (2026-11-28):** `cd backend && npm test` runs **14/14** against the local stack, including new cases — `audit_log_page`/`audit_log_tables`/`audit_log_summary` answer 200 for the owner and 403 for manager and customer, entity + action filters hold, and the creation/update/delete totals add up; the deletion test registers a customer, refuses a wrong password (401), blocks while a confirmed booking exists (409, `upcomingBookings` 1), lets the same request through after the booking is cancelled (200, `bookingsKept` 1), then proves the sign-in is dead (401), the profile is `Deleted customer` with a null phone and `auth_user_id`, the booking snapshot is blanked and a 64-hex `phone_code` is stored. A live probe repeated the flow by hand with the same results. `admin-web` `npm run typecheck` + `npm run build` pass; the audit page was driven in headless Chrome at 1440 as `admin@gabfix.ug`: 25 rows, "Showing 1–25 of 665", 9 entities / 174 deletions, an expanded 2-field diff, the payments filter returning 38 rows, a 39-line CSV with the same filter, table `1078/1078` and no console or page errors. `client-app` `npx tsc --noEmit` and eslint on the touched files are clean.
- **Booking chat, badges and booking references (2026-11-27):** the local stack is back. `supabase_edge_runtime_backend` had exited with code 255 (Docker `Exited (255)`), so Kong answered `503` on `/functions/v1/api/*`; restarting the container gives `health = 200`. `20261126150000_service_landing_copy.sql`, `20261127120000_booking_chat.sql` (9 threads backfilled) and `20261127130000_booking_reference_format.sql` were applied with `psql -f` (the CLI ledger still lists the psql-applied 2026-11-25/26 migrations as unapplied, so `migration up` is not safe here). Evidence: `backend` `npm test` 12/12 pass against the live stack; a real `POST /bookings` as `customer@gabfix.ug` returned `201` and its row carried `GBX-KSXUSMIWUF` (the probe booking and script were deleted); `GET /threads` returned `200` with 3 threads and `viewerId`; `select public.new_booking_reference()` returns a 10-character code. `erp-app` and `client-app` `tsc --noEmit` are clean, `client-app` eslint on the touched files is clean, `jest src/store/__tests__/sync-from-server.test.ts` passes 6/6, and `admin-web` `tsc -b` + `npm run build` pass. Badge counts, beacons, the logo rendering and the cash colours were **not** seen running in a browser or on a device.
- **Client app:** `npx tsc --noEmit`, `npx expo lint`, `npx jest --runInBand` (13 suites / 105
  tests) all pass. Scripted headless-Chrome passes cover 13 page flows at 390 × 844, most recently
  the booking sheets and the address action menu (E7), with no console errors. No real-device pass
  exists, so no page is marked ✅.
- **Client app, Phase 1 close (2026-11-24):** `npx tsc --noEmit`, `npx expo lint`, `npx jest
  --runInBand` (15 suites / 112 tests) and `npm run check:style` pass. `mock/server.mjs` answered
  health, search, booking, idempotent replay, tracking and the OTP error case over HTTP. The `/dev`
  gallery was captured at 360 × 800, 390 × 844 and 430 × 932 with `scrollWidth === innerWidth` at
  every width. D25 phone tests cover `07` storage, display and masking; fixed-price and inspection
  stage tests were added. `erp-app` and `admin-web` typecheck with their copied D25 helpers.
- **Backend contract suite (2026-11-25):** `cd backend && npm test` (`node --test`) runs 12 tests against the local stack and all pass — auth login by email/phone, register 201/duplicate 409, OTP throttle/wrong-code/verify/refresh/replay, media validation (11 items, 30 MB video, 60 s video, gif), signed upload→complete→refresh 409→delete, another customer sees no media and gets 404 on the booking, receipts desk 201 / customer 403 / wrong `issued_to` 403, support one conversation per customer (D13) with an isolated thread, quotes visible to the booking customer and desk only, notifications read/mark-read owned by the customer. Fixtures are removed in `after`; a post-run query showed 0 fixture profiles, conversations, messages, notifications, quotes, media and OTP rows. `client-app` `tsc --noEmit` passes after the media/auth/form client changes.
- **Admin form builder (2026-11-25):** `admin-web` `npm run typecheck` and `npm run build` pass. The publish path was driven through the local REST/API as `admin@gabfix.ug`: v1 retired, v2 inserted 201, `GET /services/home-clean/form` returned v2, then v1 restored — the DB/RLS/API half is proven, the page itself was not clicked through in a browser.
- **Admin catalogue CRUD (2026-11-25):** `admin-web` `npm run typecheck` and `npm run build` pass; `backend` `npm test` 12/12. Against the same REST/RLS surface the page uses, signed in as `admin@gabfix.ug`: temporary category insert 201 → update 200, service insert 201 (quote) → update 200 (fixed, UGX 120,000), public `/catalogue` then served both; `service-icons` upload 200, public read 200, delete 200; temp rows/objects removed. Hiding the `outdoor` category removed its two services from `/catalogue` and returned 404 on `/services/pavers-laying`; restoring it brought both back (200). The new page itself was not clicked through in a browser.
- **Console browser pass and a realtime defect (2026-11-25):** `admin-web` `tsc -b` + `vite build` pass. Headless Chrome as `admin@gabfix.ug` on the running dev server: the topbar pill read `Live`; **Job costs** showed its KPIs, queue and margin table, picked up a cost written from another session through realtime in ~3 s without pressing Reload, opened the approve modal and approved it (`job_costs.status = approved` in the DB); **Support** listed the probe thread with its unread count, opened it and sent a reply from the composer (`support_messages` gained the body, thread moved to `waiting_on_customer`); **Quotes & inspections** renders without the desk's accept/decline buttons. One real defect found and fixed: `lib/live.ts` reused the fixed channel topic `console-operations`, and `supabase.channel()` can hand back the channel that is still leaving (React 19 double-mounts effects in dev), so the console showed “Live” while no events ever arrived — each subscription now gets its own topic and both an in-page channel and the page's own subscription received `INSERT` events afterwards. Probe cost rows, the probe conversation and all temporary scripts were removed, and the headless profile was deleted.
- **Customer decides on a quote (2026-11-25):** `client-app` `tsc --noEmit` clean and `jest` 15/15 (112 tests); `admin-web` `tsc -b` + `vite build` pass. `POST /quotes/:id/respond` driven as `customer@gabfix.ug` against a `quoted` probe quote: `accept` → 200 with quote `accepted`, `responded_at` set, booking `confirmed`, `total_price` 95,000 and a `requested → confirmed` history row (“Customer accepted the quote.”); replay `accept` 200 idempotent; `decline` after accept 409 `quote_not_ready`; another/unknown quote 404; bad action 400. Probe booking, quote and history row deleted. The desk's Mark accepted/declined buttons and their write are gone from the console, and Bookings → Requests now lists server and legacy requests together, newest first, with accepted ones leaving the list. Not clicked through in the app or a browser.
- **Quote-request pipeline, job costs, support inbox and live console (2026-11-25):** `client-app` `tsc --noEmit` and `jest` (15 suites / 112 tests) pass; `admin-web` `npm run typecheck` and `npm run build` pass after regenerating `src/lib/database.types.ts` from the local stack. Migrations applied with `psql -f` (all `CREATE`, exit 0): quote-request trigger + backfill, job costs/commission, the 12-table `supabase_realtime` publication, and `job_cost_lines`. Verified against the same RLS/RPC surface the new pages call, signed in as `admin@gabfix.ug`: `GET /quotes` returned the enrichment (`bookingReference`, `serviceName`, `scheduledStart`, amount) for a booking the desk can see; `add_job_cost` → `job_cost_overview` (pending 1, commission held) → `decide_job_cost` approve → overview (costs 15,000, margin 12,000, pending 0) and `job_cost_lines` named the approver; the support queue listed a probe thread, its messages read, a desk reply inserted and the status moved to `waiting_on_customer`. Two defects surfaced this way and were fixed in place: `job_cost_overview` used `max(uuid)` (invalid) and `decide_job_cost` assigned text to a `cost_status` column. Probe cost rows and the probe conversation were deleted. The new pages themselves (Costs, Support) were **not** clicked through in a browser, and no device pass exists.
- **Admin quotes, inspections and catalogue browser pass (2026-11-25):** `admin-web` `npm run typecheck` and `npm run build` pass. Headless Chrome as `admin@gabfix.ug` against the running dev server and local stack: created category “CDP Check”, created “CDP Service” in it, toggled it hidden (toast + grey switch), filtered by “CDP” (1 quote/service shown), and dragged categories so `display_order` became 10–70 in the new sequence, after which the tree re-rendered (seed order restored afterwards). On `/#/quotes`, a seeded `requested` quote for `GBX-DUE1` was priced at 180,000 and sent (status `quoted`, `quoted_at`, amount and coverage rendered), an inspection was requested and then scheduled with Daniel Cleaner for 27 Nov 10:30, and the already-quoted `GBX-LEAD` booking rendered its 250,000 sent block with expiry. Every request returned < 400 and no console exceptions were logged. Two defects were found in this pass and fixed: the shared `Modal` is now portalled to `document.body` (the `.page` animation transform made the fixed backdrop page-sized and pushed tall editors below the fold) and the catalogue price column no longer wraps “UGX 45,000/hr”. All quote, inspection and temporary booking-item fixtures were deleted afterwards.
- **Inspection video, addenda and two desk fixes (2026-11-25):** `admin-web` `tsc -b` and `erp-app` `tsc --noEmit` pass. The ERP capture card is now "Photos & video" (`inspection-evidence.tsx`, `inspection-media.ts`) with a library video pill capped at 90 s; videos land in the same private bucket with `kind='video'` and the quote report plays them inline. Submitted reports stay locked, so the desk records corrections as `inspection_addenda` from the quote modal (admin/operations; the existing policy guards it) and the ERP report shows them in a "From the desk" card. The Bookings table shows the whole crew (`+ Moses Electric`) and the active inspection state (`Inspection report in · 04 Dec`). Defects found while testing: "Mark remitted" was refused by the `handovers insert` policy because the console inserted directly — it now calls a new `confirm_cash_handover` RPC (`confirm_cash` capability, stamps `confirmed_by`), verified from the console (row `Settled / Remitted`) and refused for a technician `42501`; and reassigning the same technician failed on `job_assignments_booking_id_technician_id_key` (also on the one-lead index) — `assign_technician` now updates the existing row, revives a removed one and hands the lead over, verified repeat/swap/revive through both the console and REST. Evidence screenshots taken for the ERP report, the addenda card, the Bookings crew column and the quote modal; fixtures, probe media and probe rows removed. No native pass, so neither picker was clicked.
- **Inspection evidence and dispatch from approvals (2026-11-25):** `admin-web` `tsc -b` + `vite build` and `erp-app` `tsc --noEmit` pass. The ERP capture screen now has a Photos card (camera or library → private `inspection-media` bucket at `<inspection_id>/<file>` + an `inspection_media` row, deleted again if the row insert fails) and measurement fields that submit `{"Floor area (m²)":"68","Rooms":"4","Ceiling height (m)":"2.8"}`; a submitted report renders them read-only. The admin quote modal signs those photos and shows them as thumbnails next to the checklist, notes and measures. The approvals confirm dialog gained an optional technician picker: confirming `GBX-APV1` with Daniel Cleaner chosen left the booking `confirmed`, one `job_assignments` row (`lead`, `assigned`) and the history row, and a failed assignment reports separately without hiding the confirmation. Browser evidence: ERP detail filled and submitted through the UI, desk modal screenshot with the photo and measures, approvals dialog screenshot. The photo upload/insert path was exercised with the component's own calls as `tech1@` (upload 200, row inserted with `uploaded_by`, signed read 200) because a file picker cannot be driven headlessly; fixtures, probe row and probe object were removed. No native pass.
- **Approvals, inspection capture and the two reported defects (2026-11-25):** `admin-web` `npm run typecheck` and `npm run build` pass; `erp-app` and `client-app` `tsc --noEmit` pass. Headless Chrome as `admin@gabfix.ug` on `/#/approvals`: confirmed `GBX-CNF1` with a note, cancelled `GBX-CXL3` with a reason, approved `GBX-CXL1`, declined `GBX-CXL2`; the DB ended with the two statuses, both `cancel_reason`s, the requests `approved`/`declined` with `decision_note`, and three `booking_status_history` rows. On `/#/catalogue`, switching a service from fixed price to hourly refused the first save with `.form-warning` and a `Save anyway` footer (Cancel left `fixed`/85,000), and `Save anyway` persisted `hourly`/50,000 (reverted afterwards). On `/#/quotes`, a submitted inspection rendered read-only with checklist chips, findings, 4.5 h × 2 and the state report. The ERP web export was driven as `tech1@gabfix.ug`: `/inspections` listed one open visit and one sent report, the capture screen flagged a checklist item, saved findings with 4 h/2 cleaners and submitted, after which the inspection was `submitted` and its quote `inspected`; `Complete job` on `GBX-DUE1` left the DB at `completed`. Two defects reported by the user were fixed: every device-local address id (`home`, `work`, `ntinda`, `addr-…`) was rejected by `POST /bookings` with 403 and the client replaced the server message, so quote requests failed — the API now resolves or saves a real `addresses` row and the client surfaces `error.message` (verified over REST: `ntinda` + a new street each created one row, re-submitting reused it, a real owned address still worked); and the ERP sign-in disabled its inputs while a request was in flight and never timed out, so a slow request froze both fields — the fields now stay editable, the request times out after 20 s with a message, the password field has a show/hide toggle, and completing a job confirms and returns to the job list. All fixtures and probe rows were deleted; `GBX-DUE1` and `GBX-LEAD` are back to `in_progress`. No native device pass, so the reported device behaviour could not be reproduced there.
- **ERP app:** `npx tsc --noEmit` and `npx eslint src` clean (the pre-existing template error went
  with the deleted `app-tabs`). The web export served locally was driven through the Chrome DevTools
  protocol against the local stack: `/` redirects to `/sign-in`; `tech1@` signs in and lands on
  `/jobs` with its 3 assignments; `desk@` gets only Jobs/Alerts/Profile and the desk-wide list;
  `manager@` gets the full tab set; a card tap opens `/jobs/<id>` with customer, phone and address;
  cash, alerts and profile render; Sign out returns to `/sign-in`. No console errors. The job
  status flow was then driven the same way on `GBX-DUE1` (Standard home clean, hourly): On the way →
  In Progress → billed `2` hours → Completed, with `bookings.billed_hours = 2.00`, new
  `booking_status_history` rows, and the action bar swapping per status; demo state restored after.
  Sign-in from a LAN address was also fixed and verified: `src/lib/env.ts` rewrites the loopback
  Supabase URL to the page/Metro host, so `http://192.168.1.196:8082` signs in against
  `192.168.1.196:54321` (all 200s, lands on `/jobs`). Not verified: the native runtime (fonts,
  splash, tab bar) — no device or simulator run yet.
- **ERP shell, latest pass:** `/` → `/home` as `tech1@`; home hero shows "Hello, Daniel Cleaner",
  stats 0/1/1, the next job and quick actions; tab bar renders Home · Jobs · Schedule · Cash ·
  Profile (65px, flush to the bottom, same metrics as app-1) and the bell opens `/notifications`
  without giving Alerts a tab slot. Jobs list segments read Today · 0 / Upcoming · 1. The photo
  card compiles and queries `job_photos`; camera/library capture itself still needs a device.
- **ERP parity + cash, latest pass:** measured against app-1 in the same 500×805 headless viewport —
  avatar 36×36 at (400,18) with the bell after it, hero text at exactly app-1's offsets ("Hello,"
  14/20 at 16,12 · name 20/28 at 16,32), page titles at 16,16 in Poppins 26/34 with the subtitle at
  16,54, and both tab bars at left 0 → bottom 805, 65px tall, radius 0, 1px top border. Login lands on
  `/home`; bell → `/notifications`. Recorded UGX 5,000 cash on `GBX-DUE1` as `tech1@`: a `payments`
  row with `method = cash` and the detail chip flipped to “paid” (test row deleted); `/cash` renders
  today's total, the payments list and the handover form.
- **Admin web:** `npm run typecheck` passes; in the browser the active sidebar item computes to
  `rgb(247, 235, 21)` and Overview renders the gradient hero with greeting and four stats.
- **Admin web:** `npx vite build` → 54 modules, built in 11.65s; `npm run typecheck` clean, both
  after the alias repair.
- **Backend:** all containers healthy; `npx supabase db reset` applied migrations
  `20261123120000`–`20261124130000_catalogue_keys` plus `seed.sql` cleanly. Earlier REST/RLS/RPC smoke
  remains valid for prior baseline; this session added local smoke: availability subtraction with a
  temporary assigned booking (10:00–12:00 Kampala blocked 09:00/10:00/11:00, surrounding slots free),
  booking create 201 for a free slot, idempotent replay same booking/id, 409 for <3h lead, 409 for
  occupied slot, 400 for unknown form field, 400 for missing required form field, 201 valid form
  booking with `booking_form_snapshots` row, and cleanup of all temp probe rows/keys.
- **Backend, 2026-11-25 media + receipts pass:** `db reset` clean through
  `20261125120000_booking_media`. Media smoke: `POST /bookings` with one image returned an
  `uploads` target; PUT to the signed URL 200; `/complete` 200 (`status = uploaded`); `/refresh`
  409 `already_uploaded`; `DELETE` 200. Limits: 11 items 400, 30 MB video 400, 60 s video 400,
  `image/gif` 400. Receipts: desk insert for the booking's customer 201; customer insert 403;
  desk insert with another customer's `issued_to` 403; desk read 200. Smoke bookings, media row,
  receipt and idempotency keys deleted; seed bookings unchanged. `admin-web`/`erp-app` DB types
  regenerated; admin `queries.ts` now skips laundry payments without `booking_id`; both
  `tsc --noEmit` pass.
- **App payments registered (2026-11-26):** every in-app checkout, deposit and balance payment was
  local-only — `store/bookings.ts` wrote AsyncStorage, the API had no payments route and the admin
  Payments page reads `payments`, so `GBX-6D117E` had 0 payment rows after a deposit. New
  `POST /bookings/:id/payments` (reference or UUID, ownership check, balance guard, idempotency key,
  service-role insert because customer RLS cannot insert payments) and `recordBookingPayment` on
  the client; `/payment/[id]` only reports success once the row exists. Verified against the local
  stack: 201 + one row, replay reuses it, over-balance 400; probe booking deleted. `client-app`
  `tsc --noEmit` + pricing/wallet 22 tests pass. Payments made before this change stay local-only.
- **Payment click-through + ledger method + duplicate accounts (2026-11-26):** the balance flow was
  driven end to end in the Expo web build (headless Chrome, real `customer@gabfix.ug` session,
  seeded `GBX-DUE1`): booking detail → "Pay balance" → Visa card → simulated approval, ending on
  “Balance paid. Receipt available.” with a real row (`20,000`, `app`, `visa_card`, key in
  `provider_reference`) and the booking settled at 90,000. That click-through exposed a defect:
  the route stored `key:<Idempotency-Key>` in `payments.provider`, so `admin-web` labelled every
  in-app payment “MTN MoMo” (it read the method regexes against the key). `provider` now holds the
  exact method and the retry key lives in `provider_reference`; verified by a probe booking with
  `visa_card` (new row, then replay by key returned the same payment id) and the probe was deleted.
  Also: `POST /auth/register` now rejects a number that already belongs to an active profile with
  409 `account_exists` before any Auth user is created (checked on both `0772…` and `+256…` forms).
  The DB already forced `07XXXXXXXX` plus `UNIQUE (phone)`, so that guard mainly replaces an
  orphan-Auth-user 400 with a clear message; same person with a *different* number stays
  undetectable without verified phone/email (D12). Backend 12/12 tests, client `tsc` clean. The
  deposit paid on `GBX-6D117E` before the fix is still only in the phone's storage.
- **Quote acceptance, assignment and deposit (2026-11-26):** probe quote for Alice accepted in the
  Expo web build: quote `accepted`, booking `confirmed`, total 250,000, history row “Customer
  accepted the quote.”, and the local booking carried `cleanerName: Daniel Cleaner`. The detail
  screen showed “Confirmed / Daniel Cleaner”, the deposit sheet offered UGX 75,000, and the
  simulated authorisation left `paid 75,000`, `balance 175,000`, `depositPayment` in the store.
  The ERP home query (`ACTIVE_STATUSES` + `job_assignments.technician_id`) returned the confirmed
  booking for Daniel. DB trigger + expiry: sending a price wrote the notification and `pg_net`
  reached `exp.host` (200; fake token rejected), `expire_stale_quotes()` closed 1 stale quote and
  notified the customer, and `cron.job` has the 15-minute schedule. `POST /device-tokens` returned
  201, 400 for a bad platform/missing token and 401 anonymously, and reassigned an existing token to
  another account. Probe booking, quote, assignment and tokens deleted afterwards. `client-app`
  `tsc --noEmit` + 112 tests, `erp-app` `tsc --noEmit`, `backend` 12 contract tests pass.
- **Admin deploy + merged duplicate accounts (2026-11-26):** the Vercel build of `admin-web` failed in
  `vite:esbuild` with `failed to resolve "extends":"expo/tsconfig.base" in client-app/tsconfig.json`.
  esbuild reads the nearest `tsconfig.json` for every file it transforms, and the shared
  `client-app/src/config/*` sources pull in the mobile tsconfig, which extends a package that only
  exists where the mobile app's dependencies are installed. `admin-web/vite.config.ts` now passes
  `esbuild.tsconfigRaw` explicitly so esbuild never reads that file; `npm run build` passes both
  normally and with `expo/tsconfig.base` hidden, which is what the deploy environment looks like.
  The three duplicate customer profiles were merged into one (`prhymemanuel@gmail.com`, phone now
  `0779740511`): bookings, addresses, quotes and idempotency keys moved over, the two older Auth
  users (`manuelbagoole@`, `manuel_bagoole@`) deleted. `POST /bookings/:id/payments` was re-checked
  against the local stack with a probe booking (201, one row, `provider` = method, balance returned)
  and the probe rows deleted; `GBX-988A7A` still reads 630,000 in the app only because its 270,000
  deposit predates the ledger route and has no `payments` row yet.
- **Ledger backfill + payment kind (2026-11-26):** the two confirmed bookings now match the app. A
  270,000 MTN deposit was inserted for `GBX-988A7A` (900,000 total → 630,000 balance) and a 750,000
  Airtel payment for `GBX-6D117E` (750,000 total → settled); both as `method = app` with the exact
  provider in `provider`, `recorded_by` the customer, `provider_reference` a `backfill-2026-11-26-*`
  key. The desk also labelled a partial balance payment as "Deposit", because it only compared the
  row amount with the booking total. Migration `20261126120000_payment_kind.sql` adds a nullable
  `payments.kind` (`deposit` | `balance`), `POST /bookings/:id/payments` stores the kind it already
  received, and `admin-web` reads the column, falling back to the old amount comparison for rows
  written before it. Probe booking `GBX-KINDT` (100,000) took a 30,000 deposit then a 30,000 balance
  payment: rows stored `deposit` and `balance` respectively, probe rows deleted. `admin-web`
  `npm run build` passes; both generated `database.types.ts` gained the column. Migration
  `20261126130000_backfill_ledger_payments.sql` ports the two rows to any environment, keyed on the
  booking reference and skipped when the backfill row already exists (`INSERT 0 0` on a local re-run).
- **Instalments in the booking payment field (2026-11-26):** `admin-web` now carries
  `Booking.installments`, built in `loadConsoleData` from each booking's `paid` payment rows (oldest
  first) with kind, method, amount and date. The Bookings payment cell lists every instalment with its
  amount and a closing “Paid in total” line equal to `Booking.paid`, and the CSV export gained an
  Installments column. The Payments page deposit, outstanding-balance and refund cards now sum real
  rows instead of the hardcoded “UGX 8.42m / 68 transactions / UGX 420k”, and a retried failed payment
  keeps its instalment role rather than being relabelled “Deposit”. `npx tsc --noEmit` and
  `npm run build` pass. The Total field carries its labels in the header — “Total”, a rule, then
  “Balance” in red — and each row shows the total amount, the rule, then the balance in red a step
  smaller; “Paid in total” is green. Each booking has a Payments button opening a payment-history dialog with
  Total/Paid/Balance, every row including failed and refunded attempts, and a per-payment receipt CSV.
  The Overview revenue chart now scales to the collected money instead of a fixed 7m axis. Verified in
  the running dev build with headless Chrome (owner sign-in): 9 rows, `GBX-988A7A` showing Total
  900,000 / Balance 630,000 / Paid in total 270,000, the dialog and receipt action rendering, Payments
  KPIs at UGX 1.2m deposits / 1.1m outstanding, and a 0–3m chart axis peaking at 1.7m.
- **Cash collected by the cleaner reaches the customer's dashboard (2026-11-26):** `GET /bookings` now
  totals the caller's settled `payments` with the service role (customers cannot read `payments` under
  RLS) and returns `paidTotal`, `cashPaid` and `cashPaidAt` per booking. The customer store mirrors
  them during `syncBookingsFromServer`: paid only ever rises, the balance is re-derived from the local
  total, and a `cashPayment` record stores the cash amount and the cleaner's timestamp. The wallet
  builds a `Cash · <service>` row from that record labelled “Cash · confirmed by cleaner”, the Home
  tab now syncs on focus (so the balance-due card and wallet are current on the dashboard), and the
  old `cashConfirmed: kind === 'cash'` shortcut no longer claims confirmation for pre-ledger cash.
  Verified in the Expo web build with a signed-in customer: seeding `GBX-DONE` at 0 paid/45,000 due
  and `GBX-DUE1` at 20,000 paid/70,000 due, opening Home, then the Payments page produced paid
  45,000 / 0 due with a 45,000 confirmed cash row, and paid 90,000 / 0 due with a 70,000 confirmed cash
  row plus the 20,000 digital residual; the 45,000 and 70,000 match the cash rows in the local
  `payments` table. Jest: 10 wallet tests and 6 sync tests pass, `tsc --noEmit` clean, backend contract
  suite 12/12 after the API change.
- **Service image upload on the admin catalogue (2026-11-26):** the service editor rendered its
  “Upload image” button but no file input — the only `<input type="file">` belonged to the category
  editor, so clicking the button did nothing. The service editor now has its own hidden input with
  the same accept list and re-upload/reset behaviour. Verified in headless Chrome against the dev
  build: the editor shows one file input, choosing a PNG uploaded to `service-icons`
  (`service/ac-blowing-<timestamp>.png`) and the preview rendered from the public bucket URL with the
  Remove action; the probe objects were deleted again. `npm run build` passes.
- **Password reveal on admin sign-in, and local account creation restored (2026-11-26):** the staff
  sign-in password field gained an eye / eye-off toggle (`admin-web` `components/Login.tsx`, new
  `eye`/`eyeOff` paths in `components/Icon.tsx` plus `.password-field` / `.password-toggle` in
  `styles.css`) that flips the input between `password` and `text` with an `aria-pressed` state and an
  accessible label. Customer sign-up was blocked because
  `client-app/.env.local` pointed at the deployed project: only the local stack echoes `debugCode`
  (there is no SMS provider yet, D12), so no code ever reached the OTP screen. The env file now uses
  `http://127.0.0.1:54321/functions/v1/api`, and the OTP screen keeps the development hint in state so
  a **Resend code** shows the newly issued code instead of the stale one. Verified against the local
  stack end to end: `POST /auth/register` returned 201, `/auth/otp/request` returned a 6-digit
  `debugCode`, and `/auth/otp/verify` with it returned a session; the probe user and OTP rows were
  removed afterwards.   `client-app` `tsc --noEmit` clean, `admin-web` `npm run build` passes.
- **Admin console theme (2026-11-26):** `gabfix-admin-ui-optimization-plan.md` was applied to
  `admin-web` as a token layer plus an override sheet rather than a rewrite of the 4,711-line
  `styles.css`: new `src/styles/tokens.css` (the plan's palette, type scale, spacing, radius, shadow,
  control and motion tokens with legacy aliases) and `src/styles/theme.css` (248px sidebar / 64px
  topbar, 1440px frame, hero bands with the overlapping KPI row on Overview/Bookings/Payments/Costs/
  Reports, table rhythm, drawers, identity menu, split-screen sign-in, ≤1279px icon rail and the
  sub-1024px "larger screen" notice), loaded around `styles.css`, which a one-off script tokenised
  (local `:root` palette removed, every font-size lifted to a 12px floor, radii snapped to
  12/14/16/20, raw hex literals replaced). Behaviour: `PageHeader` gained a `hero` variant, the new
  `Drawer` (portal, Esc, Tab trap, panel focus) replaced `Modal` for booking detail, payment history
  and assign cleaner, the sidebar cash badge and realtime block are live data, the topbar carries the
  real signed-in identity and sign-out, Settings shows the signed-in admin instead of “Moses K.”,
  Overview was restructured for the overlapping KPI row, and the seeded account shortcuts on the
  sign-in screen are now `import.meta.env.DEV` only. `npm run build` passes. Headless Chrome against
  the local stack as `admin@gabfix.ug` reviewed every page plus the booking drawer at 1440, Overview
  at 1280/1024 and the <1024 notice at 900; the Bookings amount column was clipped by 22px, so table
  cell padding was tightened. Login at 1440 reviewed from a production preview. Temporary screenshot
  scripts and profiles were deleted. Follow-up layout nits: `.nav` gained a thin scrollbar, a bottom
  fade and a `max-height: 1000px` tightening block so all six sidebar groups are reachable in a short
  window, and the catalogue page (scoped by a new `catalogue-page` class) now stacks its 288px
  category rail above the seven-column table between 1280 and 1429, where the 248px sidebar plus the
  rail left the table 595px of a needed 770px; the rail's two cards sit side by side and the category
  list caps at five rows with the same fade. Measured in headless Chrome: `.table-scroll`
  918/918 at 1280, 1004/1004 at 1366, 1067/1067 at 1429, 760/760 at 1430, 770/770 at 1440 and
  801/801 at 1279, with document width equal to the viewport at every step. No device pass, no deploy.
- **Admin UI improvement checklist (2026-11-26):** `gabfix-admin-ui-improvement-checklist.md` lists the
  remaining console work by priority, grounded in a headless-Chrome audit of all 16 pages at
  1024/1280/1440. The page frame never overflows, but `.table-scroll` still clips on Bookings
  (1029/918 at 1280), Payments (1108/1078 at 1440), Overview's Live bookings (777/734 at 1440), Job
  costs (931/918 at 1280), Cash (875/854) and Customers (873/854) at 1024, and Catalogue (750/546) at
  1024–1279. It also records: no `tabindex` on scrollable tables and no skip link, no pagination or
  skeletons, one 672 kB JS chunk with no lazy routes, 7,273 lines of CSS including dead
  `.mobile-menu`/`.sidebar-scrim` rules, 0 tests in `admin-web`, and Poppins/Inter named in the tokens
  but never loaded. No application code changed.
- **Admin P0 table + keyboard fixes (2026-11-26):** The two 1440 table overflows from the checklist are
  closed. Overview's live table (777px inside a 734px card, 574 at 1280) now folds the visit time into
  the booking sub-line, so it reads 734/734 at 1440, 918/918 at 1280 and 854/854 at 1024. The dashboard
  first stacked its rail between 1280 and 1360 to buy that table room; that band was removed on
  2026-11-26 because it made localhost (1360 CSS px) and production (1366) render visibly different
  dashboards from the same commit. The rail now sits beside the charts from 1280 up (704 + 320 at 1360,
  live table 654/654; 660/660 at 1366) and only the 1280–1335 range scrolls that one table, by at most
  64px, inside its named region. Payments' transactions
  table (1108/1078) folds the booking reference under the transaction id, giving 1078/1078 at 1440 and
  994 at 1280/1024 (left as a P1). Accessibility: all 17 `.table-scroll` regions now carry
  `role="region"`, the same name as their table and `tabIndex={0}` with a 2px focus ring, and `App.tsx`
  adds a `.skip-link` that moves focus to `main#main-content` with `preventDefault`, so the hash router
  is untouched. Verified in headless Chrome with focus emulation on: skip link on-screen when focused
  (top 12px) and lands on `MAIN#main-content` with `#/bookings` unchanged, scroll regions take focus
  with a green outline, table widths as measured, no document overflow at 1024/1280/1440. `npm run
  build` passes. No device pass, no deploy. Temp audit scripts and screenshots removed.
- **Admin tables, scroll and smoke suite (2026-11-26):** Bookings stopped printing the payment method
  under each instalment ("Deposit 1 · Cash"); the method lives in the booking's payments drawer, which
  already lists it per instalment. Combined with a narrow-width pass — table gutters 12 → 7px below
  1440 and 5px below 1100, headers allowed to wrap, and the 36-character transaction reference allowed
  to wrap via `.cell-ref` — every table now fits its card: 1078/1078 at 1440, 918/918 at 1280 and
  854/854 at 1024 for Bookings, Payments, Job costs, Cash and Customers, and the catalogue at
  770/770 / 918/918 / 854/854. The catalogue rail stacks above the table up to 1429px, and its category
  rows truncate to two lines instead of three. Rows now alternate on `--row-alt` (#eef2ef) with a
  distinct `--row-hover`; the document and sidebar-nav scrollbars are hidden per request, leaving wheel,
  keyboard and the inner scroll regions intact. Added a Playwright smoke suite (`admin-web/tests`,
  `channel: 'chrome'`, 5 tests: sign-in, nav routing, named/focusable scroll regions, tables fit at
  1440, skip link) — all 5 pass against the local seed. Also made the client app boot without optional
  native modules: `src/lib/native-module.ts` loads `expo-notifications` and `expo-crypto` on demand and
  returns null when the runtime has no such module, so Expo Go or a stale dev client no longer crashes
  the root layout with "Cannot find native module"; push and UUID features degrade instead. `tsc
  --noEmit` is clean for the client app, `npm run build` passes for the admin. No device pass, no
  deploy.
- **Service landing crash on `.map` (2026-11-26):** `[slug].tsx` rendered `content.includes.map(...)`
  and threw `Cannot read property 'map' of undefined` for services created in the admin catalogue.
  Cause: `GET /services/{slug}` sends `content: { slug, intro, cardImage, heroImage }` only — no
  `includes`/`excludes`/`faqs` — and `lib/api/service-content.ts` cast that partial payload to
  `ServiceContent`. Any slug with a bundled editorial entry survived because the spread kept the
  local arrays; a catalogue service without one got the bare payload. Added
  `normalizeServiceContent()` (and `genericServiceContent()`) in `config/service-content.ts`: the API
  payload is merged over the bundled copy or over generic copy, arrays are filtered for non-empty
  strings, FAQ entries need a non-empty question, and counts must be finite numbers, so all three
  lists are always present. `getServiceContent` now returns `local` when the payload is empty instead
  of a cast. 3 unit tests cover a payload with no lists, a merge that keeps bundled fields, and
  malformed values. `tsc --noEmit` clean; client suite 123 tests pass.
- **Production migration state (2026-11-26):** `npx supabase migration list --linked` shows all 25
  migrations applied on `<SUPABASE_PROJECT_REF>`, including `20261126120000_payment_kind.sql` and
  `20261126130000_backfill_ledger_payments.sql`, so no payment migration is pending; per instruction
  the API function and `admin-web` were not redeployed.

---

## 3. Repo map and who uses what

| Folder | App | Users | Data access |
|---|---|---|---|
| `client-app/` | Customer mobile app (Expo) | Customers | One Hono `api` edge function (D1); local fallback stores today |
| `erp-app/` | Staff mobile app (Expo) | Technician, laundry operator, sales operator, plus desk roles | Supabase client directly, RLS in charge (§5) |
| `admin-web/` | Staff web app (Vite SPA) | Admin, manager, customer relations | Supabase client directly, RLS in charge |
| `backend/` | Supabase project | — | Postgres, auth, storage, realtime, edge functions |

Rules the apps must keep: no shared packages or code between apps (generate DB types per app),
technicians see only assigned jobs, dispatch decides assignment (technicians never claim jobs), and
the client app never talks to Supabase directly.

---

## 4. Blockers, in the order they block work

1. **`erp-app/` screens exist but are unproven in the field** — the foundation is done and queries
   return RLS-scoped rows over REST, but nothing has been signed in on a device, and the job flow,
   photos, offline queue and push are unwritten (C3/C4, B9, B11).
2. **`admin-web/` is mock-only.** Auth and reads are no longer blocked on schema work — only on
   D2–D3 (Supabase client + query migration).
3. **Storage policies are still untested from a real client.** The status RPCs now run from the
   ERP app itself (C3 flow verified in the browser build), but photo upload (C4) has never touched
   the `job-photos` bucket. Edge functions (`api`) remain unwritten.
   Two RLS/route defects surfaced in the first web sign-in pass and are fixed (assigned-technician
   address read; nested Jobs stack) — expect a few more of these as screens get used.
4. **No device build has ever been run** for either Expo app, so client-app work cannot reach ✅ and
   push notifications cannot be tested (Expo Go cannot receive them).
5. **Open architecture decisions that shape screens:** D11 (fees, tips, promos, referrals), D12
   (payment/SMS provider), D13 (chat and tickets), D21 (live tracking), D22 (admin web framework —
   Vite is already in use and should be recorded), D23 (staff GPS trail).

---

## 5. Next milestones

| # | Milestone | Unlocks | Tracked as |
|---|---|---|---|
| M1 | ✅ Local stack up; API URL + anon key copied into each app's env | Every app's real-data work | Checklist A1–A2 |
| M2 | ✅ Migrations with RLS + RPCs + local seed + generated types (`db reset` clean, REST checks passed) | Jobs, cash, photos, admin reads | Checklist A3–A9 |
| M3 | ✅ `erp-app` foundation: identity, tokens, fonts, providers, route skeleton, auth, capability gate (device sign-in still unproven) | Any technician screen | Checklist B1–B8 |
| M4 | Technician slice: jobs list → detail → status flow → photos | First demoable staff mobile app | Checklist C1–C4 |
| M5 | Admin web on real data with the client-app visual language | A usable operations desk | Checklist D2–D5 |
| M6 | Offline queue, push, cash, schedule; client-app device pass | Field reliability, release readiness | Checklist B9–B11, C5–C8, E1–E3 |

**Session 2026-11-30 — H1 laundry operator workspace (D18): built, ready for verification.** The
migration `20261130100000_laundry_workspace.sql` adds order lines, the shop price list, stage events,
the D18 order fields, `LDY-00001` numbering, a role-gated summary view and six security-definer RPCs;
`erp-app` now has a `laundry` tab and stack (home/list, new/edit, detail, prices, machines), an
operator Home card, and a shared no-VAT receipt renderer used by the ticket and Ready message. The
Client App remains free of laundry routes and pushes. Evidence: `backend npm test` laundry cases pass
(the suite is 16/26 because ten pre-existing booking/promo cases hit `slot_unavailable` on the
leftover local calendar), `erp-app` typecheck/lint clean apart from the pre-existing inspections
error, and the web export bundles the laundry screens. The signed-in ERP walkthrough and web print
are the only remaining H1 runtime gap. Next: L1, reusing the receipt core; Z1 stays the release gate.
Task ledger: `Session_2026-11-30_Laundry_Workspace_Checklist.md`; plan §13.

---

## 6. Design and theme status

- **Canonical tokens** live in `client-app/src/theme/tokens.ts`: greens `#118E45` / `#1A5E2F` /
  `#1C411E`, yellows `#F7EB15` / `#E7BE1F`, `bg #F6F8F6`, `text #16221A`, radii 12/14/20/28/40,
  spacing on a 4-point scale, Poppins headings + Inter body.
- **Admin web** already mirrors those values as CSS variables in `src/styles.css`, so the remaining
  work there is component and page-level alignment, not a recolour.
- **ERP app** now imports the same token set (`erp-app/src/theme/`) and loads Poppins + Inter, so
  screens style from tokens only. Screen-level design is still a first pass; the client-app page
  standard (states, sheets, card density) is the remaining work in track C.
- Client-app progress doc treats licensed photography as a content input (Open item 18), not a code
  gap — the same applies to the portal.

---

## 7. Working-tree notes

Uncommitted at the time of writing: client-app E7 sheet migration and the earlier session work
(booking steps, payments, wallet, draft exit), `client-app/Gabfix_UI_Progress.md`,
`Technician_App_Setup_Checklist.md`, this file, `admin-web/vite.config.ts` and
`admin-web/tsconfig.json` (the alias fix), `erp-app/` (foundation, screens, assets), the six
`backend/supabase/migrations/*.sql` files plus
`backend/supabase/seed.sql`, the newly generated `database.types.ts` in both frontends, and the
untracked `erp-app/` and `Full_App_Architecture_2.md` (which includes the deletion of the old
`Full_App_Architecture.md`). Nothing has
been pushed. The client app's own backlog lists "commit the working tree" as its first device-verification
step, since every existing APK predates the current screens.

Added on 2026-11-24 and still uncommitted: `client-app/mock/`, `client-app/scripts/check-style.mjs`,
the D25 phone helpers/tests, the D6/D9 client changes, `erp-app/src/lib/phone.ts`, and
`admin-web/src/lib/phone.ts` plus its query formatting. `client-app/Gabfix_UI_Progress.md` was also
restored from `cec9681^` because the committed copy was 227,984 NUL bytes; the session rows were
re-applied on top.

Added on 2026-11-25 and still uncommitted: `admin-web/src/pages/Catalogue.tsx`,
`admin-web/src/lib/catalogue.ts`, `admin-web/src/pages/Quotes.tsx`, `admin-web/src/lib/quotes.ts`,
their `App.tsx`/`Sidebar.tsx`/`Topbar.tsx`/`types.ts`/`styles.css` wiring, the `ui.tsx` modal
portal fix and the category-active filters in `backend/supabase/functions/api/index.ts`.

Added later on 2026-11-25 and still uncommitted: `admin-web/src/pages/Costs.tsx`,
`admin-web/src/pages/Support.tsx`, `admin-web/src/lib/costs.ts`, `admin-web/src/lib/support.ts`,
`admin-web/src/lib/live.ts`, the regenerated `admin-web/src/lib/database.types.ts`,
`client-app/src/lib/api/quotes.ts`, `client-app/src/components/booking/server-quote-card.tsx`, the
`client-app/src/store/quotes.ts` and Bookings/quote/confirmed rewiring, the focus-refetch in
`client-app/src/hooks/use-services.ts` and `use-service-categories.ts`, the four migrations
`20261125200000_quote_request_pipeline.sql`, `20261125201000_job_costs_commission.sql`,
`20261125202000_realtime_publication.sql` and `20261125203000_job_cost_lines.sql`, and the
`GET /quotes` enrichment plus quote-aware lead/capacity gate in `functions/api/index.ts`.

Added on 2026-11-26 and still uncommitted: `backend/supabase/migrations/20261125204000_quote_expiry_and_push.sql`,
`client-app/src/lib/api/push.ts`, `client-app/src/lib/push.ts` (`syncPushToken`), the root-layout
registration, `client-app/src/app/booking/[id].tsx` (assigned cleaner + deposit/balance sheet),
`client-app/src/app/payment/[id].tsx` (deposit kind), `client-app/src/store/bookings.ts`
(`syncBookingAssignments`, `payBookingDeposit`, `depositPayment`), `client-app/src/lib/wallet.ts`
(deposit row), `client-app/src/lib/api/bookings.ts`, `client-app/src/lib/api/quotes.ts`,
`client-app/src/store/quotes.ts`, `client-app/src/components/booking/server-quote-card.tsx`,
`client-app/src/app/(tabs)/bookings.tsx`, `backend/supabase/functions/api/index.ts`
(`POST /device-tokens`, crew enrichment on `GET /bookings` and `GET /quotes`) and
`erp-app/src/lib/env.ts` (release startup crash). `portal_fix.md` remains untracked.

Added later on 2026-11-26 and still uncommitted: `backend/supabase/functions/api/index.ts`
(`GET /bookings` paid/cash totals), `client-app/src/lib/api/bookings.ts`,
`client-app/src/store/bookings.ts` (`cashPayment` mirroring), `client-app/src/lib/wallet.ts`
(confirmed cash row), `client-app/src/app/(tabs)/home.tsx` (focus sync), the renamed sync in
`client-app/src/app/(tabs)/bookings.tsx` and `client-app/src/app/booking/[id].tsx`,
`client-app/src/store/__tests__/sync-from-server.test.ts`, `client-app/src/lib/__tests__/wallet.test.ts`,
and `admin-web/src/pages/Catalogue.tsx` (service image file input).

---

The working tree was committed on 2026-11-26 (`31a1cf3 Index.ts Fix`, after `b940592 Production
Push`); this session's edits (`admin-web/src/components/Login.tsx`, `admin-web/src/styles.css`,
`client-app/src/app/otp.tsx` and the git-ignored `client-app/.env.local`) are uncommitted again.

Added on 2026-11-27 and still uncommitted: `admin-web/src/pages/Overview.tsx` (restructured to the
requested layout: KPI row, 65/35 revenue-vs-bookings chart grid, full-width Live bookings, three
equal queue cards for Unassigned jobs / Balance overdue / Unconfirmed cash), matching
`admin-web/src/styles/theme.css` (`.chart-grid` 65/35, `.overview-queues` 3-col stretch, removed
the old `.overview-layout`/aside rail), and `admin-web/tests/admin-smoke.spec.ts` (6 Playwright smoke
tests including layout order/ratios; `npm run build` and the suite pass). Client/service-copy:
`backend/supabase/migrations/20261126150000_service_landing_copy.sql` adds
`services.includes/excludes/faqs` (listed in `supabase migration list`, not yet applied locally);
`backend/supabase/functions/api/index.ts` `GET /services/:slug` now selects and returns those fields;
`admin-web/src/lib/catalogue.ts` + `admin-web/src/pages/Catalogue.tsx` + `admin-web/src/lib/database.types.ts`
edit/save the landing copy; `client-app/src/config/service-content.ts` normalizes partial API content
and `client-app/src/lib/api/service-content.ts` no longer casts, fixing the `[slug].tsx` map-of-undefined
crash (3 new tests; client 17 suites/123 tests, `tsc --noEmit` clean). The `as`-payload audit found no
other unsafe array cast in `client-app/src/lib/api`.
Added on 2026-11-28 and still uncommitted (final phase, first batch):
`backend/supabase/migrations/20261128120000_audit_log_view.sql`,
`20261128140000_audit_log_summary.sql` and `20261128130000_account_deletion.sql`;
`backend/supabase/functions/api/index.ts` (`GET /account/deletion`, `POST /account/delete`);
`backend/tests/api-contract.test.mjs` (two new tests, 14 total);
`admin-web/src/lib/audit.ts`, `admin-web/src/pages/Audit.tsx`,
`admin-web/src/lib/database.types.ts` (regenerated from the local schema),
`admin-web/src/App.tsx`, `admin-web/src/types.ts`, `admin-web/src/components/Sidebar.tsx`,
`admin-web/src/components/Topbar.tsx`, `admin-web/src/lib/auth.ts` and `admin-web/src/styles/theme.css`
for the audit page; `client-app/src/lib/api/account.ts`,
`client-app/src/app/profile/delete-account.tsx`, `client-app/src/app/(tabs)/profile.tsx` and the
`client-app/src/lib/account.ts` comment.

Added later on 2026-11-28 and still uncommitted (G1 payments):
`backend/supabase/migrations/20261128150000_payment_intents.sql`,
`backend/supabase/functions/api/payment-gateway.ts`, `backend/supabase/functions/api/index.ts`
(intent creation, intent read and the signed webhook, plus the gateway import),
`backend/tests/api-contract.test.mjs` (payments test, 15 total),
`client-app/src/lib/api/bookings.ts` (intent create + poll + retry key) and the console Payments page
(`admin-web/src/lib/queries.ts`, `admin-web/src/pages/Payments.tsx`, `admin-web/src/types.ts` and the
regenerated `admin-web/src/lib/database.types.ts`). The other 2026-11-28 paths
listed above were committed in `6bb4dc8 Client Fix and Booking`, so `git status` now shows only the
G1 files, the four progress documents and an untracked `Maps & Places.md`.

Also still uncommitted from the earlier booking-form/template sessions: the admin
`components/forms/*` workspace, `lib/use-form-draft.ts`, `lib/form-fields.ts`, `styles/forms.css`,
the client `book/[slug]/scope.tsx` paged layout and `lib/form-schema.ts` layout key, plus the
support-chat client wiring (`lib/api/support.ts`, `store/messages.ts`, `chat/[threadId].tsx`).

---

## 8. Update rule

When a session ends, update three things here: the last-updated row, the area table in §1 (only rows
that moved, with the evidence in §2), and the milestone table if a milestone closed. Report the
client-app figure and the setup-checklist count in the reply, and point to the per-area document
where the detail changed rather than duplicating it.

## 7. Session 2026-12-06 — security, sessions and devices (W7)

- Backend: `20261206100000_device_sessions.sql` (`device_sessions`, `login_events` columns,
  security-definer RPCs), API routes `/sessions*` and `/login-activity*`, revocation guard in
  `session()` via `X-Device-Id`, sign-in trail writes in the auth routes.
- Client: `lib/api/sessions.ts`, `store/device-sessions.ts`, `store/login-activity.ts`, device
  headers in `lib/api/client.ts`, native-module guards and the login UI change. The fabricated
  "Sample device" and local-only sign-outs are gone.
- Verification: backend 43/43 pass (home-clean hourly-promo drift fixed), client tsc clean, eslint clean,
  Jest 28 suites / 196 tests. Migration applied locally only, nothing pushed.

## 7b. Session 2026-12-06 (continued) — Z1 web click-through for W7/W6

- Rebuilt the Expo web export (`npx expo export --platform web`) and served it on port 8099.
- Signed in as `customer@gabfix.ug` and drove `/profile/devices`, `/profile/security/activity`
  and `/profile/payments` in headless Chrome (430×932). All three render with live API data and
  zero console errors:
  - Devices: current web session shown (name "This phone", platform web, signed-in/last-used
    stamps), "Only this phone" empty state, sign-out button hidden (no other devices).
  - Login activity: two sign-in rows grouped Today/Earlier with device/platform/location captions.
  - Payments: empty Methods ("No saved methods yet" + Add method) and empty Transactions, filter
    chips, search and filter drawer all render.
- W6 routes exercised directly against the local API: POST add 201, GET list, DELETE 200, duplicate
  409; test number cleaned up afterwards.
- Baseline re-confirmed: client `tsc --noEmit` 0 errors, Jest 28 suites / 196 tests pass.
- Still open: native device pass (revocation round-trip on a second handset, add/remove number
  sheet on-device), J1 real push delivery (needs an EAS build + device token) and A2 offline-queue
  evidence (needs a controlled flaky connection). Migrations remain applied locally only.

## 7c. Sessions 2026-12-15 to 2026-12-16 — Notifs & State (Phases 1–7, partial)

Detailed record, percentages and the next-session checklist live in `Notifs_State_Progress.md`.

- Backend: migrations `20261215110000` through `20261216130000` (notifications columns and trigger
  payloads, `events`/`event_recipients`/`push_deliveries`, webhook secret, payment/dispute/inspection/
  job-cost/chat/support events, push sections, Admin Web `web_push_subscriptions`, staff
  reactivation, sales workspace, sales notifications and follow-up reminders). Edge functions
  `push-dispatch` and `push-receipts` are deployed to production; `push-dispatch` was redeployed on
  2026-12-16 with quiet hours for category `sales`. The last three migrations
  (`20261216110000`, `20261216120000`, `20261216130000`) were applied to production on 2026-12-16
  (`supabase db push --linked --yes`; `migration list --linked` shows local and remote in sync).
- ERP: Alerts screen with live updates, unread count, 30-day read archive, category icons, icon
  badge; `LiveProvider` with a status dot; role tabs/screens from `ROLE_NAV` and `RequireRole`
  guards; admin Money · Staff · Activity, manager Dispatch · Approvals · Team, sales Leads ·
  Follow-ups · Customers · Commission; section hints on job detail.
- Client: push-tap routing with `section`, notification bridge, icon badge, Android channels on
  every launch, chat/support subscriptions on the pipeline.
- Admin Web: manifest, icons, service worker, install card, update toast, offline bar, Web Push
  card and test endpoint, rebuilt bell split into Notifications and Needs attention.
- Verification: local `supabase db reset` passes; rolled-back local SQL tests passed for the event
  audiences, quiet-hours and sales notifications/follow-up reminders; `erp-app`, `client-app` and
  `admin-web` typechecks pass; `admin-web` build passes; `push-dispatch`/`push-receipts` pass Deno
  check; a local Chrome run registered a real FCM subscription, Send test returned 201 and marked
  the row `sent`. Not verified: any real-phone push/badge/deep-link/quiet-hours check, Admin Web
  PWA and Web Push on a production host, and the iOS Web Push decision.
- Docs: owner decisions for §12 recorded in `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md`
  (D26 rules and §15.13 open-points table, session 15).
