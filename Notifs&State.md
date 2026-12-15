# Notifs & State — Realtime, Notifications, PWA and Role-Adaptive ERP Layout

**Scope:** `backend/` (Supabase), `erp-app/` (Gabfix Portal, the staff/"technician" app), `admin-web/` (operations console).
**Status:** Plan. Nothing in this document has been implemented.
**Authority:** `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md` — §15.2 (D26 live updates and push), §15.3 (D22 Admin Web), §15.8–§15.9 (role workspaces and home screens), §7 (role navigation), Workstream J (notifications). Where this plan differs from those, the difference is called out in **§12 Decisions needed** and nothing is silently overridden.
**Boundaries kept:** four independent apps, no shared package, Supabase client only in `erp-app/` and `admin-web/`, every table with RLS in the migration that creates it, additive migrations only, pushes sent only from server code.

> **Interpretation.** "The technician app" is `erp-app/`, which serves all six staff roles. "It" in "making it a PWA" is the admin dashboard (`admin-web/`). The ERP app stays native (Expo); it is not turned into a PWA.

---

## 1. Summary

1. **Notifications are fragile today because delivery is a database side effect, not a pipeline.** Pushes are sent by `queue_expo_push()` calling Expo through `pg_net` from inside triggers. There is no deduplication, no actor exclusion, no quiet-hours logic, no receipt handling, no dead-token cleanup, and no web-push path. The `notifications` table has no `data` column, so a row in the Alerts list cannot know where to navigate.
2. **The ERP app has two real notification defects** beyond the missing pipeline: the Alerts list is not live (no Realtime subscription on `notifications`) and tapping an alert only marks it read; and the push token is cached in a module variable that survives sign-out, so a second account on the same phone is never registered.
3. **Realtime is half-built.** The `supabase_realtime` publication already covers the operational tables (migration `20261125202000`). Admin Web listens with a 1.2 s debounce; ERP listens in one place (tab badges). Nothing drives Home, Jobs, Job detail, Schedule, Cash or the Alerts list live.
4. **Admin Web has no PWA assets and no push.** No manifest, no service worker, only one icon (`gabfix-logo.png`). The bell is derived from loaded rows and read-state lives in React state, so it resets on reload.
5. **The ERP shell is role-aware in tab visibility only.** `VISIBLE_FOR` gives `sales_operator` just Home and Profile, and there are no leads, proposals, follow-ups or commission tables in the migrations I read. Admin and manager share one "company" home layout.

The plan has seven phases (§10). Phases 1–2 fix correctness and can ship independently; Phases 3–5 are the visible features; Phase 6 depends on a sales schema that does not exist yet.

---

## 2. Audit — what is wrong or missing today

Evidence is from the uploaded repository. "Not found" means I searched the migrations/source and did not find it, not that it is proven absent from a deployed database.

### 2.1 Backend delivery

| # | Finding | Where | Consequence |
|---|---|---|---|
| B1 | `queue_expo_push()` posts to `exp.host` via `net.http_post` inside the trigger transaction; no receipt processing | `20261125204000_quote_expiry_and_push.sql` | Dead tokens are never pruned; failures are invisible; slow Expo calls sit on the write path |
| B2 | No event key / idempotency; each trigger inserts its own `notifications` row and push | all `*_push.sql`, `*_notify*.sql` | A retried or multi-table write can double-notify (D26 requires one per event per recipient) |
| B3 | No actor exclusion | same | The person who made the change is pushed about it (D26 forbids) |
| B4 | `notifications` has no `data` / deep-link / event key / category columns | `20261123120000_portal_core.sql` | Alerts list cannot navigate; push payload and in-app row can drift |
| B5 | `notify_admins()` pushes **every** admin on every booking status step | `20261212140000_admin_company_notifications.sql` | Contradicts D26: admin gets new bookings plus exceptions only; routine progress goes to the manager |
| B6 | None of the notification migrations I read target the **manager** role | grep of `*push*`/`*notif*` migrations | D26 says the manager gets every progress step, including technician accept/decline |
| B7 | `device_tokens` is Expo-only (`expo_push_token not null`, platform `ios`/`android`) | `portal_core.sql` | No place to store a Web Push subscription |
| B8 | Quiet-hours preferences exist (`notification_preferences`) but `queue_expo_push` does not read them | `phase2_core.sql` | Promotions/reminders cannot respect quiet hours; booking-event bypass cannot be expressed |
| B9 | Technician push exists for **assignment**; I found no push for reschedule, job edit, reassignment/removal or cancellation | `20261210170000_technician_assignment_push.sql` | D26 requires all of these for technicians. Verify against the live database before building |

### 2.2 ERP app (`erp-app/`)

| # | Finding | Where | Consequence |
|---|---|---|---|
| E1 | Alerts list loads once; `refetchOnWindowFocus` has no effect in React Native without a focus manager; no Realtime on `notifications` | `src/app/(app)/notifications.tsx` | A new alert does not appear until the screen is reopened |
| E2 | Tapping an alert only marks it read; it never navigates. Read alerts disappear (`.is('read_at', null)`), so there is no history | same | Technician cannot act on an alert or look back at one |
| E3 | `syncedToken` is a module-level cache; `signOut()` neither clears it nor removes the token server-side | `src/lib/push.ts`, `src/store/auth.tsx` | After account switch on one phone, `token === syncedToken` returns early: the new account is never registered, the old account keeps receiving pushes on that handset |
| E4 | Tap handler handles only `data.bookingId → /jobs/:id` | `push.ts` | Cash, inspection, laundry and support pushes open nothing useful |
| E5 | Foreground handler sets `shouldPlaySound: false` and relies on a chat chime; booking alerts in the foreground are silent banners | `push.ts` | Easy to miss a new assignment while the app is open |
| E6 | Tab badges use local "seen" markers plus 15 s/60 s polling; Home keeps its own `unread` count | `tab-badges.ts`, `home.tsx` | Three unread counts that can disagree |
| E7 | React Query cache is persisted under one key, not scoped to the user, and not cleared on sign-out | `query-persistence.ts` | A second account on the same device can briefly render the previous account's cached data. Conflicts with the §15.9 acceptance rule |
| E8 | `VISIBLE_FOR` gives `sales_operator` only Home and Profile; Home appears to run the technician job query for any non-admin/manager role | `(app)/_layout.tsx`, `home.tsx` | Sales and customer-relations get a mismatched home |
| E9 | Admin and manager share one `isCompany` home | `home.tsx` | Contradicts §15.9 (different decision queues) |

