# Gabfix Next Session Checklist

Purpose: a concrete starting point for the next implementation session, pulled from
`Gabfix_Architecture_Implementation_Plan_with_Edit_Classifications.md` (§11.3 register, §13),
`Gabfix_Next_Checklist.md` (§E), `Maps & Places.md`, and the backend notification/push records.

Legend: `[x]` done and checked · `[~]` built, runtime not checked · `[ ]` open · `[!]` blocked
locally.

**Where to go next, in order of what unblocks the most**

1. Regenerate DB types for `erp-app` and `admin-web` now that the chat, reference, landing-copy,
   promo-scope and laundry migrations are in the local DB.
2. Admin catalogue landing copy — migration applied; now save a service with includes/excludes/FAQs
   and confirm `GET /services/:slug` returns them and the client service page renders them.
3. ERP C-track finish — C2 job detail form snapshot/crew marking, C6 schedule, C7 notifications + profile,
   C8 states/copy (`Technician_App_Setup_Checklist.md`).
4. ERP B11 push — blocked on a development build; pair with the chat notification work (B6).
5. Client E-track — E1 receipt file download, E2 modal accessibility, E3 device pass.
6. Admin D5/D6 — page-by-page pass and UI role gating.
7. Docs — record the chat decisions (thread per booking, lead as customer counterpart, desk read access)
   in the architecture plan §11/§13 and the progress tables.

---

## A. Prelude — types and catalogued copy

- [ ] **A1. Regenerate types.** `erp-app/src/lib/database.types.ts` and
      `admin-web/src/lib/database.types.ts` reflect the latest local schema
      (booking chat + reference + landing copy + promo scope + laundry).
- [ ] **A2. Admin landing copy.** Save a service in the admin with includes/excludes/FAQs; confirm
      `GET /services/:slug` returns them (`backend/supabase/functions/api/index.ts`), the admin service
      editor saves them, and `client-app` service page renders them with the normal fallback behaviour.

---

## B. ERP app (`erp-app`) — finish the technician C-track and push

- [~] **B1. Job detail form snapshot + crew marking.** Show the stored booking form snapshot and let
      the desk mark the crew/lead where appropriate; compile and check against the local schema.
- [ ] **B2. Schedule.** Finish the technician schedule screen against live assignments/availability.
- [ ] **B3. Notifications + profile.** Wire the ERP notifications view and profile actions against the
      local `notifications`/`device_tokens` surface.
- [ ] **B4. States and copy.** Finish the C-track states and microcopy recorded in
      `Technician_App_Setup_Checklist.md`.
- [ ] **B5. Push (B11).** Register/refresh the ERP Expo push token and verify assignment/message/status
      pushes against a dev build; pair with backend B6 (chat notification) and the client-side E-track.

---

## C. Backend — notification/push evidence to carry into the next session

These pieces already exist locally and should be reused rather than rebuilt:

- `notifications` + `device_tokens` tables and RLS/policies.
- `queue_expo_push(user_id, title, body, extra)` in the backend.
- Quote-expiry and push migration `backend/supabase/migrations/20261125204000_quote_expiry_and_push.sql`
  (quote send/expire inserts the in-app notification and queues an Expo push).
- Booking chat live-notify migration
  `backend/supabase/migrations/20261127150000_booking_chat_live_notify.sql` (every message inserts the
  in-app notification and queues an Expo push for the other party).
- `POST /device-tokens` already exists for token registration/reassignment.

Open items to resolve next session:

- [ ] **C1. Chat assignment notification.** When a lead is assigned, notify the customer with
      “Chat with <lead> opened” (reuse `notifications` + `device_tokens` + `queue_expo_push`).
- [ ] **C2. Chat message push for the absent party.** A new booking-message notify the recipient when
      they are not looking at the thread (same reuse; chat stays in Chat, not the Alerts list).
- [ ] **C3. Quiet-hours/recipient rules.** Confirm which events bypass quiet hours and which stay
      queued; keep the existing booking-event bypass for customers/technicians and do not turn it into a
      global bypass.

---

## D. Client app (`client-app`) — E-track

- [ ] **D1. Receipt file download.** Wire receipt file download where it belongs; share the ERP receipt
      renderer (`erp-app/src/lib/receipt.ts`) intent with the laundry ticket renderer so both stay on one
      rendering path.
- [ ] **D2. Modal accessibility.** Audit the shared modal/sheet paths for keyboard focus, labels and
      escape, and fix the highlights that matter first.
- [ ] **D3. Device pass.** Get one Android dev build and confirm the checkout/deposit/balance and
      booking chat paths behave as expected on the device, including push if credentials are ready.

---

## E. Admin web (`admin-web`) — page-by-page pass and role gating

- [ ] **E1. Page-by-page pass.** Walk the remaining admin pages against live data and remove leftover
      mock/placeholder assumptions.
- [ ] **E2. UI role gating.** Confirm each page/action respects admin/manager/customer-relations access
      and that the desk cannot perform restricted writes through the UI.

---

## F. Docs to keep visible when their work starts

- **Map and tracking** — `Maps & Places.md`. Address choosing in the client app and technician tracking
  from the ERP app to the customer. The Google-side setup is in §1.1–1.6; the code work is in Phases 2–6.
  Tracking work should start here and use the local `Maps & Places.md` reference.
- **Notifications and push** — the notification/push work is tracked in the architecture plan §8/§11.3
  (J1) and in `Gabfix_Next_Checklist.md` (B6, B11, C7), plus the backend `notifications` /
  `device_tokens` / `queue_expo_push()` work listed in §C above. When implementing or verifying
  notifications and push, start from those records.
- **This file** — update it at the end of the session and keep `Gabfix_Next_Checklist.md` as the active
  per-session ledger.

---

## G. Verification gates to run

| App | Command | Expected |
| --- | --- | --- |
| `erp-app` | `npx tsc --noEmit` | clean |
| `admin-web` | `npx tsc -b` + `npm run build` | clean |
| `backend` | `cd backend && npm test` | contract/RLS pass at the current count |
| Runtime | `GET /health` | 200 from the local stack |

Nothing is committed or deployed unless the user asks for it.

---

## H. Open carry-forward items (do not lose)

- H1 laundry operator workspace is built and awaiting the signed-in ERP walkthrough and web print.
- Z1 remains the release gate; the next meaningful milestone is the first device/build-verified pass,
  not another local-only feature.
- Maps/Places tracking still needs the Google keys from `Maps & Places.md` §1.1–1.6 before Phase 2+ can
  be run against Google.
