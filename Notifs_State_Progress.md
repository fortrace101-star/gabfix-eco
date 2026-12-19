# Notifs & State — Implementation Progress

Tracks the implementation of `Notifs&State.md` (Realtime, Notifications, PWA and Role-Adaptive ERP Layout).

**Verification states used below** (kept separate, as the plan requires):
- **implemented** — code/migration written.
- **local-Supabase-verified** — applied to the local stack (`127.0.0.1:54321`) and checked with SQL.
- **typecheck/build** — TypeScript or build check passed.
- **browser-verified** — checked in a browser or emulator.
- **device-verified** — checked on a real phone.

Last updated: 2026-12-16 (session 19).

---

## Progress by percentage

Update this table at the end of every session. Phase % is the share of that phase's checklist items ticked. Overall % is the average of the eight phase percentages.

| Phase | Scope | % complete | Status |
|---|---|---|---|
| 0 | Decisions and prerequisites | 50% | Local checks and owner decisions 1–7 and 9 are done. Decision 8 (iOS Web Push), Realtime limits and the Web Push spike record are open. |
| 1 | ERP notification correctness | 95% | Built and pushed. Icon badge, row icons and 30-day archive done. Open: device check. |
| 2 | Event pipeline and push dispatch | 95% | Built, deployed and secret-protected. Payment, dispute, inspection and job-cost triggers added; chat and support replies now use the pipeline too, so every client-app event uses `push-dispatch`. Sales events (proposal decided, commission decided/paid, follow-up reminder) now use the pipeline with category `sales`. Open: device check, D26 item 4. |
| 3 | ERP realtime (`LiveProvider`) | 78% | LiveProvider built and mounted; role channels, debounced invalidation, header status dot, resume reconciliation, polling only as offline fallback. Sales and laundry tables now in the Realtime publication with replica identity full (session 19); LiveProvider subscribes to them for sales_operator and laundry_operator. Open: realtime check on a device, connection-limit load check. |
| 4 | Admin Web PWA and Web Push | 85% | Built: manifest, icons, service worker, install card, update toast, offline bar, `web_push_subscriptions` + RPCs, alert control in the bell and Settings, Web Push branch in `push-dispatch`, test endpoint, bell split into Notifications and Needs attention with live rows, resume reload. Open: production-host checks, browser/device checks for Web Push delivery. |
| 5 | Role layouts for roles with existing data | 75% | Role tabs and Home sections come from `ROLE_NAV` / `HOME_SECTIONS`; `home.tsx` is a thin host with per-role sections for technician, admin, manager, laundry and customer relations; `RequireRole` guards role screens. Session 11 added the dedicated tabs and screens: admin Money · Staff · Activity and manager Dispatch · Approvals · Team, plus a staff reactivation/active RPC migration. Session 15 audited every route guard from code (see §Route-guard matrix). `erp-app` typecheck passes and local `supabase db reset` passes. Open: run the matrix on a device/emulator, device/emulator view. |
| 6 | Sales workspace | 70% | Schema and RLS added (`sales_leads`, `sales_proposals`, `sales_follow_ups`, `commission_entries`), with server RPCs for stage changes (commission at Won), proposal decisions, commission approval and payout. Sales tabs Home · Leads · Follow-ups · Customers · Commission built; manager Approvals has sales proposals; admin Money has sales commission approval and payout. Session 13 added sales notifications: proposal decided, commission approved/rejected/paid and a scheduled follow-up reminder (`20261216130000_sales_notifications.sql`), with quiet hours for category `sales`. Session 14 applied the three migrations to production. Open: device view. |
| 7 | Hardening and release | 75% | Session 15 updated the D26 rules and the §15.13 open-points table in the architecture plan with the owner decisions (push volume, quiet hours, assignment push, staff pushes, admin-only costs, sales stages/commission, support tickets). Session 16 updated `gabfix-eco-progress.md` (header rows and session record §7c) and marked this doc as the checklist that carries the open Notifs & State items. Session 17 ran the multi-account, multi-role end-to-end test on the local stack (`backend/tests/multi-role-e2e.sql`, 31 checks passed, rolled back). Open: real-device push pass; the end-to-end test is database-level, not a UI walkthrough. |
| **Overall** | | **~78%** | |

### Session log