### 2.3 Admin Web (`admin-web/`)

| # | Finding | Consequence |
|---|---|---|
| A1 | Bell is derived by `buildDeskNotifications()` from loaded rows; read state is `useState` | No history, resets on reload, not driven by the `notifications` table, no push |
| A2 | `live.ts` does not subscribe to `notifications` | Bell cannot update from the durable record |
| A3 | No `manifest`, no service worker, no maskable/192/512 icons; `vite.config.ts` uses `base: './'` | Not installable; web push impossible |
| A4 | Admin Web is also used by manager and customer relations (D22), but the bell logic is admin-shaped | Notification scope must follow the role matrix |

### 2.4 Positive baseline (keep)

Realtime publication with `replica identity full` for 12 tables; ERP offline action queue and idempotent replay; Admin Web's debounced reload (D26 explicitly keeps this); `register_device_token` RPC with API fallback; Android `critical` channel and `POST_NOTIFICATIONS` permission already in `app.json`; chat on its own channel (D13 — do not merge it into the booking pipeline).

---

## 3. Target architecture

```
 state change (booking / assignment / quote / payment / cash / inspection / cost / ticket)
        │  AFTER trigger or RPC — passes actor
        ▼
 public.emit_event(event_key, type, actor, booking_id, payload)        ← one call site per logical event
        │  resolves recipients by role/assignment, drops the actor
        ▼
 public.notifications  (durable)  — unique (user_id, event_key)       ← dedupe lives here
        │  Realtime (postgres_changes, filter user_id=eq.<me>)          → open app updates instantly
        │  AFTER INSERT → database webhook (pg_net)
        ▼
 Edge Function  push-dispatch                                          ← the only sender
        │  quiet-hours / category rule, batches, per-device fan-out
        ├── Expo push service  (ERP phones)         → tickets stored
        └── Web Push (VAPID)   (Admin Web PWA)      → 404/410 prunes subscription
        ▼
 cron: receipts job (Expo) → mark delivered / delete DeviceNotRegistered tokens
```

Design rules:

- **The `notifications` row is the source of truth.** It is written first, in the same transaction as the state change; push is best effort and never blocks the write (Workstream J acceptance: "row is created even if push fails").
- **One event, one key.** `event_key` is deterministic, e.g. `booking:<id>:status:on_the_way:<updated_at epoch>` or `assignment:<assignment_id>:assigned:<n>`. `unique (user_id, event_key)` makes repeated triggers harmless.
- **Actor exclusion** happens in `emit_event` (the actor is never a recipient). Actor comes from `auth.uid()` mapped to `my_profile_id()`; RPCs invoked by Edge Functions must pass it explicitly.
- **Payload minimisation.** The push carries `type`, `bookingId`, `notificationId` and a short title/body. No phone numbers, no amounts beyond what the title needs, never technician phone in customer payloads.
- **Chat is untouched** (own channel and push rules).

---

## 4. Backend changes (new additive migrations)

Names are proposals; use the repo's `YYYYMMDDHHMMSS_` convention and keep `supabase db reset` clean.

### 4.1 `notifications` and event plumbing

```sql
-- 2026xxxx_notifications_pipeline.sql
alter table public.notifications
  add column if not exists data       jsonb       not null default '{}'::jsonb,
  add column if not exists category   text        not null default 'booking',   -- booking|cash|inspection|support|system|promo
  add column if not exists event_key  text,
  add column if not exists actor_id   uuid references public.profiles(id) on delete set null,
  add column if not exists push_state text        not null default 'pending';   -- pending|sent|skipped|failed

create unique index if not exists notifications_user_event_uidx
  on public.notifications (user_id, event_key) where event_key is not null;
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id, created_at desc) where read_at is null;
```

`data` always holds `{ "type": "...", "route": "/jobs/<id>", "bookingId": "...", "reference": "..." }`. The in-app list and the tap handler read the same field.

`emit_event(p_event_key text, p_type text, p_actor uuid, p_booking uuid, p_title_by_audience jsonb, p_payload jsonb)`:

1. Resolve recipients with a single set-returning helper `event_recipients(type, booking_id)` implementing the matrix in §5 (customer, assigned technicians, managers, admins, customer relations who own the booking).
2. Drop `p_actor`.
3. `insert ... on conflict (user_id, event_key) do nothing`.
4. Return count (used in tests).

Then **replace** the body of each existing trigger function (`notify_booking_status_change`, `notify_assignment_change`, quote, payment, handover, dispute, inspection, support) so they call `emit_event` instead of inserting/pushing themselves. Keep the existing customer wording (`20261213110000_booking_status_wording.sql`) — D20/Workstream J say wording stays fixed.

### 4.2 Devices

```sql
-- 2026xxxx_push_subscriptions.sql
create table public.web_push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.web_push_subscriptions enable row level security;
create policy "web push own" on public.web_push_subscriptions
  for all to authenticated
  using (user_id = public.my_profile_id()) with check (user_id = public.my_profile_id());

-- Expo side: keep device_tokens; add the columns the dispatcher needs.
alter table public.device_tokens
  add column if not exists last_error text,
  add column if not exists disabled_at timestamptz;

create table public.push_deliveries (       -- Expo tickets awaiting receipts
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id) on delete cascade,
  device_token_id uuid references public.device_tokens(id) on delete set null,
  ticket_id text, status text not null default 'sent', error text,
  created_at timestamptz not null default now()
);
alter table public.push_deliveries enable row level security;   -- no policies: service role only
```

Add RPCs `register_web_push(p_endpoint, p_p256dh, p_auth, p_user_agent)` and `unregister_web_push(p_endpoint)` (security definer, reassign an endpoint held by another profile — same pattern as `register_device_token`), plus `unregister_device_token(p_token)` for sign-out (fixes E3 server-side).

### 4.3 Realtime publication audit

