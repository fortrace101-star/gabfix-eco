# Push Notifications — Implementation Plan

> Extracted from **Workstream J — Notifications and communication preferences** in
> `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md` (line 808).
> This document covers push delivery only. In-app notification rows, the bell, and
> unread counts are already shipped and are out of scope except where they gate push.

**Goal:** a customer or cleaner changes something (quote, booking step, chat) and the
other party's phone buzzes within seconds — reliably, without duplicates, respecting
preferences and quiet hours, and pruning devices that no longer exist.

**Target end state for this plan:** everything below is coded, migrated and tested;
the only remaining action is dropping in Firebase credentials. See
[§4 Awaiting FCM](#4-awaiting-fcm--the-only-external-dependency).

---

## 1. What already works

| Layer | Location | Status |
|---|---|---|
| Device registry table | `public.device_tokens` — `backend/supabase/migrations/20261123120000_portal_core.sql:308` | shipped (`user_id`, `expo_push_token` unique, `platform`, `last_seen_at`) |
| RLS | same-owner policy — `20261123120200_portal_rls.sql:188` | shipped |
| Registration endpoint | `POST /device-tokens` — `backend/supabase/functions/api/index.ts:4535` | shipped (reassigns a token that switches accounts) |
| Send helper | `public.queue_expo_push(user, title, body, data)` — `20261125204000_quote_expiry_and_push.sql:26` | shipped (pg_net → `exp.host/--/api/v2/push/send`, `channelId: 'critical'`) |
| Quote events | `notify_quote_change()` trigger on `quotes` | shipped (quoted, re-quoted, expired) |
| Booking status events | `notify_booking_status_change()` trigger on `bookings` | shipped (confirmed, scheduled, on_the_way, in_progress, completed, cancelled) |
| Chat events | `notify_booking_message()` + media — `20261127150000`, `20261127160000` | shipped (other party in the thread, staff included) |
| Client registration | `client-app/src/lib/push.ts` → `syncPushToken()` called from `app/_layout.tsx:127` | shipped |
| ERP registration | `erp-app/src/lib/push.ts` → `syncPushToken(userId)` from `app/_layout.tsx:43` | shipped |
| Android channels | `critical` / `routine` / `promotions` — `client-app/src/lib/push.ts` | shipped |
| Preferences table | `public.notification_preferences` — `20261124120000_phase2_core.sql:175` | **table only — nothing reads it** |

So the pipeline exists end-to-end in code. It has never delivered a push on Android,
because no Firebase project credentials have ever been attached to either app. **Update 2026-12-19 (conflict C-6):** both apps now declare `android.googleServicesFile` and have `google-services.json` on disk; the shared pipeline (`push-dispatch` + `push-receipts`) is active on the hosted project. Whether the FCM V1 service-account key is in EAS is still unconfirmed.

---

## 2. Confirmed gaps

Ordered by whether they block a real notification from arriving.

**Blocks delivery**

- **G1 — FCM V1 key in EAS unconfirmed (updated 2026-12-19).** Both apps now have
  `google-services.json` and declare `android.googleServicesFile`. Without an FCM V1
  service-account key in EAS, `getExpoPushTokenAsync()` returns a token, Expo accepts
  the send, and Expo's own delivery silently fails. Confirm the key in EAS (Wave 1).
- **G2 — No dead-token pruning.** Nothing reads Expo push *receipts*, so
  `DeviceNotRegistered` is never seen and revoked/uninstalled tokens stay in
  `device_tokens` forever, inflating every send payload.

**Delivers, but wrongly**

- **G3 — Preferences ignored.** `queue_expo_push()` never consults
  `notification_preferences`: `push_enabled`, `booking_updates`, `payment_updates`,
  `promotions` and the quiet-hours window all have zero effect.
- **G4 — Quiet hours not applied.** Defaults are 21:00–07:00 Africa/Kampala; nothing
  enforces them, so a 23:40 "quote ready" push wakes the customer.
- **G5 — Critical vs routine is not distinguished.** Every push is forced onto
  `channelId: 'critical'` and plays a sound, including promotions-grade events. Workstream
  J requires criticality to be decided only after the rule is confirmed.
- **G6 — No deduplication.** A retried transaction, or a trigger firing twice, sends twice.

**Coverage**

- **G7 — No payment events.** `payment_updates` exists as a preference but no trigger
  produces a payment push (Pesapal settlement / collection recorded).
- **G8 — Assignment push (updated 2026-12-19).** The pipeline now has assignment push
  migrations (`20261210150000_assignment_push.sql`, `20261210170000_technician_assignment_push.sql`)
  for the customer and the technician. Device delivery on a phone is still unverified.
- **G9 — Desk/technician job assignment is not pushed.** Booking status pushes reach the
  customer only; unassigned work reaching a manager is in-app only.

**Hygiene**

- **G10 — No sign-out deregistration.** Only `POST /device-tokens` exists; no `DELETE`.
  A shared handset keeps receiving the previous account's pushes after sign-out.
- **G11 — Send failures are invisible.** `net.http_post` responses land in `net._http_response`
  and nothing records or alerts on them; the helper intentionally swallows failures.

---

## 3. Plan

Each phase is independently shippable and leaves the pipeline working. Phases 1–5 need
no credentials; only Phase 0 does.

### Phase 0 — Firebase wiring (code + config only, no secrets committed)

1. Add to `client-app/app.json` under `expo.android`:
   `"googleServicesFile": "./google-services.json"`; same for `erp-app/app.json`.
2. Add both files to `.gitignore` (the Firebase client config is not a server secret, but
   it is per-project and must come from env in CI).
3. Create `client-app/scripts/write-google-services.mjs` (and the ERP twin) that decodes
   `GOOGLE_SERVICES_JSON_B64` into the app folder, and wire it as an npm `prebuild`/
   `eas-build-pre-install` hook. With the variable absent the script no-ops, so builds
   keep working exactly as they do today.
4. Run `npx expo prebuild -p android` **without `--clean`** after the file exists, so the
   existing `client-app/android/` keystore and gradle tweaks survive. (Manual alternative:
   drop the JSON at `android/app/google-services.json` and add the
   `com.google.gms.google-services` gradle plugin by hand — not preferred.)
5. Document the EAS upload path for cloud builds: `eas credentials -p android` →
   *Push Notifications (FCM V1)* → upload the service-account JSON. Cloud builds then get
   `google-services.json` generated automatically and step 1–4 is unnecessary for them.

> **Key architectural note:** the backend never talks to FCM. `queue_expo_push()` posts to
> Expo's push API and *Expo* holds the FCM credentials. So there is no Supabase secret to
> add, and no Firebase SDK anywhere in `backend/`. One credential set per app in EAS.

### Phase 1 — Preference and quiet-hours gating (fixes G3, G4, G5)

Rewrite `queue_expo_push()` to take a notification `type` and resolve delivery per user:

```sql
-- signature change (keeps existing callers compiling via a defaulted arg)
public.queue_expo_push(
  p_user uuid, p_title text, p_body text,
  p_data jsonb default '{}'::jsonb,
  p_type text default 'system'      -- 'booking' | 'payment' | 'quote' | 'chat' | 'promo' | 'security'
)
```

Resolution order:

1. No `notification_preferences` row → treat as defaults (`push_enabled = true`,
   quiet hours on). Use `coalesce` against a `values` CTE, never a `left join` that can
   return null booleans.
2. `push_enabled = false` → return without sending (the in-app row is already inserted
   by the caller, so nothing is lost).
3. Map `p_type` → preference column: `booking`/`quote`/`chat` → `booking_updates`,
   `payment` → `payment_updates`, `promo` → `promotions`, `security` → always allowed.
   Column false → return.
4. Quiet hours: if `quiet_hours_enabled` and `now() at time zone 'Africa/Kampala'`
   falls in `[quiet_start, quiet_end)` — handling the wrap-past-midnight case — then
   **drop** rather than queue. Note the trade-off in a comment: a delayed queue is the
   more correct behaviour but needs a dispatch table (Phase 4), so this plan drops and
   relies on the in-app row.
5. Channel: `security` and `booking` (`on_the_way`) → `critical` + `sound: 'default'`;
   everything else → `routine`, no sound.

Pure-SQL quiet-hour check, no external dependency:

```sql
v_local := (now() at time zone 'Africa/Kampala')::time;
v_quiet := case when p.quiet_start <= p.quiet_end
                then v_local >= p.quiet_start and v_local < p.quiet_end
                else v_local >= p.quiet_start or  v_local < p.quiet_end end;
```

### Phase 2 — Receipts and dead-token pruning (fixes G2, G11)

1. New migration `..._push_receipts.sql`: add `public.push_tickets(id, user_id, token,
   expo_ticket_id, status, error_code, checked_at, created_at)`.
2. `queue_expo_push()` must record the `net.http_post` request id
   (`net.http_post(...)` returns bigint) alongside the tickets it produced, so a follow-up
   job can join `net._http_response`.
3. `pg_cron` job every 15 minutes: read pending `push_tickets`, `POST
   https://exp.host/--/api/v2/push/getReceipts` with the ticket ids, then:
   - `DeviceNotRegistered` → `delete from public.device_tokens where expo_push_token = ...`
   - `MessageTooBig` / `MismatchSenderId` → mark ticket `failed`, log once, do not delete.
4. Success path sets `status = 'ok'` and clears the row after 7 days.

### Phase 3 — Event coverage (fixes G7, G8, G9)

1. **Payment push** — trigger on `payments` insert/status change → `payment_updates`,
   body includes amount, reference, and method; deep link `data.href = '/booking/{id}'`.
2. **Assignment push** — trigger on `bookings.technician_id`/assignment table change →
   customer gets "Your cleaner is assigned", and the technician gets a
   `data.type = 'job_assigned'` push. Retire the local-only mock notification in
   `local-notifications.ts` once this ships (keep it behind its flag until then).
3. **Desk push** — capability-gated: notify profiles holding `manage_bookings` when a
   booking arrives unassigned. Recipient list resolved in SQL, not in the Edge Function.

Every new trigger must **insert the `notifications` row first**, then call
`queue_expo_push()` — so an in-app row exists even when push is denied, muted or offline
(Workstream J acceptance criterion).

### Phase 4 — Deduplication and retry (fixes G6)

1. Add `dedupe_key text` to `notifications` with a partial unique index on
   `(user_id, dedupe_key) where dedupe_key is not null`. Triggers build it from
   `type || ':' || entity_id || ':' || status`. Conflict → `on conflict do nothing`.
2. Batch: chunk token arrays to Expo's 100-message limit
   (`select array_agg(...) from unnest(tokens) with ordinality group by (ordinality-1)/100`).
3. Retry: one re-attempt on a non-2xx response using a `pg_cron` sweep over failures
   younger than 10 minutes, then give up and log.

### Phase 5 — Lifecycle and UX polish (fixes G10)

1. `DELETE /device-tokens` in the Edge Function (token in body, own-token scoped), plus a
   `removeDeviceToken()` call in both apps' sign-out paths. ERP already upserts directly
   via Supabase; give it the same `delete().eq('expo_push_token', token)` on sign-out.
2. `last_seen_at` heartbeat on every app foreground, then prune tokens unseen for 90 days.
3. Preference screen (`client-app/src/app/profile/notification-preferences.tsx`) already
   writes the table — verify it surfaces the *effect* (a muted category must not buzz).
4. Permission-denied state explains the OS settings path (Workstream J visual requirement).

---

## 4. Awaiting FCM — the only external dependency

Everything in Phases 1–5 can be built, migrated and verified **before** credentials exist,
because a token without FCM credentials still flows through the whole pipeline into Expo.
The moment these values land, pushes start arriving with no further code change.

### Contract: the two values this project expects

| Variable | Format | Goes to | Purpose |
|---|---|---|---|
| `GOOGLE_SERVICES_JSON_B64` | base64 of `google-services.json` | env / `.env.local`, never committed | local Gradle builds and CI; decoded by `scripts/write-google-services.mjs` |
| `FCM_SERVICE_ACCOUNT_JSON_B64` | base64 of the Firebase *service account* key | EAS credentials (`eas credentials -p android` → FCM V1), or `eas secret:create` | cloud builds: lets Expo's sender authenticate to FCM |

Rules:

- **Never** prefix either with `EXPO_PUBLIC_`. Those are inlined into the JS bundle in
  plaintext; these are configuration, not client variables.
- The service-account key is a server credential — it must not appear in `eas.json`,
  `app.json`, or any tracked file.
- `client-app/eas.json` already carries the non-secret `EXPO_PUBLIC_*` values for all three
  profiles; nothing push-related needs to be added there.
- **iOS is a separate, parallel dependency:** an APNs auth key via
  `eas credentials -p ios`. Android can be complete while iOS is not.

### When the values arrive — 12-minute checklist

```bash
# 1. Local builds: decode the client config
echo "$GOOGLE_SERVICES_JSON_B64" | base64 -d > client-app/google-services.json
echo "$GOOGLE_SERVICES_JSON_B64" | base64 -d > erp-app/google-services.json

# 2. Cloud builds: attach the FCM V1 sender credentials (one per app)
cd client-app && eas credentials -p android      # Push Notifications (FCM V1) → upload key
cd ../erp-app && eas credentials -p android

# 3. Rebuild — a JS-only OTA cannot add the Firebase SDK
cd ../client-app && eas build -p android --profile preview
```

Then confirm in this order — each step isolates one failure mode:

1. `select user_id, platform, expo_push_token, last_seen_at from device_tokens;` — a row
   should appear after the first sign-in with notifications allowed.
2. Manually trigger: `select public.queue_expo_push('<user>', 'Test', 'Hello', '{}', 'system');`
3. `select status_code, content from net._http_response order by id desc limit 1;` — `200`
   with `{"data":{"status":"ok","id":"..."}}`.
4. Receipts: `select status, details from ...getReceipts` — an FCM misconfiguration shows
   up here as `InvalidCredentials`, *not* at step 3.
5. Foreground, background, and fully-killed states on a physical Android device. Never the
   emulator, never iOS simulator (neither receives remote push).

If step 3 returns 200 and step 4 returns `InvalidCredentials`, the service-account key is
wrong or belongs to another Firebase project — that is a credential problem, not a code one.

---

## 5. Acceptance criteria

- In-app notification row exists even when push delivery fails, is muted, or falls in
  quiet hours.
- A muted category (`push_enabled = false`, or the specific column false) produces no OS
  notification.
- A push raised at 23:00 with quiet hours enabled does not buzz.
- `DeviceNotRegistered` from a receipt deletes that token within 15 minutes.
- The same logical event raised twice yields one push.
- Signing out stops pushes to that handset; signing in as another user reassigns the token.
- Booking status, quote, chat, payment and assignment events each reach the correct party
  exactly once.
- `channelId` values stay `critical` / `routine` / `promotions` forever — changing them
  after release silently mutes existing installs.

---

## 6. Testing without Firebase

- **SQL-level:** call `queue_expo_push()` inside a transaction and `rollback`, asserting the
  2xx `net._http_response` row. Works for auth, preference and quiet-hour branches.
- **Token-level:** mock `getExpoPushTokenAsync` (the existing
  `client-app/src/lib/__tests__/native-imports.test.ts` already asserts
  `expo-notifications` stays behind `getNotifications()`); add a case asserting
  `syncPushToken()` no-ops when `projectId` is missing.
- **Preference matrix:** a table-driven SQL test over `notification_preferences` × `type`
  × local time, asserting send/drop. This is where most regressions will live.
- **Do not** add a fake `google-services.json` to make a local build pass — a build with
  the real package name and a placeholder Firebase project produces tokens Expo accepts and
  silently never delivers, which is exactly the failure this plan is written to end.
