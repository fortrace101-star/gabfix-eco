# Notifs & State — Implementation Progress

Tracks the implementation of `Notifs&State.md` (Realtime, Notifications, PWA and Role-Adaptive ERP Layout).

**Verification states used below** (kept separate, as the plan requires):
- **implemented** — code/migration written.
- **local-Supabase-verified** — applied to the local stack (`127.0.0.1:54321`) and checked with SQL.
- **typecheck/build** — TypeScript or build check passed.
- **browser-verified** — checked in a browser or emulator.
- **device-verified** — checked on a real phone.

Last updated: 2026-12-15 (session 3).

---

## Progress by percentage

Update this table at the end of every session. Phase % is the share of that phase's checklist items ticked. Overall % is the average of the eight phase percentages.

| Phase | Scope | % complete | Status |
|---|---|---|---|
| 0 | Decisions and prerequisites | 50% | Local checks and owner decisions 1, 2 and 9 are done. Decisions 3–8, Realtime limits and the Web Push spike are open. |
| 1 | ERP notification correctness | 85% | Built and pushed. Icon badge added. Open: 30-day archive query, row icons, device check. |
| 2 | Event pipeline and push dispatch | 80% | Built and deployed to production. Open: device check, remaining event triggers, webhook secret. |
| 3 | ERP realtime (`LiveProvider`) | 0% | Not started. |
| 4 | Admin Web PWA and Web Push | 0% | Not started. |
| 5 | Role layouts for roles with existing data | 5% | Schedule is role-aware and the tab bar is capped at 6 tabs. Role layouts are not started. |
| 6 | Sales workspace | 0% | Blocked on the sales schema decision (§12 item 7). |
| 7 | Hardening and release | 0% | Not started. |
| **Overall** | | **~28%** | |

### Session log

| Date | Session | Overall % after |
|---|---|---|
| 2026-12-15 | Session 1: Phase 0 checks, Phase 1 build, progress doc created. | ~16% |
| 2026-12-15 | Session 2: Phase 1 pushed to production; Schedule fixed by role; Phase 2 built and deployed; tab bar capped at 6 tabs. | ~27% |
| 2026-12-15 | Session 3: App icon badge for both apps; percentage tracking and next-session checklist added. | ~28% |

### Next session checklist

1. [ ] Real-device pass on both apps: icon badge equals the unread Alerts / notifications count, goes to 0 when all are read, and clears on sign-out. Test a push in foreground, background and with the app closed. Test tap-to-open and mark-read.
2. [ ] Check quiet hours on a device: manager, admin and customer relations skip a booking push between 21:00 and 07:00 (Kampala). Customer and technician pushes still arrive.
3. [ ] Set `PUSH_WEBHOOK_SECRET` in Edge Function secrets and in `push_settings.webhook_secret`. Confirm a call without the header gets HTTP 401.
4. [ ] Add the missing events on `emit_event`: payment received, payment failed, cash disputed, inspection required / scheduled / submitted, job cost entered, commission ready.
5. [ ] Close the Phase 1 gaps: 30-day archive query for read alerts in the Alerts list; category icons on alert rows.
6. [ ] Start Phase 3: add `LiveProvider` in `erp-app` (role-grouped channels, debounced invalidation, live status dot, resume reconciliation). Wire Home, Jobs, Job detail, Schedule, Cash and Inspections. Keep polling only as the offline fallback.
7. [ ] Get owner answers for open §12 items 3, 4, 5, 6, 7 and 8 before the phases they block.
8. [ ] Update this doc at the end: tick items, recalculate the percentages, write the next-session checklist, and commit.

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
3. Admin mobile "overview": counts and queues (plan) vs a job list — open.
4. D26 open items: customer push on technician assignment (kept as today); extra staff pushes caused by customer actions — open.
5. Manager visibility of job costs and commission amounts (assumed admin-only) — open.
6. Laundry "shops": one shop or several — open.
7. Sales pipeline stages and sales schema (Phase 6) — open.
8. Web Push on iOS: Home Screen install accepted or restrict to Android/desktop — open.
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

### Remaining Phase 1 gaps
- [ ] Archive read alerts older than 30 days by query (§7.3).
- [ ] Tab badges: keep polling only as fallback when the live status is offline (§6.2 / Phase 3 dependency).
- [ ] Row icons by category: only a coloured unread dot is shown today.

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

### Remaining Phase 2 gaps
- [ ] Events with no trigger yet: payment received/failed, cash disputed, inspection required/scheduled/submitted, job cost entered, commission ready. Add them on `emit_event` in a follow-up.
- [ ] `PUSH_WEBHOOK_SECRET` is not set. Both functions are callable without a key, but they only act on pending notification rows. Set the secret in Edge env and in `push_settings.webhook_secret` to require it.
- [ ] Customer push on technician assignment stays as today until §12 item 4 is decided.

## Phase 3 — ERP realtime (not started)
- [ ] `LiveProvider` with role-grouped channels, debounced invalidation, status dot, resume reconciliation.
- [ ] Wire Home / Jobs / Job detail / Schedule / Cash / Inspections to live keys; retire polling when live.
- [ ] Connection-limit load check.

## Phase 4 — Admin Web PWA and Web Push (not started)
- [ ] Manifest, icons (192 / 512 / maskable), service worker, install UX, update toast.
- [ ] `web_push_subscriptions` table and RPCs; subscribe UI; platform messaging.
- [ ] `push-dispatch` Web Push branch; test endpoint.
- [ ] Bell rebuild: Notifications (table, live, history) vs Needs attention; `notifications` subscription in `live.ts`.
- [ ] Add `booking_items` to the realtime publication with `replica identity full`.
- [ ] Production-host checks (SW scope, headers, rewrite rules).

## Phase 5 — Role layouts (not started)
- [ ] `nav.ts`, `ROLE_NAV`, `HOME_SECTIONS`; split `home.tsx` into per-role features.
- [ ] Technician, admin, manager, customer relations, laundry home layouts.
- [ ] Route guards and the cross-role test matrix.

## Phase 6 — Sales workspace (not started, blocked on schema)
- [ ] Sales schema migration with RLS; eight screens; commission via server RPC; follow-up reminders.

## Phase 7 — Hardening and release (not started)
- [ ] Multi-account, multi-role end-to-end test.
- [ ] Real-device push pass (foreground, background, terminated), deep links, quiet hours.
- [ ] Update `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md` (D26 matrix), checklists and ecosystem progress.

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
- `client-app/src/lib/push.ts` (app badge helper)
- `client-app/src/app/_layout.tsx` (badge sync with unread count)