Already published: `bookings, job_assignments, quotes, inspections, inspection_addenda, payments, cash_handovers, cash_disputes, job_costs, support_conversations, support_messages, notifications`. Admin Web also listens to `booking_items`, which is **not** in the migration list above — verify it is in the live publication before relying on it. Add (only if missing and needed): `booking_items`, `laundry_orders`, `laundry_order_events`, `laundry_machines` (name to verify), `technician_locations` (not for list refresh — see §6.5), and the new sales tables from §9.

A migration that adds a table to the publication must also set `replica identity full` (the existing migration's pattern) so filtered UPDATE/DELETE events carry old values.

### 4.4 Edge Function `push-dispatch`

- Trigger: Supabase Database Webhook on `notifications` INSERT → function (service role, shared-secret header).
- Steps: load notification + recipient preferences → decide send/skip (§5.3) → load `device_tokens` (not disabled) and `web_push_subscriptions` → batch Expo messages (≤100 per request) with `channelId`, `data`, `sound` → send Web Push with VAPID → write `push_deliveries`, set `notifications.push_state`.
- Web Push in Deno: `npm:web-push` is the usual choice; **run a spike in the Edge runtime first** (crypto and HTTP/2 behaviour) and fall back to a Deno-native Web Push library if it fails.
- Receipt job: `pg_cron` every 15 min (the repo already uses `pg_cron` in the quote-expiry migration) calls `push-receipts`: fetch receipts for tickets older than ~15 min, delete tokens that return `DeviceNotRegistered`, mark `failed` otherwise.
- Secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:`), `PUSH_WEBHOOK_SECRET`, optional `EXPO_ACCESS_TOKEN`. Set with `supabase secrets set`; never in `config.toml` or client bundles. The public key is shipped to Admin Web as `VITE_VAPID_PUBLIC_KEY`.

---

## 5. Event and recipient matrix

This implements D26 as written. Rows marked **Review** are the two owner-open questions and stay off until decided.

### 5.1 Matrix

| Event | Customer | Technician(s) on job | Manager | Admin | Customer relations | Sales op |
|---|---|---|---|---|---|---|
| Booking created (needs confirmation) | — | — | push | push (new booking) | push (needs confirmation) | — |
| Confirmed | push | — | push | — | — | — |
| Technician assigned | **Review** | push | push | — | — | — |
| Rescheduled / job edited | push | push | push | — | — | — |
| Reassigned / removed | — | push (removed tech) + push (new tech) | push | — | — | — |
| Accepted / declined by technician | — | — | push | decline → push | — | — |
| On the way / started / completed | push | — | push | — | — | — |
| Cancelled (customer or staff) | push | push | push | push | push (own bookings) | — |
| Cancellation requested / decided | — | — | push (request) | — | push (decision) | decision (own) |
| Quote sent / accepted / declined / expired | push | — | push | — | — | — |
| Payment received | push | — | row only | — | — | — |
| Payment failed | push | — | push | push | — | — |
| Cash handover recorded | — | — | push | — | — | — |
| Cash disputed | — | push (own) | push | push | — | — |
| Inspection required / scheduled / submitted | push (customer events only) | push (assigned) | push | — | — | — |
| Job cost entered / costs complete | — | — | **gated** (cost visibility open) | row only | — | — |
| New ticket / new chat | — | — | — | — | push | — |
| Commission ready for approval / payout | — | — | push (approval) | push (payout) | — | row only (own amount) |

"row only" = in-app `notifications` row, no push. "—" = no notification. The actor is always excluded.

### 5.2 Current behaviour vs. the matrix

B5 and B6 are direct conflicts: today admins get every progress step and managers get nothing. Moving to the matrix **removes** pushes admins currently receive. Flag this to the owner before shipping (§12, item 1).

### 5.3 Delivery rules in `push-dispatch`

| Category | Quiet hours |
|---|---|
| Booking events to customer and technician | Always deliver (D26) |
| Booking events to manager/admin/customer relations | **Open** — default to always deliver for operational events until the owner confirms |
| `promo`, reminders, plan offers | Respect `notification_preferences` quiet hours |
| `system` | Deliver |

Quiet hours are evaluated in `Africa/Kampala`. A skipped push still leaves the in-app row (`push_state = 'skipped'`).

### 5.4 Deep-link map (shared by ERP tap handler, Admin Web `notificationclick`, and the in-app list)

| `data.type` | ERP route | Admin Web route |
|---|---|---|
| `booking`, `assignment`, `quote` | `/jobs/:bookingId` (technician) · decision queue item (manager) | `#/bookings/:bookingId` |
| `cash`, `cash_dispute` | `/cash` | `#/cash` |
| `inspection` | `/inspections/:id` | `#/bookings/:bookingId` |
| `laundry` | `/laundry/:id` | — |
| `support`, `ticket` | support queue (customer relations) | `#/support` |
| `commission` | commission screen for the role | `#/costs` or payout page |
| fallback | `/notifications` | Overview |

Use the route names that exist in each app when implementing; the table is the contract, not a literal path list.

---

## 6. Realtime plan

### 6.1 Principles

- **One live provider per app**, mounted once after sign-in, owning every channel and unsubscribing on sign-out or user change. No screen opens its own channel except chat (existing).
- **RLS is the filter.** Realtime `postgres_changes` evaluates RLS per subscriber, so a role only receives rows it may read. Add explicit server-side filters on top where they cut traffic (e.g. `technician_id=eq.<me>`), but never treat a filter as security.
- **Realtime is a signal, the query is the truth.** Handlers invalidate React Query keys; they do not hand-patch cache from payloads (except the notifications list, §6.3).
- **Reconcile on resume.** On `AppState → active`, NetInfo reconnect and channel re-`SUBSCRIBED`, run one invalidation of the active role's keys. This repairs missed events and does not replay queued offline actions (that stays the sync manager's job).
- **Unique channel topics per mount** (the Admin Web comment in `live.ts` explains why).

### 6.2 ERP live provider

Create `src/lib/live/LiveProvider.tsx` (replaces the ad-hoc channel inside `tab-badges.ts`). It builds the channel list from the role and capabilities:

| Role | Tables (filter) | Invalidates |
|---|---|---|
| All | `notifications` (`user_id=eq.<profile.id>`) | `['notifications']`, bell count, toast |
| Technician | `job_assignments` (`technician_id=eq.<me>`), `bookings`, `inspections`, `cash_handovers`, `payments` | `jobs`, `job:<id>`, `schedule`, `home`, `cash`, `inspections` |
| Manager | `bookings`, `job_assignments`, `quotes`, `inspections`, `cash_handovers`, `cash_disputes`, `payments` | `decision-queue`, `dispatch`, `team-jobs`, `home` |
| Admin | `bookings` (INSERT/UPDATE of status only), `cash_handovers`, `cash_disputes`, `job_costs`, `payments`, staff/profile tables | `company-pulse`, `costs`, `cash-held`, `staff`, `home` |
| Customer relations | `support_conversations`, `support_messages`, `bookings` (own via RLS) | `support-queue`, `follow-ups`, `home` |
| Sales operator | new sales tables (own via RLS), `bookings` created by them | `leads`, `proposals`, `follow-ups`, `commission`, `home` |
| Laundry operator | `laundry_orders`, `laundry_order_events`, machines | `laundry`, `home` |

Implementation notes:

- Group tables into **one channel per role** with multiple `.on(...)` bindings, not one channel per table, to stay inside connection and channel limits.
- Debounce invalidation per key (300–500 ms) so a multi-table write causes one refetch.
- Status indicator: `connecting | live | offline` exposed through context; show a small dot in the header (reuse the Admin Web `LiveStatus` idea) and let the existing offline banner stay the loud signal.
- Keep the polling in `tab-badges.ts` only as a fallback when status is `offline`.
- Sign-out: remove all channels, `queryClient.clear()`, and delete the persisted cache key (fixes E7). Scope the persisted cache key by profile id as defence in depth.

### 6.3 Live notifications list (ERP and Admin Web)

- Subscribe to `INSERT` and `UPDATE` on `notifications` filtered to the user.
- On INSERT: prepend the row into the `['notifications', profileId]` cache, raise the unread count, show an in-app toast, play the alert sound (§7.4).
- On UPDATE (read on another device): update the cache row.
- Cap the list at 100 rows; load older on scroll.

### 6.4 Admin Web

Keep the D26 behaviour: existing subscription, 1.2 s debounce, page reload of the visible page, no row-level refresh. Add:

- `notifications` filtered to the signed-in user → feeds the bell directly (§8.5). This is separate from the debounced page reload and does not change D26.
- `booking_items` verified in the publication (§4.3).
- A resume handler (`visibilitychange`, `online`) that triggers one reload.

### 6.5 Things deliberately not on Realtime

- Technician GPS (`technician_locations`) stays on the D21 polling design; streaming rows would burn the connection budget.
- Customer app: unchanged contract — a payload-free change signal, then a Hono refetch. This plan does not add Supabase reads to the customer app.
- Chat: existing channel and push rules.

### 6.6 Limits and verification (D26 task 9)

Open technical check: confirm the project's Realtime concurrent-connection and channels-per-connection limits for the plan in use, and size for: all staff phones + Admin Web tabs + customers' signal channel. Record the numbers here once known. If `postgres_changes` fan-out becomes the bottleneck, the migration path is **Broadcast from the database** on private topics (`staff:<profile_id>`, `role:<role>`) with `realtime.messages` RLS — the same signals, lower per-subscriber RLS cost. Do not start there; it is a change in mechanism, not behaviour.

---

## 7. Fixing notifications in the ERP app

### 7.1 Token lifecycle (fixes E3)

```ts
// src/lib/push.ts — replace the module-level syncedToken with a per-user record
let registered: { userId: string; token: string } | null = null;

export async function syncPushToken(userId: string) {
  // ...permission + token as today...
  if (registered?.userId === userId && registered.token === token) return;
  const { error } = await supabase.rpc('register_device_token', { p_token: token, p_platform: Platform.OS });
  if (!error) registered = { userId, token };
}

export async function clearPushToken() {
  const t = registered?.token;
  registered = null;
  if (t) await supabase.rpc('unregister_device_token', { p_token: t }).catch(() => undefined);
}
```

`signOut()` calls `clearPushToken()` **before** `supabase.auth.signOut()` (the RPC needs the session), then `queryClient.clear()` and cache-key removal. The root layout effect passes `profile.id` and re-runs on user change.

### 7.2 Notification handling

- **Tap handler:** read `data.route` (§5.4), fall back to `bookingId`, fall back to `/notifications`. Mark the notification read when opened. Keep once-per-identifier protection.
- **Foreground:** show a banner, **and** play the in-app alert sound for booking categories (E5). Keep chat's existing chime rules.
- **Android:** keep the `critical` channel (ID stable — Workstream J rule 8). Add a second, lower-importance channel `updates` for non-urgent rows (promo, system, manager FYIs) so staff can mute noise without muting assignments. Do this before release; channel IDs cannot change afterwards.
- **Permission denied:** a banner on the Alerts screen explaining how to enable notifications in device settings, with an "Open settings" button (`Linking.openSettings()`). Re-check on foreground (already done for token sync).

### 7.3 Alerts screen redesign

- Segments **Unread / All**. Read items stay (greyed), archive after 30 days by query, not delete.
- Row: icon by `category`, title, one-line body, relative time, unread dot. Tap → navigate (§5.4) and mark read. Swipe or long-press → mark read/unread.
- "Mark all read" stays.
- Chat rows remain excluded from this list (they open from Chat) but **do** count toward the tab badge on Chat.
- Empty-state text by role (reuse existing copy, extend per role).
- Live via §6.3.

### 7.4 One unread count

Introduce `useUnreadCount()` backed by `select count(*) from notifications where user_id = me and read_at is null and category <> 'chat'`, updated by the live provider. Bell badge in the shared header, Home greeting and the Alerts subtitle read from it (fixes E6). Tab badges keep their meaning ("something changed in this tab since I last looked") but stop polling when the live status is `live`.

### 7.5 Acceptance (technician)

1. Admin assigns a job → technician's open app shows toast + bell +1 within ~2 s with no reload; closed app receives one push.
2. Tap the push (cold start, background, foreground) → job detail opens; the alert is marked read.
3. Sign out A, sign in B on the same phone → B receives pushes, A does not.
4. Deny permission → banner appears; grant in settings, return to app → token registers on foreground.
5. Reschedule, reassign-away and cancel each push the technician once and update Home/Jobs/Schedule live.