| Date | Session | Overall % after |
|---|---|---|
| 2026-12-15 | Session 1: Phase 0 checks, Phase 1 build, progress doc created. | ~16% |
| 2026-12-15 | Session 2: Phase 1 pushed to production; Schedule fixed by role; Phase 2 built and deployed; tab bar capped at 6 tabs. | ~27% |
| 2026-12-15 | Session 3: App icon badge for both apps; percentage tracking and next-session checklist added. | ~28% |
| 2026-12-15 | Session 4: Webhook secret enforced; remaining event triggers; alert archive + icons; LiveProvider; client push fixes; calendar status colours. | ~39% |
| 2026-12-15 | Session 5: Admin Web PWA + Web Push + bell rebuild; client push workflow restored on the pipeline (chat and support replies) and push-to-app bridge. | ~51% |
| 2026-12-15 | Session 6: push page-section targets in both apps and the dispatcher; new migration written and local-reset verified. Client production AAB and ERP preview APK builds started. | ~51% |
| 2026-12-16 | Session 7: section writers added to `emit_event`; both section migrations applied to production; `push-dispatch` redeployed; client tap routing now carries `section` (push taps and alert rows) and the booking screen shows the section hint. | ~51% |
| 2026-12-16 | Session 8: fixed a production bug in `push-dispatch` (it selected a `notifications.notification_id` column that does not exist, so every push returned HTTP 500). `push-dispatch` and `push-receipts` type-check under Deno; `push-dispatch` redeployed. Local Edge runtime test: the Web Push branch loads `npm:web-push` and runs; real browser delivery still open. | ~51% |
| 2026-12-16 | Session 9: local browser check of Admin Web Web Push with real Chrome against the local stack. Enable alerts registered a real FCM subscription in `web_push_subscriptions`; Send test returned 201 and `push-dispatch` marked the row `sent` (FCM accepted the push); sign-out removed the subscription from the browser and the database. The notification itself was not seen by the automated Chrome (headless and visible) within 90 s, and click routing was only checked by a simulated message. Production host checks remain blocked; no network path to the production Admin Web host from this machine. | ~51% |
| 2026-12-16 | Session 10: pushed `8ebc25b` to `origin/main` (the push hang was the Git credential dialog; worked with terminal prompts off). Owner answers recorded for §12 items 3–7; item 8 (iOS) is still open. Phase 5 started: `nav.ts` is the single navigation source (`ROLE_NAV`, `HOME_SECTIONS`, max 5 tabs, Chat off the tab bar); `home.tsx` is a thin host; per-role Home sections added for technician, admin (counts and queues, no job list), manager, laundry and customer relations; `RequireRole` guards the laundry, jobs, chat, inspections, cash, schedule and support screens. `erp-app` typecheck passes. Not viewed on a device or emulator. | ~54% |
| 2026-12-16 | Session 11: added admin tabs Money (cost approve/reject, commission list, cash handovers and disputes), Staff (invites, revoke, reset phone, deactivate/reactivate, reactivation requests) and Activity (admin notification feed); manager tabs Dispatch (eligible technicians and assign lead/helper), Approvals (confirm bookings, cancellation decisions, quote answers, inspection links) and Team (technician roster and today's jobs). Added `20261216110000_staff_active_reactivation.sql` (`set_staff_active`, `decide_reactivation_request`); local `supabase db reset` passes; `erp-app` typecheck passes. Not viewed on a device or emulator. | ~59% |
| 2026-12-16 | Session 13: sales notification events and follow-up reminders. Added `20261216130000_sales_notifications.sql`: `event_recipients` accepts the four sales event types with a named recipient; `emit_event` sets category `sales`; `decide_sales_proposal`, `decide_commission_entry` and `pay_commission_entry` emit events (route `/leads`, `/commission`); `sales_follow_ups.reminded_at` plus `dispatch_sales_follow_up_reminders()` run by a 5-minute cron job (route `/follow-ups`). `deliveryDecision` in `_shared/push.ts` now applies quiet hours to category `sales`; `push-dispatch` redeployed to production. ERP Alerts has a `sales` category icon and colour. Local `supabase db reset` passed; local SQL test (rolled back) showed the four notifications with category `sales` and route, and the reminder ran once only. `erp-app` typecheck and Deno check passed. Not viewed on a device or emulator. Migrations not applied to production. | ~67% |
| 2026-12-16 | Session 18: diagnosed local desktop Web Push failure (in-app notification appeared, desktop push did not). Found 0 web push subscription rows and 7 failed test notifications. Root cause: VAPID key mismatch (browser subscription used `BH9a3Y...`, local edge runtime signed with `BNjW...`). Fixed local admin-web env to the local key, restarted Vite, deleted the stale subscription, and added code to detect/replace a mismatched subscription key. `admin-web` typecheck passed. Manual browser re-register/test is still needed. | ~77% |
| 2026-12-16 | Session 19: added sales and laundry tables to the Realtime publication (`20261216140000_realtime_sales_laundry.sql`: replica identity full + publication add for sales_leads, sales_proposals, sales_follow_ups, commission_entries, laundry_orders, laundry_order_events). Updated erp-app LiveProvider to subscribe to these tables for sales_operator and laundry_operator roles. Local `supabase db reset` passed; `erp-app` and `admin-web` typechecks passed. Migration applied to production (`supabase db push --linked --yes`). Pushed to `origin/main` (commit `34242ab`). | ~77% |
| 2026-12-16 | Session 17: multi-account, multi-role end-to-end test on the local stack. Added `backend/tests/multi-role-e2e.sql` (runs in one transaction and rolls back): 7 seed accounts across all roles checked 31 cases — sales-operator isolation and other roles' no-access on leads/commission, stage flow Lead → Contacted → Proposal, manager-only proposal decision, commission created once at Won (3% of proposal amount = 30,000), booking-linked commission uses the booking total (3,600), sales operator reads own commission but cannot update or decide it, manager cannot see or decide commission, admin approve/pay, sales alerts with route `/leads` and `/commission`, manager gets no commission alert, admin-only staff activation with technician roster sync and self-deactivation block. All checks passed; confirmed no test rows remained. Database-level only; no UI walkthrough or device run. | ~77% |
| 2026-12-16 | Session 16: updated `gabfix-eco-progress.md` — header last-updated/session rows and a new §7c session record that points to this doc and records the production migration apply and what is still unverified. The older checklists (`Gabfix_Next_Checklist.md`, `Gabfix_Next_Session_Checklist.md`) belong to earlier workstreams and were left unchanged; this doc's next-session checklist is the live one. | ~71% |
| 2026-12-16 | Session 15: updated the D26 rules and the §15.13 open-points table in `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md` with the owner decisions (admin push volume, quiet hours, assignment push, staff pushes, admin-only job costs/commission, sales stages and commission, support tickets, sales events). Audited every ERP route guard from code and wrote the route-guard matrix. No device or emulator run was done. | ~69% |
| 2026-12-16 | Session 14: applied `20261216110000_staff_active_reactivation.sql`, `20261216120000_sales_workspace.sql` and `20261216130000_sales_notifications.sql` to production (`supabase db push --linked --yes`); `supabase migration list --linked` shows local and remote in sync for all three. No device or browser check was done. | ~68% |
| 2026-12-19 | Push restore: shared-pipeline push now works on a fresh local stack again. Cause after `supabase db reset`: `push_settings.function_url` is seeded with the hosted URL while the webhook secret is generated locally, so local notifications posted to production and got 401. Added `backend/scripts/enable-local-push.sql` (points local `push_settings` at `http://kong:8000/functions/v1/push-dispatch` and `push-receipts`) and ran it. Local check: two pending notifications (customer and technician) reached `push-dispatch`, were sent to Expo and logged in `push_deliveries` (Expo rejected the fake test tokens as expected). Client app `syncPushToken` now asks for notification permission on the first signed-in launch (as the ERP app already does), so a customer gets a token without first making a booking. Hosted functions remain ACTIVE (`api` v23, `push-dispatch` v13, `push-receipts` v4, 2026-12-18). Not checked on a real phone. | ~78% |
| 2026-12-16 | Session 12: Phase 6 sales workspace started. Added `20261216120000_sales_workspace.sql` (tables, RLS, `set_sales_lead_stage`, `decide_sales_proposal`, `decide_commission_entry`, `pay_commission_entry`; commission entry at Won, 3% of booking or proposal amount). Sales tabs added: Home sections, Leads (stage chips, lead form, proposals), Follow-ups (overdue/today/upcoming), Customers (read-only bookings) and Commission (own amount/status only). Manager Approvals gained sales proposals; admin Money gained sales commission approval and payout. Local `supabase db reset` passed; `erp-app` typecheck passed. Not viewed on a device or emulator. Open: follow-up reminders and sales push events. | ~65% |

### Next session checklist (2026-12-16 session 18)
- Session 18 (2026-12-16): diagnosed why desktop push does not show while the in-app notification does. Local DB has 0 `web_push_subscriptions` rows and all 7 recent test notifications are `push_state = failed`. Root cause: the old browser subscription was made with VAPID public key `BH9a3Y...` but the local edge runtime signs with `BNjW...`. Key mismatch made Web Push delivery fail. Fixed local `admin-web/.env.local` to use the local runtime key `BNjW...`, restarted Vite, and deleted the stale DB subscription. Added code in `admin-web/src/lib/webPush.ts` and `admin-web/src/components/WebPushCard.tsx` to detect a subscription made with the wrong VAPID key, remove it, and let the user register again. `admin-web` typecheck passed. The production admin-web uses `BH9a3Y...`, which should match the production edge function's private key. The remaining step is the manual browser test. Block: cannot run a real Chrome sign-in and Web Push flow from this machine.
- Owner action: hard-reload `http://127.0.0.1:4200` in normal Chrome, sign in as `admin@gabfix.ug` / `gabfix2026`, press "Enable alerts", allow permission, press "Send test", confirm the desktop notification and click routing, then sign out and confirm the subscription is removed. After that, tell me and I will check the DB row and dispatch result.

0. [x] Push section work on the server (session 7): new additive migration `20261216100000_emit_event_section.sql` makes `emit_event` write `section` (and maps quotes/support correctly), fixes the old back-fill, applied to local and production together with `20261216090000_push_sections.sql`; `push-dispatch` redeployed. Client taps and alert rows now pass `section`; the booking screen shows the section hint. Open: device check.
1. [ ] Real-device pass on both apps: icon badge equals the unread Alerts / notifications count, goes to 0 when all are read, and clears on sign-out. Test a push in foreground, background and with the app closed.
2. [ ] Client app push check on a real Android phone: after installing this build, a booking status change, payment, inspection, quote, chat message and support reply each show a banner while the app is open, in the tray when backgrounded or closed, and open the right screen on tap. Check the channels "Booking, payment and security" and "Updates" exist in Android settings.
3. [ ] Admin Web Web Push check in Chrome/Edge: open the bell, press Enable alerts, allow notifications, then Send test. With the console closed, new booking / payment / inspection events arrive as browser notifications; clicking one opens the console on the matching page and marks the alert read. Sign-out turns alerts off. **Session 9 (local stack, automated Chrome):** Enable alerts works and stores a real FCM subscription; Send test returns 201; the Edge function sends the Web Push and sets `push_state = sent`; sign-out removes the subscription from the browser and the database. **Still open:** the notification did not appear in the automated Chrome window within 90 s, and click routing was only checked by dispatching the service-worker message (it opened `#/bookings` and marked the row read). Do the check by hand in a normal Chrome/Edge window against production. **Session 18 (local stack):** reproduced the symptom (in-app only, no desktop push). Cause was VAPID key mismatch: local admin-web used `BH9a3Y...` but local edge runtime uses `BNjW...`. Local env fixed to `BNjW...`; code now detects and replaces a mismatched-key subscription. Manual re-register and test still needed. Also confirm production `VITE_VAPID_PUBLIC_KEY` matches the production edge VAPID key pair.
4. [ ] Admin Web PWA check on the production host: install prompt appears, app opens standalone, manifest and icons load, `sw.js` is served with no-cache and root scope, update toast waits for Reload, offline navigation shows the cached shell and offline bar. Run Lighthouse PWA checks. **Session 9 note:** no production Admin Web host is known from the repo, and `https://gabfix-eco.vercel.app` reset the connection from this machine. Local dev check only: `sw.js` registered at scope `/` and became active. Deploy or give the host URL before this item can close.
5. [ ] Confirm Web Push delivery in the Edge runtime (`npm:web-push` in `push-dispatch`; local Edge runtime test in session 8 showed the module loads and the Web Push branch runs, but a fake endpoint fails as expected). Still open: real browser subscription delivery from production. If it fails, switch to a Deno-native Web Push library. **Session 9:** with a real Chrome subscription on the local stack, `push-dispatch` returned `state = sent` (FCM accepted the push), but the automated Chrome did not show the notification. Real display on a normal browser and production delivery are still unconfirmed.
6. [ ] Check quiet hours on a device: manager, admin and customer relations skip a booking push between 21:00 and 07:00 (Kampala). Customer and technician pushes still arrive.
7. [ ] ERP realtime check: the header dot turns green; a change made on another device refreshes screens without polling. Turn on airplane mode: dot goes grey and polling resumes. Check project connection limits.
8. [~] Owner answers for §12 items 3, 4, 5, 6, 7 received (2026-12-16); item 8 (iOS Web Push) is still open. Phase 5 role layouts have started (see Phase 5 below).
9. [x] Update this doc at the end: tick items, recalculate the percentages, write the next-session checklist, and commit (session 10: recorded owner answers for §12 items 3–7 and updated Phase 5/6 rows and the overall % to ~54%).
10. [x] Phase 5 role tabs and screens added (session 11): admin Money · Staff · Activity; manager Dispatch · Approvals · Team. Typecheck passed; local `supabase db reset` passed. Not viewed on a device or emulator.
11. [~] Run the cross-role deep-link matrix on a device or emulator: each role sees only its tabs, and opening another role's screen returns to Home. Session 15 audited the guards from code: every route is either shared (Home, Profile, Alerts) or wrapped in `RequireRole` with a role list (see §Route-guard matrix); unknown routes fall through to expo-router's not-found screen. Still open: run the matrix on a device or emulator.
12. [x] Phase 6 sales workspace: schema, RLS, server RPCs, sales tabs (Home, Leads, Follow-ups, Customers, Commission), manager proposal decisions and admin commission approval/payout are done (session 12). Session 13 added sales notification events (proposal decided, commission approved/rejected/paid) and scheduled follow-up reminders (`20261216130000_sales_notifications.sql`, 5-minute cron, quiet-hours aware push). Local `supabase db reset`, local SQL test, `erp-app` typecheck and Deno check passed; `push-dispatch` redeployed. Session 14 applied the three new migrations (`20261216110000`, `20261216120000`, `20261216130000`) to production; migration list shows local and remote in sync. Open: device view.
13. [x] Multi-account, multi-role end-to-end test on the local stack (session 17): `backend/tests/multi-role-e2e.sql` runs in one transaction and rolls back. 31 checks passed across all 7 seed roles. Database-level only; no UI walkthrough or device run.

---

## Phase 0 — Decisions and prerequisites

### Local database checks (2026-12-15, local Supabase)
- Extensions present: `pg_net`, `pg_cron`, `pgcrypto`.
- `supabase_realtime` publication has 14 tables: `booking_messages`, `booking_threads`, `bookings`, `cash_disputes`, `cash_handovers`, `inspection_addenda`, `inspections`, `job_assignments`, `job_costs`, `notifications`, `payments`, `quotes`, `support_conversations`, `support_messages`. All have `replica identity full`.
- **`booking_items` is NOT in the publication**, but Admin Web listens to it. Add it (with `replica identity full`) in the Phase 4 migration.
- Cron: only `expire-stale-quotes` (`*/15 * * * *`).
- Notification trigger functions present: `notify_booking_message`, `notify_booking_created_admin`, `notify_booking_status_change`, `notify_cash_handover_admin`, `notify_cleaner_change_request`, `notify_assignment_change`, `notify_quote_change`, `notify_support_message`, `notify_support_ticket_admin`.
- B9 confirmed: technician push exists only for a new/returning assignment. No push for reschedule, job edit, reassign/remove or cancel.

### Owner decisions (§12)
1. **Answered (2026-12-15):** keep the current admin volume — admins get every progress step. Managers now get every progress step too.
2. **Answered (2026-12-15):** yes, quiet hours apply to manager, admin and customer relations for booking events. Uses each user's `notification_preferences` (default 21:00–07:00, Africa/Kampala). Customer and technician booking pushes always deliver.
3. **Answered (2026-12-16):** counts and queues on Admin mobile Home (the plan). No job list on Home.
4. **Answered (2026-12-16):** keep current behaviour — customer push on technician assignment stays as today; no extra staff pushes caused by customer actions.
5. **Answered (2026-12-16):** admin only — managers do not see job costs or commission amounts.
6. **Answered (2026-12-16):** one shop (current schema). No shop switcher.
7. **Answered (2026-12-16):** stages Lead → Contacted → Proposal → Won/Lost; commission entry is created when the deal is marked Won. Phase 6 is unblocked for schema work.
8. Web Push on iOS: Home Screen install accepted or restrict to Android/desktop — still open (no answer yet).
9. **Answered (2026-12-15):** yes, support-ticket notifications go to customer relations at once, with no on-shift check. Admins keep their current ticket notification.

### Not done yet
- Realtime connection/channel limits for the project plan (§6.6).
- Web Push from the Edge runtime spike (library choice) — Phase 4 prerequisite.

---

## Phase 1 — ERP notification correctness

### Backend
**File:** `backend/supabase/migrations/20261215110000_notifications_pipeline_phase1.sql`

- [x] `notifications` columns: `data` (jsonb, default `{}`), `category` (text, default `booking`), `event_key` (text). Implemented + local-Supabase-verified.
- [x] Indexes: unique `(user_id, event_key)` where `event_key` is not null; unread index `(user_id, created_at desc)` where `read_at` is null. Implemented + local-Supabase-verified.
- [x] Existing rows backfilled with a category from `type`. Implemented + local-Supabase-verified.
- [x] `unregister_device_token(p_token text)` RPC (security definer, deletes only the caller's own token). Implemented + local-Supabase-verified (callable).
- [x] Triggers now write `data` with `{ type, route, ...ids }` and `category`:
  - `notify_admins` (all admin fan-out)
  - `notify_booking_status_change` (customer + admin)
  - `notify_booking_created_admin`
  - `notify_cash_handover_admin`
  - `notify_support_ticket_admin`
  - `notify_cleaner_change_request`
  - `notify_quote_change`
  - `notify_assignment_change` (customer + technician)
- [x] Trigger smoke test (local, rolled back): a booking status update wrote customer/admin rows with `category = booking` and `data.route = /jobs/<id>`. local-Supabase-verified.
- [x] Applied to production (`npx supabase db push --remote=qdnlclphbnsddnixqnkv --yes`, 2026-12-15).
- [x] Edge function: no change needed for Phase 1 (the API reads/updates notifications only).

### ERP app (`erp-app/`)
- [x] `src/lib/push.ts`
  - Token lifecycle is per user (`registered = { userId, token }`); `syncPushToken(userId)` re-registers when the account changes.
  - `clearPushToken()` calls `unregister_device_token`; called from sign-out before `auth.signOut()`.
  - Second Android channel `updates` (importance 4) next to `critical` (importance 6).
  - Foreground push plays the alert sound for every category except `chat`.
  - Tap handler routes by `data.route` → `bookingId` → `/notifications`; marks the alert read when `data.notificationId` is present.
  - `getPushPermission()` for the Alerts screen banner.
- [x] `src/store/auth.tsx`
  - Sign-out: stop location sharing → clear push token → `auth.signOut()` → clear query cache (memory + persisted key).
  - Account switch on one device: cache of the previous profile is cleared in `loadProfile`.
- [x] `src/lib/query-persistence.ts`
  - Cache key is scoped per profile: `gabfix.portal.query-cache.<profileId>`.
  - `clearQueryCache(client, userId)` removes the account key and the old unscoped key.
- [x] `src/lib/notifications.tsx` (new)
  - `NotificationsProvider` mounted once in `src/app/_layout.tsx` after sign-in.
  - Queries all alerts (not only unread), 100 latest, chat excluded.
  - Realtime subscription on `notifications` filtered to `user_id=eq.<me>`: INSERT prepends + shows a 3.5 s toast; UPDATE patches read state.
  - Exposes one `unread` count, `markRead`, `toggleRead`, `markAllRead`, `pushPermission`.
- [x] `src/app/_layout.tsx`
  - `syncPushToken(profile.id)` on sign-in and on app foreground.
  - Cache restore/persist now scoped to `profile.id`.
  - `NotificationsProvider` wraps the navigator.
- [x] `src/app/(app)/home.tsx`
  - Removed the separate unread queries from `fetchHome` / `fetchCompany`; the bell now reads the provider's single unread count.
- [x] `src/app/(app)/notifications.tsx`
  - Segments **Unread / All**; read rows stay, greyed.
  - Tap → navigate to the row's route and mark read; long-press → toggle read/unread.
  - Unread dot coloured by category, title, body, day/time.
  - "Mark read" marks everything read.
  - Permission banner: "Turn on" requests permission and registers the token; "Open settings" opens device settings.
  - Empty-state text by role shape (company vs field staff).
- [x] `src/lib/database.types.ts`: added `unregister_device_token` RPC type.

### App icon badge (both apps, session 3)
- [x] `erp-app/src/lib/push.ts`: `setAppBadgeCount(count)` using `Notifications.setBadgeCountAsync`.
- [x] `erp-app/src/lib/notifications.tsx`: the provider sets the icon badge to its unread Alerts count and clears it to 0 on sign-out.
- [x] `client-app/src/lib/push.ts`: same `setAppBadgeCount(count)` helper.
- [x] `client-app/src/app/_layout.tsx`: sets the icon badge to the unread notifications drawer count and clears it to 0 on sign-out.
- [x] `push-dispatch`: Expo message now carries `badge` = the recipient's unread non-chat alert count, so an iOS icon badge is right after a push while the app is closed. Redeployed to production.
- [x] Checks: `npx tsc --noEmit` passed in `erp-app` and `client-app`; deployed `push-dispatch` returned HTTP 200 to a safe probe.
- [ ] Not checked on a real phone. Android launchers without icon badge support will not show a number.

### Extra fix in this session — Schedule page
- [x] `erp-app/src/app/(app)/schedule.tsx`: technician query now embeds `job_assignments!inner(technician_id, status)` (the old query filtered on `job_assignments.technician_id` without an embed, which gave "not an embedded resource"). Technician sees only their own assigned jobs plus weekly pattern, hours cap and overrides.
- [x] Admin and manager now see all jobs on the schedule and their statuses (no technician pattern cards).
- [x] Error state and list have pull-to-refresh plus tap-to-retry.
- [x] Check: `npx tsc --noEmit` in `erp-app` passed. Not viewed on a device yet.

### Verification state (Phase 1)
- Migration applied to local stack: local-Supabase-verified (triggers tested in a rolled-back transaction).
- `npx tsc --noEmit` in `erp-app`: passed.
- Not viewed in a browser, emulator or device yet. Not checked: realtime delivery, toast, sound, sign-out token removal on a phone.

### Remaining Phase 1 gaps (session 4 updates)
- [x] Archive read alerts older than 30 days by query (`erp-app/src/lib/notifications.tsx`: unread rows always stay, read rows only from the last 30 days).
- [x] Tab badges: polling runs only while the live status is not `live`; `LiveProvider` invalidates the badge queries when the tables change.
- [x] Row icons by category on alert rows (booking, cash, inspection, support, system, promo) with an unread dot.
- [x] Client app push fix (`client-app/src/lib/push.ts`): installs the foreground notification handler, creates the `critical` and `updates` Android channels on every launch (not only during the permission prompt), and retries token registration on foreground (`client-app/src/app/_layout.tsx`). The server sends pushes on `critical` / `updates`; a missing channel made Android drop them.
- [x] ERP week calendar (`erp-app/src/components/jobs/week-calendar.tsx`): shows active + completed bookings, coloured by status with a legend, and filters to the technician's own jobs for technicians.

---

## Phase 2 — Event pipeline and push dispatch (done on 2026-12-15; device check open)

**Migration:** `backend/supabase/migrations/20261215130000_notifications_pipeline_phase2.sql`
**Functions:** `backend/supabase/functions/push-dispatch/`, `backend/supabase/functions/push-receipts/`, `backend/supabase/functions/_shared/push.ts`

### Owner answers used
- [x] Decision 1: keep the current admin volume (every booking status step); add managers to every progress step.
- [x] Decision 2: quiet hours apply to manager, admin and customer relations for booking events. Uses each user's `notification_preferences` (default 21:00–07:00, Africa/Kampala). Customer and technician booking pushes always deliver.
- [x] Decision 9: support tickets go to customer relations at once, with no on-shift check. Admins keep their current ticket notification.

### Event core
- [x] Tables `events`, `event_recipients` and `push_deliveries`, RLS enabled with no policies (server functions only).
- [x] `push_settings` row with the production function URLs; `notifications.actor_id` and `push_state`; `device_tokens.last_error` and `disabled_at`. Existing notification rows set to `push_state = 'sent'` so old rows are not sent again.
- [x] `event_recipients(type, booking, payload)` implements the audience matrix.
- [x] `emit_event(...)` records the event, drops the actor, inserts one notification per recipient, and de-duplicates on `(user_id, event_key)`.

### Triggers moved to `emit_event`
- [x] `notify_booking_status_change`: customer + admins (kept) + managers; on cancel also technicians, customer relations (own booking). Customer wording unchanged.
- [x] `notify_booking_created_admin`: admins + managers + customer relations.
- [x] `notify_assignment_change`: assigned (customer, technician, manager), accepted (manager), declined (manager + admin), removed (technician + manager).
- [x] `notify_quote_change`: customer + manager.
- [x] `notify_cash_handover_admin`: admins + manager.
- [x] `notify_support_ticket_admin`: admins + customer relations.
- [x] `notify_cleaner_change_request`: admins + manager.
- [x] New: reschedule (`notify_booking_rescheduled`) → customer, active technicians, manager.
- [x] New: job edit on an assigned job (`notify_booking_items_changed`) → customer, active technicians, manager.
- [x] Removed direct `queue_expo_push` calls from these triggers. Chat (`notify_booking_message`) and support messages (`notify_support_message`) untouched.

### Dispatcher and cron
- [x] `notifications` INSERT trigger `notifications_push_dispatch` asks `push-dispatch` via `pg_net` with the new `notification_id`.
- [x] Cron `dispatch-pending-pushes` (every minute) retries pending rows; cron `push-receipts` (every 15 min) calls the receipt job.
- [x] `push-dispatch`: checks recipient and preferences, applies quiet hours, sends Expo batches of 100 (`updates` channel for system/promo, `critical` otherwise), writes `push_deliveries`, sets `push_state` to sent/skipped/failed.
- [x] `push-receipts`: marks delivered/failed, deletes tokens that return `DeviceNotRegistered`, stores other errors in `device_tokens.last_error`.
- [x] `config.toml`: `verify_jwt = false` for both functions.

### Checks done
- [x] Local smoke test (rolled back): created, scheduled, assigned, accepted, rescheduled, job edited, quote, cash handover, support ticket, removed, cancelled — each reached only the expected audiences; dedupe (second insert = 0); actor exclusion (185 of 186 admins when one admin is the actor). local-Supabase-verified.
- [x] Migration applied to local and to production (`npx supabase db push --remote=qdnlclphbnsddnixqnkv --yes`).
- [x] `push-dispatch` and `push-receipts` deployed to production. Both returned HTTP 200 to a safe probe (unknown notification id / no rows).
- [x] `npx tsc --noEmit` in `erp-app`: passed.
- [ ] Not checked on a real device: push delivery, quiet-hours skip, token pruning.

### Remaining Phase 2 gaps (session 4 updates)
- [x] Events added on `emit_event` (`backend/supabase/migrations/20261215150000_notifications_pipeline_events.sql`): payment paid (customer push, manager row only), payment failed (manager + admin), cash dispute opened (technician + manager + admin), inspection required / scheduled / submitted (customer + manager + assigned inspector), job cost entered (admin row only until §12 item 5).
- [x] Webhook secret: the database generates it once into `push_settings.webhook_secret` (`20261215140000_push_webhook_secret.sql`, no literal in the repo). `push-dispatch` and `push-receipts` read it from that table, reject calls without the matching `x-push-secret` header (HTTP 401 checked on production), and were redeployed. The dispatch and receipt triggers and crons already send the header.
- [x] Local smoke test (rolled back) of the new triggers: paid → customer pending + manager row_only; failed → manager + 186 admins; dispute → technician + manager + admins, category `cash`, route `/cash`; inspection required/scheduled/submitted → customer + manager (+ inspector when assigned), category `inspection`; job cost → 186 admins row_only, 0 manager.
- [ ] Commission-ready event waits for the sales schema (Phase 6).
- [ ] Customer push on technician assignment stays as today until §12 item 4 is decided.
- [ ] Real-device push check is still open.

### Session 6 — push page-section targets (built, not deployed)
- [x] Client app (`client-app/src/lib/push.ts`): `routeForPushData` maps a support conversation to `/chat/support`, a `ticketId` to `/help/tickets/:id`, a quote to `/quote/:quoteId`, otherwise `/booking/:bookingId`; the drawer item now carries `section`.
- [x] Client chat screen (`client-app/src/app/chat/[threadId].tsx`): reads the `section` param and scrolls to the top when one is given, so a tap lands at the start of that part. `/chat/support` resolves to the support conversation.
- [x] Client store (`client-app/src/store/notifications.ts`): `AppNotification` gained `section`.
- [x] ERP job screen (`erp-app/src/app/(app)/jobs/[id].tsx`): reads the `section` param and shows a short banner naming the section (quote, payment, inspection, handover, cleaner, booking), then clears it.
- [x] ERP support screen rebuilt (`erp-app/src/app/(app)/support/index.tsx`) with `erp-app/src/lib/nav.ts` for the deliveries target.
- [x] `push-dispatch` now puts `section` and `notificationId` into every pushed payload (Expo and Web Push), so a push and its in-app row open the same place.
- [x] New migration `20261216090000_push_sections.sql`: `push_section(type, payload)` helper and a back-fill of `section` on existing notification rows. Local `supabase db reset` passes with it.
- [x] Trigger functions now write `section` for new notifications: additive migration `20261216100000_emit_event_section.sql` replaces `emit_event` and extends `push_section` (quote/support/chat payload types). Local reset passed; local test showed a payment event row carries `section = payment` and all local rows have a section.
- [x] Applied to production (2026-12-16): migration history matched, `supabase db push --linked --yes` applied `20261216090000_push_sections.sql` and `20261216100000_emit_event_section.sql`.
- [x] `push-dispatch` redeployed to production (2026-12-16). Session 8: Deno type-check passed for `push-dispatch` and `push-receipts` (`npx -y deno check --node-modules-dir=auto`). Session 8 also fixed the `columns` select in `push-dispatch` that asked for a missing `notifications.notification_id` column, and redeployed.
- [x] Client tap routing fixed (session 7): push taps and alert rows pass the `section` query param (`withSection` in `client-app/src/lib/push.ts`), and the booking screen shows a short section hint.
- [ ] Not checked on a real phone: tap a push and an alert row, confirm the right page and section open.

## Phase 3 — ERP realtime (session 4 build)
- [x] `erp-app/src/lib/live.tsx`: `LiveProvider` mounts one channel per signed-in role with a unique name, subscribes to that role's tables (technician: own assignments filter + bookings, inspections, payments, cash handovers, booking messages; manager/admin: all job, quote, inspection, cash, dispute, cost and badge tables; customer relations: bookings + support; sales: bookings + quotes), debounces invalidation per query-key prefix (400 ms), sets status `connecting | live | offline`, and reconciles all keys when the channel subscribes and when the app returns to the foreground.
- [x] Header status dot added in `erp-app/src/components/ui/screen.tsx` (green live, amber connecting, grey offline).
- [x] Screens refresh through their existing query keys (`jobs`, `job`, `home`, `company`, `schedule`, `cash`, `inspections`, `inspection`, `badges`); no screen rewrite was needed.
- [x] Polling is now only the offline fallback in `useTabBadges` (chat 15 s / jobs and cash 60 s only while status is not `live`); the old ad-hoc tab-badges channel was removed.
- [ ] Not checked on a real device or emulator yet; no connection-limit load check yet.

### Session 5 — client-app push workflow restored on the pipeline
- [x] Migration `20261215170000_client_push_pipeline.sql`: `notify_booking_message` and `notify_support_message` now use `emit_event` with explicit recipients, so chat and support replies get the same retries, receipts, badge and dead-token cleanup as every other event. Chat rows keep `type = 'chat'` (not in Alerts, not counted in the badge).
- [x] `event_recipients` accepts an explicit `recipients` list for `chat_message` and `support_message`.
- [x] `client-app/src/lib/push.ts`: `installNotificationBridge()` adds foreground pushes to the drawer (except chat, handled by Messages) and opens the matching screen on tap (`/booking/:id`, `/chat/:threadId`, `/quote/:id`, `/help/tickets/:id`, `/notifications`); mounted in `client-app/src/app/_layout.tsx`.
- [x] Local smoke test (rolled back): a chat message produced one `chat` notification for the other participant; a staff support reply produced one `support` notification for the customer with category `support`.
- [x] Production DB push applied for the new migrations.
- [ ] Not runtime-tested on a real phone yet.

## Phase 4 — Admin Web PWA and Web Push (session 5 build)
- [x] Manifest (`public/manifest.webmanifest`), icons 192/512/maskable-512/apple-touch generated from `gabfix-logo.png` (`scripts/make-icons.ps1`), `index.html` PWA meta, `theme_color #1C411E`.
- [x] Service worker (`public/sw.js`): precaches the shell, runtime-caches same-origin hashed assets, never caches Supabase REST/Auth/Realtime/Edge URLs, navigation offline fallback, push + notificationclick (focus tab, post route), pushsubscriptionchange (ask the page to re-register), waits for `SKIP_WAITING` on update.
- [x] Install card and "New version available" toast (`PwaPrompts.tsx`), offline bar, registration/update logic (`lib/pwa.ts`). Headers for `sw.js` (no-cache, root scope) and manifest added in `vercel.json` and `.htaccess`.
- [x] Migration `20261215160000_phase4_admin_web_pwa.sql`: `booking_items` in the Realtime publication with `replica identity full`; `web_push_subscriptions` (RLS own rows); `register_web_push` / `unregister_web_push` RPCs. Local test passed.
- [x] Web Push client (`lib/webPush.ts`): support/state detection, iOS "add to Home Screen first" message, permission from a user gesture only, subscribe via `PushManager`, register RPC, test button, unregister on sign-out, subscription resync.
- [x] Alert controls: `WebPushCard` in the bell popover footer (compact) and Settings → Notifications (full), with states unsupported / iOS install / denied / off / on, Send test, and platform notes.
- [x] Bell rebuilt: **Notifications** (server notifications table, live inserts/updates, persisted read state, click opens page and marks read, mark all read) split from **Needs attention** (`buildDeskNotifications`, local clear only). Unread badge counts server alerts; yellow dot flags attention items. Unread count sets the browser app badge where supported.
- [x] Admin Web `live.ts`: resume reload on `visibilitychange` and `online`.
- [x] `push-dispatch`: Web Push branch with `npm:web-push@3.6.7` and VAPID secrets (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` set in production); removes subscriptions on HTTP 404/410; deploy succeeded.
- [x] API route `POST /notifications/test-push` (signed-in staff): inserts a `system` notification for the caller, which goes through the normal pipeline to every registered phone and browser. `api` redeployed.
- [x] Checks: `admin-web` typecheck passed; `npm run build` passed and emitted `manifest.webmanifest`, `sw.js`, icons and `privacy-policy.html`; `client-app` and `erp-app` typechecks passed.
- [ ] Not checked in a browser or on a phone: install prompt, update toast, real Web Push delivery from the Edge runtime with `npm:web-push`, click routing, sign-out unregister.
- [ ] Production-host checks (Vercel env `VITE_VAPID_PUBLIC_KEY`, SW scope/headers, Lighthouse PWA). Admin Web is not deployed by this session.

## Phase 5 — Route-guard matrix (code audit, session 15)

Every route under `erp-app/src/app/(app)` is either shared or wrapped in `RequireRole`. A role that is not listed is redirected to `/home`.

| Route | Allowed roles | File |
|---|---|---|
| `/home` | all | `home.tsx` (sections per role) |
| `/profile` | all | `profile.tsx` |
| `/notifications` | all | `notifications.tsx` |
| `/jobs`, `/jobs/[id]` | technician, manager, admin, customer_relations | `jobs/_layout.tsx` |
| `/chat`, `/chat/[bookingId]` | technician, manager, admin, customer_relations, sales_operator | `chat/_layout.tsx` |
| `/inspections`, `/inspections/[id]` | technician, manager, admin | `inspections/_layout.tsx` |
| `/laundry`, `/laundry/[id]`, `/laundry/machines`, `/laundry/new`, `/laundry/prices` | laundry_operator | `laundry/_layout.tsx` |
| `/cash` | technician, manager, admin | `cash.tsx` |
| `/schedule` | technician, manager, admin | `schedule.tsx` |
| `/support` | customer_relations, manager, admin | `support/index.tsx` |
| `/money` | admin | `money.tsx` |
| `/staff` | admin | `staff.tsx` |
| `/activity` | admin | `activity.tsx` |
| `/dispatch` | manager, admin | `dispatch.tsx` |
| `/approvals` | manager, admin | `approvals.tsx` |
| `/team` | manager, admin | `team.tsx` |
| `/leads` | sales_operator, manager, admin | `leads.tsx` |
| `/follow-ups` | sales_operator, admin | `follow-ups.tsx` |
| `/customers` | sales_operator, manager, admin | `customers.tsx` |
| `/commission` | sales_operator, admin | `commission.tsx` |

Visible tabs per role come from `ROLE_NAV` in `erp-app/src/lib/nav.ts`; hidden tab screens stay mounted with `href: null` so a deep link reaches the guard and redirects. Note: `sales_operator` can open `/chat` by deep link but has no Chat tab.

## Phase 5 — Role layouts (in progress)
- [x] `nav.ts` is the navigation source (`ROLE_NAV`, `HOME_SECTIONS`, `MAX_TABS = 5`); tab bar renders from it; Chat is no longer a permanent tab (opens from jobs/Home). `home.tsx` is a thin host; sections live in `src/features/<role>/home.tsx`. Implemented, `erp-app` typecheck passed.
- [x] Dedicated admin tabs added: `money.tsx` (cost approve/reject, commission list, cash handovers and disputes), `staff.tsx` (invites, revoke, reset phone, deactivate/reactivate, reactivation requests), `activity.tsx` (notification feed). Manager tabs added: `dispatch.tsx` (eligible technicians, assign lead/helper), `approvals.tsx` (confirm bookings, cancellation decisions, quote answers, inspection links), `team.tsx` (technician roster and today's jobs). Tab bar shows only the role's tabs; new icons added. Implemented, `erp-app` typecheck passed; not viewed on a device or emulator.
- [~] Technician home (next job, today's work, inspections), admin home (company pulse counts, Needs you queue, new bookings feed, staff; no job list per owner answer), manager home (decision queue, today's team jobs, exceptions), laundry home (orders by stage, due today, shop cash and machines), customer relations home (support queue, follow-ups, customer search) are first versions. Open: sales screens (Phase 6).
- [~] Route guards: `RequireRole` wraps the laundry, jobs, chat and inspections stacks and the cash, schedule and support screens, plus the new admin and manager tabs; hidden tabs use `href: null`. Open: cross-role deep-link test matrix on a device or emulator.
- [x] Staff reactivation/active database functions (`20261216110000_staff_active_reactivation.sql`, additive). Local `supabase db reset` passed. Applied to production in session 14.

## Phase 6 — Sales workspace (in progress)
- [x] Sales schema migration with RLS (`20261216120000_sales_workspace.sql`): stages Lead → Contacted → Proposal → Won/Lost; commission entry created once at Won (3% of linked booking total or proposal amount); sales operator sees own leads/follow-ups/commission; managers see proposals and decide; commission approve/pay is admin-only; owner reads own amount and status only. Local `supabase db reset` passed.
- [x] Sales screens: tabs Home · Leads · Follow-ups · Customers · Commission; Leads has stage chips, lead form, inline lead detail with stage change and proposals; Follow-ups has overdue/today/upcoming, complete and +1 day; Customers shows linked proposals and booking status read-only; Commission shows own amount/status only. `erp-app` typecheck passed; not viewed on a device or emulator.
- [x] Manager Approvals adds sales proposals (confirm/decline); admin Money adds sales commission (approve/reject, mark paid).
- [x] Follow-up reminders (scheduled server-side, quiet-hours aware) and sales push events (proposal decided, commission decided/paid) are built in `20261216130000_sales_notifications.sql`. Local SQL test (rolled back) showed the notifications with category `sales` and the right route; the reminder ran once only because `reminded_at` is set. Quiet hours apply to category `sales` in `_shared/push.ts`; `push-dispatch` redeployed. Not viewed on a device or emulator.
- [x] The three migrations (`20261216110000_staff_active_reactivation.sql`, `20261216120000_sales_workspace.sql`, `20261216130000_sales_notifications.sql`) are applied to production (session 14).
- [x] Sales tables added to the Realtime publication with replica identity full (`20261216140000_realtime_sales_laundry.sql`, session 19). LiveProvider subscribes to sales_leads, sales_proposals, sales_follow_ups and commission_entries for sales_operator. Applied to production.

## Phase 7 — Hardening and release (in progress)
- [x] Update the D26 rules and the §15.13 open-points table in `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md` with the owner decisions (session 15).
- [x] Multi-account, multi-role end-to-end test on the local stack (`backend/tests/multi-role-e2e.sql`, session 17; database-level, rolled back, 31 checks passed).
- [ ] Real-device push pass (foreground, background, terminated), deep links, quiet hours.
- [x] Update the ecosystem progress doc (`gabfix-eco-progress.md`) header rows and session record (§7c, session 16). The older checklist files belong to earlier workstreams; this doc is the live checklist.

---

## Files touched so far
- `backend/supabase/migrations/20261215110000_notifications_pipeline_phase1.sql` (new)
- `erp-app/src/lib/push.ts`
- `erp-app/src/lib/query-persistence.ts`
- `erp-app/src/lib/notifications.tsx` (new)
- `erp-app/src/store/auth.tsx`
- `erp-app/src/app/_layout.tsx`
- `erp-app/src/app/(app)/notifications.tsx`
- `erp-app/src/app/(app)/home.tsx`
- `erp-app/src/lib/database.types.ts`
- `erp-app/src/app/(app)/schedule.tsx` (technician embed fix + company schedule)
- `erp-app/src/app/(app)/_layout.tsx` (tab cap: laundry tab now laundry operator only)
- `erp-app/src/components/navigation/brand-tab-bar.tsx` (hard limit of 6 tabs)
- `backend/supabase/migrations/20261215130000_notifications_pipeline_phase2.sql` (new)
- `backend/supabase/functions/_shared/push.ts` (new)
- `backend/supabase/functions/push-dispatch/index.ts` (new)
- `backend/supabase/functions/push-receipts/index.ts` (new)
- `backend/supabase/config.toml` (function JWT settings)
- `client-app/src/lib/push.ts` (app badge helper; foreground handler; Android channels on every launch)
- `client-app/src/app/_layout.tsx` (badge sync with unread count; foreground push retry)
- `backend/supabase/migrations/20261215140000_push_webhook_secret.sql` (new)
- `backend/supabase/migrations/20261215150000_notifications_pipeline_events.sql` (new)
- `backend/supabase/functions/_shared/push.ts` (secret read from `push_settings`)
- `erp-app/src/lib/notifications.tsx` (30-day archive query)
- `erp-app/src/app/(app)/notifications.tsx` (category row icons)
- `erp-app/src/lib/live.tsx` (new; LiveProvider)
- `erp-app/src/lib/tab-badges.ts` (polling only when realtime is offline)
- `erp-app/src/components/ui/screen.tsx` (live status dot)
- `erp-app/src/components/jobs/week-calendar.tsx` (status colours, legend, technician filter)
- `backend/supabase/migrations/20261215160000_phase4_admin_web_pwa.sql` (new)
- `backend/supabase/migrations/20261215170000_client_push_pipeline.sql` (new)
- `backend/supabase/functions/push-dispatch/index.ts` (Web Push branch, VAPID)
- `backend/supabase/functions/api/index.ts` (`POST /notifications/test-push`)
- `client-app/src/lib/push.ts`, `client-app/src/app/_layout.tsx` (notification bridge)
- `backend/supabase/migrations/20261216140000_realtime_sales_laundry.sql` (new; session 19)
- `erp-app/src/lib/live.tsx` (sales and laundry table subscriptions; session 19)
- `admin-web/public/manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `sw.js` (new)
- `admin-web/scripts/make-icons.ps1` (new)
- `admin-web/index.html`, `vercel.json`, `.htaccess`, `.env.example`, `.env.local`
- `admin-web/src/lib/pwa.ts`, `webPush.ts`, `notifications-inbox.ts`, `notification-routes.ts`, `live.ts`, `database.types.ts`
- `admin-web/src/components/WebPushCard.tsx`, `PwaPrompts.tsx`, `Topbar.tsx`
- `admin-web/src/App.tsx`, `pages/Settings.tsx`, `styles.css`
- `backend/supabase/migrations/20261216090000_push_sections.sql` (new, session 6; applied to production session 7)
- `backend/supabase/migrations/20261216100000_emit_event_section.sql` (new, session 7; applied to production)
- `backend/supabase/functions/push-dispatch/index.ts`, `_shared/push.ts` (session 6: `section` + `notificationId` in pushed payload; session 8: removed bad `notification_id` select column and unused type field)
- `client-app/src/lib/push.ts`, `client-app/src/store/notifications.ts`, `client-app/src/app/chat/[threadId].tsx` (session 6)
- `client-app/src/lib/push.ts`, `client-app/src/app/notifications.tsx`, `client-app/src/app/booking/[id].tsx` (session 7: section query param on taps and booking hint)
- `erp-app/src/lib/nav.ts` (new), `erp-app/src/app/(app)/support/index.tsx` (rebuilt), `erp-app/src/app/(app)/jobs/[id].tsx` (session 6 section banner)
- `erp-app/src/lib/nav.ts` (session 10 rewrite: `ROLE_NAV`, `HOME_SECTIONS`, `navFor`, `MAX_TABS = 5`)
- `erp-app/src/app/(app)/home.tsx` (session 10: thin host), `erp-app/src/app/(app)/_layout.tsx` (session 10: tabs from `ROLE_NAV`)
- `erp-app/src/features/home/kit.tsx`, `erp-app/src/features/home/sections.tsx` (new, session 10)
- `erp-app/src/features/technician/home.tsx`, `admin/home.tsx`, `manager/home.tsx`, `laundry/home.tsx`, `customer-relations/home.tsx`, `generic/home.tsx` (new, session 10)
- `erp-app/src/components/require-role.tsx` (new, session 10); guards in `laundry/_layout.tsx`, `jobs/_layout.tsx`, `chat/_layout.tsx`, `inspections/_layout.tsx`, `cash.tsx`, `schedule.tsx`, `support/index.tsx`
- `erp-app/src/app/(app)/money.tsx`, `staff.tsx`, `activity.tsx`, `dispatch.tsx`, `approvals.tsx`, `team.tsx` (new, session 11)
- `erp-app/src/lib/rpc.ts` (new, session 11), `erp-app/src/lib/staff-api.ts` (owner routes, session 11), `erp-app/src/components/navigation/brand-tab-bar.tsx` (new tab icons, session 11)
- `backend/supabase/migrations/20261216110000_staff_active_reactivation.sql` (new, session 11; local reset passed)
- `backend/supabase/migrations/20261216120000_sales_workspace.sql` (new, session 12; local reset passed)
- `erp-app/src/app/(app)/leads.tsx`, `follow-ups.tsx`, `customers.tsx`, `commission.tsx` (new, session 12); `features/generic/home.tsx` (session 12 sales sections); `approvals.tsx`, `money.tsx` (session 12 sales proposals/commission)
- `backend/supabase/migrations/20261216130000_sales_notifications.sql` (new, session 13; local reset passed); `backend/supabase/functions/_shared/push.ts` (session 13 quiet hours for `sales`); `erp-app/src/app/(app)/notifications.tsx` (session 13 `sales` category icon/colour)
- `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md` (session 15: D26 rules, event coverage, §15.13 open-points table with owner decisions)
- `gabfix-eco-progress.md` (session 16: header rows, §7c Notifs & State session record)
- `backend/tests/multi-role-e2e.sql` (new, session 17: local multi-role end-to-end test)
