# Notifs & State — Implementation Progress

Tracks the implementation of `Notifs&State.md` (Realtime, Notifications, PWA and Role-Adaptive ERP Layout).

**Verification states used below** (kept separate, as the plan requires):
- **implemented** — code/migration written.
- **local-Supabase-verified** — applied to the local stack (`127.0.0.1:54321`) and checked with SQL.
- **typecheck/build** — TypeScript or build check passed.
- **browser-verified** — checked in a browser or emulator.
- **device-verified** — checked on a real phone.

Last updated: 2026-12-15.

---

## Overall status

| Phase | Scope | Status |
|---|---|---|
| 0 | Decisions and prerequisites | Partly done — local checks done; owner decisions §12 still open (see below) |
| 1 | ERP notification correctness | Implemented; backend local-Supabase-verified; ERP typecheck passed; not yet seen in a running app/device |
| 2 | Event pipeline and push dispatch | Not started — blocked on §12 decisions 1 and 2 (admin push volume, staff quiet hours) |
| 3 | ERP realtime (`LiveProvider`) | Not started |
| 4 | Admin Web PWA and Web Push | Not started |
| 5 | Role layouts for roles with existing data | Not started |
| 6 | Sales workspace | Not started — blocked on sales schema decision (§12 item 7) |
| 7 | Hardening and release | Not started |

---

## Phase 0 — Decisions and prerequisites

### Local database checks (2026-12-15, local Supabase)
- Extensions present: `pg_net`, `pg_cron`, `pgcrypto`.
- `supabase_realtime` publication has 14 tables: `booking_messages`, `booking_threads`, `bookings`, `cash_disputes`, `cash_handovers`, `inspection_addenda`, `inspections`, `job_assignments`, `job_costs`, `notifications`, `payments`, `quotes`, `support_conversations`, `support_messages`. All have `replica identity full`.
- **`booking_items` is NOT in the publication**, but Admin Web listens to it. Add it (with `replica identity full`) in the Phase 4 migration.
- Cron: only `expire-stale-quotes` (`*/15 * * * *`).
- Notification trigger functions present: `notify_booking_message`, `notify_booking_created_admin`, `notify_booking_status_change`, `notify_cash_handover_admin`, `notify_cleaner_change_request`, `notify_assignment_change`, `notify_quote_change`, `notify_support_message`, `notify_support_ticket_admin`.
- B9 confirmed: technician push exists only for a new/returning assignment. No push for reschedule, job edit, reassign/remove or cancel.

### Open owner decisions (§12) — nothing built for these yet
1. Admin push volume: D26 (admin = new bookings + exceptions only; manager = every progress step) overrides today's admin-every-step behaviour. **Blocks Phase 2 admin/manager changes.**
2. Quiet hours for manager, admin and customer relations. **Blocks Phase 2 delivery rules.**
3. Admin mobile "overview": counts and queues (plan) vs a job list.
4. D26 open items: customer push on technician assignment; extra staff pushes caused by customer actions. Kept off.
5. Manager visibility of job costs and commission amounts (assumed admin-only).
6. Laundry "shops": one shop or several.
7. Sales pipeline stages and sales schema (Phase 6).
8. Web Push on iOS: Home Screen install accepted or restrict to Android/desktop.
9. Support-ticket push when no one is on shift.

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

## Phase 2 — Event pipeline and push dispatch (next checklist, not started)

**Before building — owner answers needed (§12):**
- [ ] Decision 1: admin push volume — D26 (new bookings + exceptions only) vs today's admin-every-step; manager gets every progress step.
- [ ] Decision 2: quiet hours for manager, admin and customer relations (start, end, time zone, which categories bypass).
- [ ] Decision 9: support-ticket push when no one is on shift.

**Step 2.1 — Event core (new migration, additive):**
- [ ] Table `events` (`id`, `type`, `booking_id`, `actor_id`, `payload jsonb`, `created_at`).
- [ ] Table `event_recipients` (`event_id`, `user_id`, `event_key`, unique `(user_id, event_key)`) + RLS.
- [ ] Table `push_deliveries` (event, user, token, status: queued/sent/failed, provider id, timestamps).
- [ ] Function `emit_event(type, booking_id, actor_id, payload)` that resolves recipients by role/assignment, removes the actor, and de-duplicates on `(user_id, event_key)`.
- [ ] Local smoke test: one booking status change writes one recipient row per expected role and no row for the actor.

**Step 2.2 — Move triggers to `emit_event`:**
- [ ] Port `notify_booking_status_change`, `notify_booking_created_admin`, `notify_assignment_change`, `notify_cleaner_change_request`, `notify_quote_change`, `notify_cash_handover_admin`, `notify_support_ticket_admin`, `notify_admins`.
- [ ] Technician coverage (closes B9): reschedule, job edit, reassign/remove, cancel.
- [ ] Manager coverage on progress steps; admin reduced to new bookings + exceptions (after Decision 1).
- [ ] Customer push rules stay as decided in §12 item 4 (no customer push on assignment by default).

**Step 2.3 — Dispatcher:**
- [ ] Edge Function `push-dispatch`: reads queued deliveries, sends Expo push, writes receipts.
- [ ] Cron: dispatch every minute; receipt check + dead-token pruning (mark token inactive on DeviceNotRegistered).
- [ ] Quiet-hours check inside dispatch by category (after Decision 2).
- [ ] Trigger calls `push-dispatch` via `pg_net` after `emit_event`; remove direct `pg_net` sends from old trigger functions.

**Step 2.4 — Checks:**
- [ ] `npx supabase db push --remote=qdnlclphbnsddnixqnkv --yes`; deploy `push-dispatch`.
- [ ] Local rolled-back smoke test for each event type; `npx tsc --noEmit` in `erp-app`.
- [ ] Device pass: technician gets reschedule/cancel push; admin gets new booking push; actor gets no push.
- [ ] Update this document and commit.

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