---

## 8. Admin dashboard: Web Push and PWA

### 8.1 Who gets it

Admin Web serves admin, manager and customer relations (D22). Web push uses the same matrix (§5): admin → new bookings + exceptions; manager → all progress; customer relations → new bookings needing confirmation, new chats/tickets and cancellation decisions. Subscriptions are per user and per browser.

### 8.2 PWA shell

Add, without changing the Vite/React foundation (D22):

- `public/manifest.webmanifest`: `name` "Gabfix Operations", `short_name` "Gabfix Ops", `start_url: "./"`, `scope: "./"`, `display: "standalone"`, `theme_color: "#1C411E"` (matches the existing `<meta name="theme-color">`), `background_color`, icons 192, 512 and a **maskable** 512. Only `gabfix-logo.png` exists today, so icons must be produced from it.
- `index.html`: `<link rel="manifest">`, `apple-touch-icon`, iOS meta tags (`apple-mobile-web-app-capable`, status-bar style).
- Because `vite.config.ts` uses `base: './'`, confirm the service worker scope and `start_url` behave on the real host (`vercel.json` / `.htaccess` both exist). If the app is served from a sub-path, the worker must live at that path's root. Serve `sw.js` with `Cache-Control: no-cache` and without SPA-rewrite to `index.html`.
- **Service worker** (`public/sw.js`, hand-written — Workbox is unnecessary for the scope below):
  - Precache the built shell only.
  - **Never cache** Supabase REST/Auth/Realtime/Edge Function requests or any `/rest/v1`, `/auth/v1`, `/functions/v1` URL. Operational data must not be served stale.
  - Navigation fallback to the cached shell when offline, plus a plain "You're offline" notice in the app (read-only is not offered; this is an operations console).
  - `push` handler → `showNotification(title, { body, tag: notificationId, data: { route }, badge, icon })`. Use `tag` so a repeat does not stack.
  - `notificationclick` → focus an existing tab and post a message to navigate, else `clients.openWindow(route)`.
  - `pushsubscriptionchange` → re-subscribe and call `register_web_push`.
  - Update flow: `skipWaiting` only after the user accepts a "New version available" toast, to avoid reloading mid-task.
- Build: the build script is `tsc -b && vite build && node scripts/prerender.mjs`. Verify `prerender.mjs` and the SW coexist (hashed asset names must be injected into the precache list; use `vite-plugin-pwa` in `injectManifest` mode if hand-maintaining the list proves error-prone).

### 8.3 Subscribing

- **Never prompt on load.** Add an "Enable desktop & phone alerts" control (Topbar bell popover footer and Settings → Notifications). Permission must be requested from a user gesture.
- Flow: register SW → `Notification.requestPermission()` → `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` → `register_web_push` RPC → show status "On for this browser".
- States to render: unsupported, denied (explain how to re-enable), default, subscribed, subscription expired.
- Per-device toggle and a "Send test notification" button (calls a small admin-only Edge Function route).
- Sign-out: `unregister_web_push` and `subscription.unsubscribe()`.

### 8.4 Platform caveats (state them in the UI)

- **iOS/iPadOS:** Web Push works only for a PWA **added to the Home Screen** (iOS/iPadOS 16.4+). In Safari tabs the control must explain "Add to Home Screen first".
- **Android/desktop Chrome, Edge, Firefox:** works in the browser; installing improves reliability.
- App badge: use the Badging API (`navigator.setAppBadge(unread)`) where supported; treat as progressive enhancement.
- Corporate/OS "Do not disturb" and browser background limits are outside our control; the in-app row is always the fallback.

### 8.5 Bell rebuild

Two separate things get merged under the bell today; split them:

1. **Notifications** — from the `notifications` table, live (§6.3), persisted read state, history, deep links. This replaces `readNotifications` React state.
2. **Needs attention** — the existing `buildDeskNotifications()` output (unassigned jobs, overdue cash, failed payments). Keep it as a computed panel ("Needs attention"), not as notifications. It reflects current state and should not be marked "read".

Bell badge = unread notifications + (optionally) a dot if Needs attention is non-empty. Respect the existing owner settings `notifyUnassigned` / `notifyFailedPayment`.

### 8.6 Acceptance

- Lighthouse PWA/installability checks pass on the production host; app installs on Android Chrome, desktop Chrome/Edge and iOS Home Screen.
- With the dashboard closed, a new booking produces exactly one push to each admin subscription; clicking it opens the booking.
- Manager receives each progress step; admin does not (except new bookings and exceptions); customer relations only its events.
- Revoked/expired subscriptions (HTTP 404/410) are deleted by the dispatcher.
- No Supabase API response is ever served from the service-worker cache.

---

## 9. Role-adaptive ERP layout

### 9.1 Design rules (apply to every role)

1. **Role first.** The first screen after sign-in answers "what do I need to do next?" for that role only. Nothing from another role appears on Home, in the tab bar, in search, or through a changed route.
2. **At most five tabs**; everything else is one tap from Home or a card, never a sixth tab. (The existing `BrandTabBar` and the 65 px bar stay.)
3. **Counts and queues over lists** on Home; lists live one tap away.
4. **One primary action per screen** (technician: the next stage button; manager: confirm/decline; sales: New proposal; laundry: New order).
5. **Rights follow capabilities, not role names** (§7 of the architecture plan). Navigation is built from a table, not `if (role === …)` scattered through screens.
6. **Server enforces; UI hides.** Every new screen is backed by RLS/RPC checks; hiding a tab is not security.
7. **Same shell for all roles**: header with title, live dot, bell (unread count), profile avatar; offline banner; Gabfix client-app theme tokens already in `src/theme`.

### 9.2 Navigation as data

```ts
// src/lib/nav.ts
export type NavItem = { name: string; title: string; icon: IconName; requires?: Capability; badge?: BadgeKey };
export const ROLE_NAV: Record<Role, NavItem[]> = { /* tables below */ };
export const HOME_SECTIONS: Record<Role, HomeSection[]> = { /* §9.3 */ };
```

`(app)/_layout.tsx` renders `Tabs.Screen` entries from `ROLE_NAV[role]` filtered by capability; `home.tsx` becomes a thin host that renders `HOME_SECTIONS[role]`. Each role's home sections live in `src/features/<role>/home/*` so removing or changing one role never touches another. Split the current 671-line `home.tsx` accordingly.

### 9.3 Per-role layouts

Each block lists the tab bar, Home content, what is deliberately absent, and what is live. Existing routes are reused where they exist; new ones are marked ★.

#### Technician — "my work, today"

**Tabs (5):** Home · Jobs · Schedule · Cash · Profile. A Chat entry appears (as a header icon or Home row, not a permanent tab) only while a lead chat is open (architecture §7).

**Home (top to bottom):**
1. Greeting + today's date + live dot.
2. **Next job** hero card: time, service, area, crew role (lead/helper), distance/ETA if available, and the single valid stage button (**On the way → Start job → Complete job**).
3. **Today** strip: N jobs, N done; tap → Jobs (Today).
4. **Assigned inspection** (only if one exists).
5. **Cash owed** and **Tips** as two compact tiles; Cash owed → handover.
6. Offline/sync note only when the queue is non-empty.

**Jobs:** Today / Upcoming segments; job detail with checklist, photos, timer, dynamic form answers, permitted contact fields.
**Absent:** any company totals, other technicians' jobs, pricing beyond what the job shows, customer search.
**Live:** my assignments, my jobs' bookings, my inspections, my handovers, notifications, chat.
**Push focus:** assigned, reassigned/removed, rescheduled, cancelled, cash disputed (always delivered).

#### Admin — "company at a glance, plus money and people"

Reconciles the request ("overview of all company status, notifications of new bookings, a handful of activities shared with the dashboard") with §15.9 ("costs, commission to pay, cash held, staff invites; no job list").

**Tabs (5):** Home · Money · Staff · Activity · Profile.

**Home:**
1. **Company pulse** (counts only): bookings today, awaiting confirmation, in progress, completed today, revenue today if permitted.
2. **Needs you** queue: costs awaiting entry/completion, commission ready to pay, cash held by technicians (total and oldest), open cash disputes, failed payments.
3. **New bookings** feed: last few new-booking notifications with one-tap open (a read-only booking summary, not a dispatch list).
4. **Staff**: pending invites, deactivation requests.

**Money tab:** Costs (enter / mark complete), Commission payout (adjust list, pay), Cash (held per technician, confirm handover, resolve dispute). These are the "shared with dashboard" operational actions.
**Staff tab:** invites, device reset, deactivate/reactivate.
**Activity tab:** chronological notification feed filtered to admin-relevant events (new bookings and exceptions).
**Absent on mobile:** service/catalogue builder, pricing, settings, reports and invoices — web only, with an "Open in dashboard" link. No job list on Home (per §15.9).
**Live:** `bookings` (new + status), `cash_*`, `job_costs`, `payments`, staff tables, notifications.
**Push focus:** new booking, cancellation, technician decline, cash dispute, payment failure, commission ready.

> Tension to confirm (§12, item 3): "overview of all company status" is delivered here as counts and queues. If the owner wants an actual job list on admin mobile, it should be a drill-in from a count, not the Home screen.

#### Manager — "decide and dispatch"

**Tabs (5):** Home · Dispatch · Approvals · Team · Profile. Reports and Cash open from Home cards.

**Home:**
1. **Decision queue** (ordered by age): bookings awaiting confirmation call, cancellation requests, quotes awaiting decision, inspection reports to review, staff notes, monthly commission list when ready.
2. **Today's team jobs** summarised by stage (assigned / on the way / in progress / done) with unassigned jobs highlighted.
3. **Exceptions**: technician declined, cash handover awaiting approval, overdue handovers.

**Dispatch:** bookings list with ranked eligible technicians (existing `eligible_technicians` RPC), crew with exactly one lead, reschedule.
**Approvals:** confirm/decline bookings (after phone check), quotes and inspections, commission approval, cancellation decisions (only the manager cancels).
**Team:** technician status for the day (available, on job, location per D21/D23), schedule, notes.
**Absent:** job cost detail (admin-only until the capability decision, §12), payout, services/pricing, settings.
**Live:** all booking-workflow tables within RLS; this is the role that receives every progress push.

#### Laundry operator — "the shop"

The data model today is a single shop (no shop table found in `20261130100000_laundry_workspace.sql`); D18 makes laundry walk-in only.

**Tabs (5):** Home · Orders · Machines · Cash · Profile. ("Price list" stays under Orders → menu, as `laundry/prices` today.)

**Home:** orders **by stage** (counts as tappable chips), **pickups/deliveries due today**, **shop cash** (today), **machines in use**; one primary action **New order**.
**Orders:** list by stage, order detail with stage action, receipt.
**Machines:** status board; start/finish a cycle.
**Cash:** shop cash for the day and handover.
**Absent:** bookings, technicians, commission or job-cost data (laundry earns no commission and has no cost coupling).
**Live:** laundry orders/events/machines, notifications (ready-for-collection, overdue pickup — only if those events are added; none are in D26).
**If more than one shop is intended:** that needs a `shop_id` on orders, machines, price list and cash plus an operator-to-shop assignment and a shop switcher in the header. This is a schema decision, not a UI one (§12, item 6).

#### Sales operator — "my pipeline, my customers, my follow-ups"

Eight screens in the architecture; five tabs on mobile, the rest reachable from Home.

**Tabs (5):** Home · Leads · Follow-ups · Customers · Commission. **New proposal** is a floating primary action on Home and Leads (not a tab); Proposals live under Leads (a lead's proposals) with a "My proposals" filter.

**Home:** today's follow-ups (due/overdue), **lead pipeline by stage** (counts per stage), **New proposal** shortcut, **commission this month (amount only)**.
**Leads:** pipeline view by stage (stage chips + list); lead detail with notes, linked customer, next follow-up, convert to proposal.
**Follow-ups:** personal schedule — today / upcoming / overdue; quick reschedule and complete; this is the sales operator's private calendar (not the Customer Relations queue).
**Customers ("customer processing"):** my customers with their stage, linked proposals and bookings, status of each booking (read-only).
**Commission:** own amount and job status only — **no job costs, no net income, no leaderboard**.
**Proposals flow:** salesperson proposes → manager phone-checks and confirms → only manager cancels.
**Live:** own leads/proposals/follow-ups/commission, bookings they created, notifications.
**Push focus:** proposal confirmed/declined by manager, follow-up due (a scheduled local/remote reminder, quiet-hours aware), commission approved/paid.
**Prerequisite:** the sales schema (§10 Phase 6). Until it exists these screens cannot be built against real data.

#### Customer relations — "queue and customers" (included because it shares the app)

**Tabs (5):** Home · Support · Customers · Bookings · Profile.
**Home:** tickets/chats awaiting reply, follow-ups due today, **customer search at the top**.
**Bookings:** read context for bookings they created or may request cancellation on; **cannot** confirm, assign or edit costs.
**Live:** `support_conversations`, `support_messages`, own bookings.
**Push focus:** new bookings needing confirmation, new chats, new tickets, cancellation decisions.

### 9.4 Cross-role guards

- Route guard component `RequireRole`/`RequireCapability` on every screen group; unknown route for a role → redirect to that role's Home.
- Query keys always include `profile.id` and `role` (the existing badge queries already do this; make it a rule).
- On role change or user change: clear React Query + persisted cache + live channels.
- Test matrix: for every role, deep-link into every other role's routes and assert redirect and empty data.

---

## 10. Delivery plan

Sizes: **S** ≈ 1–2 days, **M** ≈ 3–5 days, **L** ≈ 1–2 weeks, for one engineer. They are planning estimates, not commitments.

### Phase 0 — Decisions and prerequisites (S)
- Resolve §12 items 1, 2, 3 and 4 (they change what Phase 2 builds).
- Verify live-database state: publication contents (`booking_items` especially), existing technician push coverage (B9), `pg_net`/`pg_cron` enabled.
- Spike: Web Push from a Supabase Edge Function (library choice).
- Record Realtime connection/channel limits (§6.6).

### Phase 1 — ERP notification correctness (M) — ships independently
- Token lifecycle: `unregister_device_token` RPC, `clearPushToken`, per-user cache (E3).
- Sign-out hygiene: clear query cache + persisted key (E7).
- Alerts screen: live subscription, Unread/All, tap-to-navigate, one unread count (E1, E2, E6).
- Tap handler routes by `data.route` (E4); foreground sound (E5); permission-denied banner; extra Android channel.
- Migration: `notifications.data`/`category`/`event_key`, and existing triggers start filling `data.route` (B4) — minimal edit, before the full pipeline.

### Phase 2 — Event pipeline and push dispatch (L)
- `emit_event`, `event_recipients`, unique `(user_id, event_key)`, actor exclusion (B2, B3).
- Port every trigger to `emit_event` (booking, assignment, quote, payment, handover, dispute, inspection, support, cost).
- Technician coverage: reschedule, edit, reassign/remove, cancel (B9).
- Manager coverage; admin reduced to new bookings + exceptions (B5, B6) — after owner sign-off.
- `push-dispatch` Edge Function, `push_deliveries`, receipts cron, dead-token pruning (B1).
- Quiet-hours rules by category (B8).
- Remove direct `pg_net` sends from triggers once the dispatcher is proven; keep `queue_expo_push` only if still used by chat (chat is out of scope and untouched).

### Phase 3 — ERP realtime (M)
- `LiveProvider` with role-grouped channels, debounced invalidation, status dot, resume reconciliation (§6.2).
- Wire Home/Jobs/Job detail/Schedule/Cash/Inspections to keys; retire the polling when live.
- Connection-limit load check.

### Phase 4 — Admin Web PWA and Web Push (L)
- Manifest, icons, SW, install UX, update toast (§8.2).
- `web_push_subscriptions`, RPCs, subscribe UI, platform messaging (§8.3–8.4).
- `push-dispatch` Web Push branch; test endpoint.
- Bell rebuild: notifications vs needs-attention (§8.5); `notifications` live subscription (§6.4).
- Production-host checks (SW scope, headers, rewrite rules).

### Phase 5 — Role layouts for roles with existing data (L)
- `nav.ts`, `ROLE_NAV`, `HOME_SECTIONS`; split `home.tsx` into per-role features (E8, E9).
- Technician home refinement; manager decision queue/dispatch/approvals/team; admin pulse/money/staff/activity; customer relations; laundry home.
- Route guards and the cross-role test matrix (§9.4).

### Phase 6 — Sales workspace (L, blocked on schema)
- Migration: sales schema (below) with RLS in the same migration; capability `manage_leads` already exists.
- Eight screens per §9.3; commission via server-side RPC only (never client-supplied values); manager approval list; admin payout.
- Follow-up reminders (scheduled server-side, quiet-hours aware).

**Proposed sales tables — labelled proposal, not decided:**

| Table | Key columns | RLS |
|---|---|---|
| `sales_leads` | `owner_id`, `customer_id?`, `name`, `phone`, `stage`, `source`, `notes`, timestamps | owner reads/writes own; manager reads all |
| `sales_proposals` | `lead_id`, `owner_id`, `booking_id?`, `status` (proposed/confirmed/declined/cancelled), `confirmed_by`, `confirmed_at` | owner reads own; manager decides |
| `sales_follow_ups` | `lead_id`, `owner_id`, `due_at`, `done_at`, `note` | owner only |
| `commission_entries` | `booking_id`, `owner_id`, `amount`, `status` (pending/approved/paid), `computed_at` | owner reads amount/status only; amount computed server-side per the confirmed 3 % rule |

Stage names for the pipeline, and whether Customer Relations' merged follow-ups share a table with `sales_follow_ups`, are open (the architecture keeps the two queues separate).

### Phase 7 — Hardening and release (M)
- Multi-account, multi-role end-to-end test (§11).
- Real-device pass: Android + iOS push (foreground, background, terminated), deep links, quiet hours.
- Docs: update the D26 event matrix, `Technician_App_Setup_Checklist.md`, `ERP_Release_Readiness_Checklist.md`, and ecosystem progress.

---

## 11. Test and acceptance matrix

| Area | Test | Pass condition |
|---|---|---|
| Event dedupe | Fire the same booking status update twice, and update two tables in one transaction | One `notifications` row and one push per recipient |
| Actor exclusion | Manager confirms a booking | Manager gets no push for their own action |
| Recipients | Run every row of §5.1 with seeded users for all roles | Only the marked roles receive; no extras |
| Quiet hours | Set quiet hours around "now"; fire booking vs promo | Booking delivered to customer/technician; promo skipped; row exists for both |
| Token lifecycle | A → sign out → B on one phone | B registered, A removed |
| Dead tokens | Send to a revoked token | Receipt marks it; token deleted |
| ERP live | Two devices, two roles | Changes appear without reload on Home/Jobs/Detail/Schedule/Cash within seconds |
| RLS on Realtime | Technician A subscribed; change Technician B's job | A receives nothing |
| Reconnect | Airplane mode, change data elsewhere, reconnect | One reconciliation; no duplicate queued-action replay |
| Web push | Closed browser/installed PWA | One push per admin subscription; click deep-links; 410 prunes |
| Service worker | Inspect cache storage | No Supabase API responses cached |
| PWA | Lighthouse + manual install | Installable; manifest/icons valid |
| Role isolation | Deep-link across roles; sign in as each role | Redirect to own Home; no cached data from previous account |
| Sales isolation | Operator A reads operator B's leads/commission | Denied by RLS; no cost/net-income fields exposed |
| Chat | Send/receive messages | Unchanged live behaviour and pushes |

Automated where possible: SQL tests for `emit_event`/recipients (pgTAP or the existing `backend/tests` harness), Playwright for Admin Web (already configured) including a mocked `Notification`/`PushManager`, Jest for ERP hooks. Device acceptance is manual and must be recorded — "implemented", "browser-verified", "local-Supabase-verified" and "device-verified" stay separate states, as the project already requires.

---

## 12. Decisions needed from the owner

1. **Admin push volume.** Current behaviour pushes every admin on every booking progress step (B5). D26 says admin gets new bookings plus four exceptions only, and managers get every step. Confirm D26 should override the current behaviour.
2. **Quiet hours for staff other than technician.** D26 specifies customer and technician only. Confirm whether manager, admin and customer relations also receive booking events during quiet hours.
3. **Admin mobile "overview".** Counts and queues on Home (this plan) versus an actual job list, which §15.9 says Admin Home must not have.
4. **D26 open items:** customer push on technician assignment; extra staff pushes caused by customer actions. Kept off until decided.
5. **Manager visibility of job costs and commission amounts.** Plan assumes admin-only until decided.
6. **Laundry "shops".** One shop (current schema) or several (needs `shop_id` and a switcher).
7. **Sales pipeline stages and the sales schema** in Phase 6, including whether commission entries are created at completion or computed at month end.
8. **Web Push on iOS.** Accept that iOS needs Home Screen installation, or restrict dashboard alerts to Android/desktop for managers and admins who use iPhones.
9. **Support-ticket pushes to customer relations** when no one is on shift: out of scope here (no on-call rule exists in the plan).

---

## 13. Risks

| Risk | Mitigation |
|---|---|
| Porting all triggers to `emit_event` changes live behaviour for every app | Port per event family behind a feature flag column or by migration order; replay with a seeded script; keep customer wording byte-identical |
| Realtime connection limits | Measure in Phase 0; one channel per app; Broadcast-from-database as the documented escape hatch |
| Web Push library incompatibility in Edge runtime | Phase 0 spike; fallback library; last resort a tiny Node worker (adds infrastructure — avoid unless needed) |
| Service-worker staleness or a broken update locking users out | No-cache on `sw.js`; user-accepted `skipWaiting`; kill-switch version check |
| Double notifications during migration (old triggers + new pipeline) | Cut over one event family at a time and drop the old trigger in the same migration |
| Role layout rewrite regresses the working technician flow | Technician Home changes last in Phase 5; keep the stage-action component unchanged; snapshot tests of the technician flow before refactor |
| Cached cross-account data | Clear caches on sign-out and user change; scope persisted key; test E7 explicitly |
| `postgres_changes` filtered UPDATE needs `replica identity full` | Include in every publication migration (pattern already exists) |

---

## 14. File-level change list

**backend/supabase/**
- `migrations/…_notifications_pipeline.sql`, `…_push_subscriptions.sql`, `…_unregister_device_token.sql`, `…_event_recipients_and_triggers.sql`, `…_realtime_publication_audit.sql`, `…_sales_workspace.sql` (Phase 6)
- `functions/push-dispatch/`, `functions/push-receipts/` (new), shared Expo/Web Push helpers

**erp-app/**
- `src/lib/push.ts` (token lifecycle, tap routing), `src/store/auth.tsx` (sign-out hygiene), `src/lib/query-persistence.ts` (scoped key, clear)
- `src/lib/live/LiveProvider.tsx` (new), `src/lib/tab-badges.ts` (use provider, drop polling when live)
- `src/app/(app)/notifications.tsx` (rewrite), `src/app/(app)/_layout.tsx` (nav from `ROLE_NAV`), `src/app/(app)/home.tsx` (host only)
- `src/lib/nav.ts`, `src/features/{technician,admin,manager,laundry,sales,customer-relations}/…` (new)
- `app.json` (second Android channel is runtime; no change unless icon/colour for notifications is added)

**admin-web/**
- `public/manifest.webmanifest`, `public/sw.js`, icon set, `index.html`
- `src/lib/push.ts` (subscribe/unsubscribe), `src/lib/live.ts` (notifications subscription, resume), `src/lib/notifications.ts` (split notifications vs needs-attention), `src/components/Topbar.tsx` (bell), `src/pages/Settings.tsx` (alerts control)
- `vite.config.ts` / `scripts/prerender.mjs` (SW precache), `vercel.json` / `.htaccess` (headers, no SPA rewrite for `sw.js`)

---

## 15. Document maintenance

- When an owner decision in §12 is made, update §5.1 and the D26 matrix in `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md` in the same change.
- Record each phase's verification state separately (implemented / browser / local Supabase / device) in `gabfix-eco-progress.md`.
- This document supersedes nothing; it extends Workstreams F and J and §15.2, §15.3, §15.8, §15.9.
