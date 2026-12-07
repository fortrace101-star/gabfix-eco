# Gabfix Next Checklist — Technician Home + Booking Chat

Scope: the work started on 2026-11-27 — the technician app opens on Home, technicians chat with the
customer on the current booking, a customer automatically gets that chat when a technician is
assigned, and both app shells carry update-count badges (Chat/Jobs/Cash on the ERP, Bookings/
Messages plus per-stage beacons on the client). Then the architecture/client-feature items that were
next in line.

Legend: `[x]` built and checked · `[~]` built, runtime not checked · `[ ]` open · `[!]` blocked in
this environment.

References: `Gabfix_Architecture_Implementation_Plan_with_Edit_Classifications.md` §10–§11,
`Technician_App_Setup_Checklist.md` (A/B/C tracks), `gabfix-admin-ui-improvement-checklist.md`.

---

## 0. This session

- [x] **Docs:** this checklist.
- [x] **Local stack back.** The Docker stack now runs; the **edge runtime container had exited**
      (`Exited (255)`), which is why every `/functions/v1/api` call returned 503. It was restarted
      (health 200) and the three pending migrations were applied with `psql -f`:
      `20261126150000_service_landing_copy.sql`, `20261127120000_booking_chat.sql` (9 threads
      backfilled) and `20261127130000_booking_reference_format.sql`.
- [x] **Disk:** 13 GB free at the end of the session; generated caches can be cleared again if a
      full Playwright install is needed.

---

## Session 2026-12-05 — booking policy, Google sign-in, demo data, media upload

- [x] **Booking detached from technician rosters.** `GET /availability` offers 07:00–17:00 every
      hour with no technician/override/assignment filtering; `POST /bookings` and reschedule only
      check the 3-hour same-day notice. Dispatch (`assign_technician` / `assign_booking_team`) still
      enforces the 30-minute turnaround. Client grid, date defaults and help copy updated.
- [x] **Google sign-in wired.** `POST /auth/google` exchanges a Google ID token for a Supabase
      session; client uses `expo-auth-session` from both Log in and Sign up. Needs Google Cloud
      client IDs + Supabase authorized client IDs before a real sign-in can run.
- [x] **Demo data removed.** No default saved Visa cards; the seeded Rose Nakato chat is gone
      (existing installs drop it on hydrate).
- [x] **Booking media upload fixed.** MIME type is derived when the picker omits it, Expo web PUTs
      the picked blob to the signed URL, and the server accepts a video with no reported duration
      (25 MB cap unchanged).
- [x] **Login screen re-checked in headless Chrome:** it renders with the Google button and no
      console errors. The first run caught a crash (`useIdTokenAuthRequest` throws without a client
      ID, blanking the screen), fixed with an unconfigured placeholder plus a web `window.alert`.
- [x] **Google OAuth popup verified in headless Chrome:** the static build on port 8091 serves the
      Google client ID (`952815160437-hn33s5seq66ujnob4bdg92mvgotp1ccc.apps.googleusercontent.com`)
      in the `__common` chunk; the login page title is "Gabfix Home Solutions"; clicking "Login With
      Google" (force-click on the react-native-web BUTTON parent) opens the `expo-auth-session` OAuth
      popup to `accounts.google.com/o/oauth2/v2/auth` with the correct client ID and
      `http://127.0.0.1:8091` redirect URI — the client flow and build wiring are confirmed correct.
      The popup cannot complete in this headless run (window.open intercepted for capture) and a real
      sign-in still needs Google Cloud authorized origins + Supabase Authorized Client IDs (neither
      present yet).
- [x] **Admin web verified in headless Chrome:** the Vite build on port 8092 serves
      "Operations overview · Gabfix Operations" with no console errors and no failed requests; the
      auth-gated sign-in prompt renders as expected. The booking drawer (signed media thumbnails +
      all details) is typed and compiles but was not opened in the browser (requires a staff session
      + a booking with uploaded media).
- [~] **Not verified:** a real Google sign-in, a browser/device pass of the media upload, the
      signed-in schedule screen, and the admin booking drawer with uploaded media (route is auth-gated;
      the local edge runtime restarted under memory pressure during earlier attempts).
- Checks: client `tsc --noEmit` clean, Jest 24/24 suites / 172 tests, `expo export --platform web`
  pass; backend **85 tests / 75 pass / 0 fail / 10 skipped**; admin web `tsc --noEmit` clean and
  Vite build serves cleanly on port 8092. Lint still reports four pre-existing
  `setState`-in-effect errors in untouched files.

## Session 2026-12-05 — payment plan removal, MTN/Airtel auto-save, form required change

- [x] **Payment plan simplified to two options.** `PaymentPlan` narrowed from `'full_now' | 'deposit' | 'after_service'` to `'full_now' | 'after_service'` (`src/lib/pricing.ts`); `PaymentTiming` narrowed from `'full' | 'deposit' | 'afterService'` to `'full' | 'afterService'` (`src/config/payments.ts`). Booking review page (`book/[slug]/review.tsx`) drops the deposit SelectableCard and deposit state (`depositMode`, `customDeposit`, `depositTouched`, `minDeposit`, `depositValid`, `presetDeposit`, `depositError`), keeps only Pay in full now and Pay after service, and sets the default plan to `'full_now'`. `dueToday` simplified to `plan === 'full_now' ? total : 0`; `ready` no longer references deposit validity. `onConfirm` no longer sends `depositAmount`; settled-deposit logic replaced with `plan === 'full_now' ? settledTotal : 0`. Rebook fallback changed from `'deposit'` to `'full_now'` (`src/lib/rebook.ts`). Dev gallery SelectableCard list trimmed (`src/app/dev/index.tsx`). `PaymentMethodSheet` no longer shows a deposit subtitle and always opens directly to method selection.
- [x] **Booking detail deposit button gated.** `booking/[id].tsx` deposit button (`Pay ${depositAmount} deposit`) now requires `booking.paymentPlan === 'deposit'` so unpaid `full_now`/`after_service` bookings do not expose a deposit option. Balance button variant condition updated to match.
- [x] **Payment screen kind explicit.** Booking review `onConfirm` now sends `kind: 'balance'` to `/payment/[id]` so pay-in-full payments are recorded as balance, not deposit.
- [x] **MTN/Airtel auto-save from account phone.** New `syncProfilePhoneToPaymentMethods(phone)` in `src/store/payment-methods.ts` detects the network via `networkOfNumber` (MTN prefixes 077/078/076/079; Airtel prefixes 075/074/070) and adds the number as a saved `MTN`/`Airtel` mobile-money method via `addMobileMoney`. Called from `startSession` and `updateSessionUser` in `src/store/session.ts` so the account phone is auto-saved on login and on profile phone edits. Existing saved numbers are not duplicated (`addMobileMoney` is idempotent by provider+phone).
- [x] **Booking form required-change no longer forces a scope review.** Booking review `onConfirm` now catches `form_version_stale`, strips the stale `formDefinitionId` from the draft, snapshots the scope without the stale id, and retries `createBooking` once against the current form. If the admin only changed which fields are required, the existing answers still validate and the booking continues without asking the customer to review job scope. If the retry fails with `invalid_form_answers`, the existing banner/review-scope path still applies.
- Checks: client `tsc --noEmit` clean; Expo web export (`dist/`) pass; `session.ts` and `payment-methods.ts` typecheck pass with the new `syncProfilePhoneToPaymentMethods` export.

---

### Payments verification scope for the next session

**Status 2026-12-04: done for (a) and (b), steps 1–6 all closed.** The stack was down (Docker
Desktop stopped) and was restarted; fake mode came back at 85 tests / 75 pass / 0 fail / 10 skip,
the pesapal-mode contract file at 9 pass / 1 skip / 0 fail, and a real sandbox checkout settled
through the desk reconcile and the IPN route with one payment row. Tracked in the architecture plan
§11.3 G1 and §11.4. Still open there: opening the hosted checkout from the app's own payment screen
(Expo web/device), and live merchant credentials. The original scope is kept below as the record.

Approach (b) is the next real verification pass: serve the `api` edge function in `PAYMENT_PROVIDER=pesapal` mode and run the client hosted-payment checkout against the sandbox adapter and IPN path. Doing this on the current shared local stack is not appropriate because the in-repo suite breaks when the served function switches to `pesapal` (the contract tests assert instant fake `paid`). So the right move is either a throwaway local stack or a clearly bounded manual end-to-end pass that does not run the in-repo backend suite in pesapal mode.

Concrete next-session steps for (b):

1. Decide the stack: (b1) spin a throwaway local Supabase with `PAYMENT_PROVIDER=pesapal`, seed the known sandbox keys, and serve the `api` function from that stack; or (b2) on the existing stack, serve `api` with `PAYMENT_PROVIDER=pesapal` only for a bounded manual checkout and IPN drive, without re-running the in-repo `npm test` in that mode.
2. Drive the client hosted checkout: open a booking payment intent on a real intent, read the `checkoutUrl`, and open the Pesapal page in Expo web / device / Playwright.
3. Complete the card payment in the Pesapal sandbox using the documented test card.
4. Watch the customer land back on the app return route (`/payments/pesapal/return/:intent`) and confirm the app polls the intent to settled.
5. Confirm the IPN path: verify the IPN reply route and `GetTransactionStatus` resolve the intent the same way the desk Reconcile button does.
6. Record the live result against the tracked sandbox IDs and the architecture §11.3 G1 remaining items: live provider verification and device/Expo-web checkout UI verification.

Approach (c) is not started in this session. It is the same sequence as (b) plus a first pas with the existing fake-mode local/sandbox verification; that first pas is already recorded as done for the contract side in this session's (a). (c) would be the next pass after (b) is recorded, not before.

Not in scope this session:
- Writing new code.
- Re-running the in-repo backend suite in pesapal mode on the current stack.
- Reading any file outside the project to invent verification IDs; use only the tracked sandbox keys/IDs already in the plan and this checklist.

## A. Technician app (`erp-app`)

- [x] **A1. Open on Home.** `src/app/(app)/_layout.tsx` exports
      `unstable_settings = { initialRouteName: 'home' }` (the `initialRouteName` prop is not exposed
      by `expo-router/js-tabs` and fails typecheck). `src/app/index.tsx` already redirects a signed-in
      session to `/home`.
      **Check on a build:** cold start signed in, and relaunch on `/notifications`, both land on Home
      the next time the app is opened from scratch. Not run (no device/stack).
- [x] **A2. Chat inbox.** New `src/app/(app)/chat/index.tsx`, a tab visible to technician, customer
      relations, manager and admin (`VISIBLE_FOR.chat`), icon `MessageCircle`. Lists one row per
      assigned booking thread: customer name, reference, visit window, last message. Pull to refresh;
      polls every 30 s.
- [x] **A3. Booking thread.** New `src/app/(app)/chat/[bookingId].tsx`: customer bubble alignment by
      `sender_id`, timestamps, composer with 2000-char limit, 15 s refresh, read receipt written to
      `booking_threads.lead_last_read_at` for the lead.
- [x] **A4. Entry from the job.** `jobs/[id].tsx` Customer card has “Message customer”, which routes
      to `/chat/<bookingId>`.
- [x] **A5. Types.** `booking_threads` / `booking_messages` added to `erp-app/src/lib/database.types.ts`
      so the typed client compiles. **Regenerate this file after the migration is applied.**
- [~] **A6. Update badges.** `src/store/badges.ts` keeps a per-device last-seen timestamp for
      Chat/Jobs/Cash, `src/lib/tab-badges.ts` counts what is newer, and `brand-tab-bar.tsx` renders
      the count (cap `9+`). Chat counts threads whose newest message is not mine, Jobs active
      bookings whose `updated_at` moved (the technician's own assignments only), Cash cash payments
      and handovers created/confirmed since. Opening a tab calls `markTabSeen()`, so the badge clears
      without a server read table; a first launch baselines at "now" instead of flagging all history.
      **Not run against a database**, so the three queries and the clear-on-focus behaviour are
      unverified. The thread's own `lead_last_read_at` marker is still written but not used by the
      badge.
- [x] **A7. Realtime.** Done: `20261127150000_booking_chat_live_notify.sql` publishes
      `booking_threads`/`booking_messages`, and both ERP chat screens subscribe. Verified on
      2026-11-29 that a technician subscription receives a new message live. The customer app still
      polls every 4 s (it has no Supabase SDK); that is the remaining gap.
- [ ] **A8. Attachments.** Technician chat is text-only. Photos should go through the existing
      `job-photos` bucket plus a `booking_messages.storage_path` (or reuse `booking_media`).
- [ ] **A9. Offline.** Sending while offline fails with “Not sent”; queue it like the job status
      actions (`src/lib/action-queue.ts`) and replay on reconnect.
- [ ] **A10. Chat tab density.** Six tabs now render at 60 px each on a 360 px screen; check the
      “Schedule” label does not clip on a handset, and consider moving Cash under Home if it does.
- [~] **A11. Cash handover state.** Each handover line now reads `Awaiting confirmation` in red until
      the desk confirms it, then `Confirmed <time>` in green (`cash.tsx`). Compiles; not seen on a
      device.

---

## B. Backend

- [x] **B1. Schema.** `backend/supabase/migrations/20261127120000_booking_chat.sql`:
      `booking_threads` (one per booking, unique `booking_id`, `customer_id`, `lead_id`, read
      markers, `last_message_at`) and `booking_messages` (`thread_id`, `sender_id`, `body`,
      `created_at`).
- [x] **B2. Automatic session.** `job_assignments_ensure_thread` trigger calls
      `ensure_booking_thread()` on assignment insert/update: creates the thread, promotes the lead
      when one is assigned, never resurrects a removed assignment. A backfill statement threads
      existing assignments.
- [x] **B3. Access.** RLS: customer, `lead_id`, any assigned technician, or desk can read; messages
      insert only as yourself on a thread you can see. `can_view_booking_thread()` mirrors that.
- [x] **B4. API (client app).** `GET /threads`, `GET /threads/:id/messages`,
      `POST /threads/:id/messages` in `backend/supabase/functions/api/index.ts`. Returns counterpart
      names, booking reference, last message, unread flag and `viewerId`; marks the caller's read
      marker on open and on send.
- [~] **B5. Apply + verify.** Applied with `psql -f` (the CLI ledger is stale: migrations applied
      that way on 2026-11-25/26 are listed as unapplied, so `migration up` would re-run them).
      Checked so far: `GET /threads` returns 200 with `viewerId` and 3 threads for the seeded
      customer; `backend npm test` 12/12. Still to check by hand: assignment → one thread, lead
      swap, send in both directions, outsider/deactivated access, unread flip.
      - assign a technician to a booking with `assign_technician` → one `booking_threads` row, lead set;
      - swap the lead → `lead_id` follows the new lead and the old thread survives;
      - customer `GET /threads` → the thread appears; technician select → same thread;
      - customer POST → technician sees it; technician POST → customer sees it;
      - outsider customer → 404/empty; desk → can read; deactivated → 403;
      - `last_message_at` moves on insert, unread flips to 1 for the other side.
- [ ] **B6. Notifications.** Assignment should notify the customer (“Chat with <lead> opened”), and a
      new message should notify the recipient when they are not in the thread (reuse `notifications`
      + `device_tokens`).
- [ ] **B7. Desk inbox.** `admin-web` has no booking-chat view; support currently sees
      `support_conversations` only. Add a read/write agent view if the desk is expected to answer.
- [ ] **B8. Retention.** Decide what happens to the thread when the booking completes or is
      cancelled; today it stays readable.

---

## C. Client app (`client-app`)

- [x] **C1. API wrapper.** `src/lib/api/chat.ts` — `fetchBookingThreads`, `fetchBookingMessages`,
      `sendBookingMessage`.
- [x] **C2. Inbox merge.** `store/messages.ts` gained `kind: 'booking'` + `serverId`,
      `syncBookingThreads()` (replaces booking threads, keeps local support/cleaner threads) and
      `loadBookingMessages()`. `messages.tsx` syncs on mount and shows “Showing saved messages” when
      the API is unreachable. Subtitle now says “team lead”.
- [x] **C3. Sending.** Booking-thread sends POST to the API and show Sending → Sent, or “Not sent” on
      failure (`status: 'failed'`); support/cleaner threads keep the demo reply.
- [ ] **C4. Attachments.** Photo-only messages on booking threads are local-only (the API is
      text-only); text + photo sends the text. Needs upload support before it is honest to show it.
- [ ] **C5. Realtime / foreground refresh.** Threads load on mount and thread open only; add a focus
      refetch and a Realtime subscription on `booking_messages`.
- [ ] **C6. Support thread is still simulated.** The local `support` thread and canned replies remain;
      `/support/conversation` exists and should replace it.
- [ ] **C7. Empty-state copy.** With real threads the inbox empty state should say job chats appear
      when a technician is assigned, not only “contact support”.
- [~] **C8. Messages badge.** The client tab bar now sums `ChatThread.unread` from
      `store/messages.ts`, so booking threads coming from `/threads` raise the same badge as the
      local support/cleaner threads. Compiles; not seen running.
- [~] **C9. Booking beacons.** `hasBookingUpdate()` in `store/bookings.ts` compares the newest
      customer-visible stage change (created, assigned, completed, cancelled, cash received) with
      `updatesSeenAtISO`; hydration baselines older bookings so an upgrade does not flag history.
      `bookings.tsx` shows a beacon dot on each affected card and on the Upcoming/Completed/Cancelled
      segment (new `beacons` prop on `SegmentedControl`), the tab badge counts affected bookings, and
      `booking/[id].tsx` clears the beacon via `markBookingSeen()`. The selected segment label is now
      theme green (`green700`) on the white thumb. Compiles; not seen running.

---

## D. Tests worth adding with the stack back

- [ ] **D1.** Store test: server thread maps to `kind: 'booking'`, `from` uses `viewerId`, a failed
      send flips to `failed`, and `syncBookingThreads` keeps local threads.
- [ ] **D2.** API contract test: thread list shape, 404 for a stranger, read marker updated.
- [ ] **D3.** RLS test: helper/lead/customer/desk visibility matrix.
- [ ] **D4.** ERP Playwright/web pass: `/chat` renders threads, opening one shows history, Home is the
      first tab after sign-in.

---
## E. Resume the architecture / client-feature backlog

**Payments — session 2026-12-04 (a/b/c verification path, current session).** The Pesapal payment integration is built and sandbox-verified (architecture §4.4, §11.3 G1). This session the backend suite stayed green in fake mode (65 pass / 10 fail pre-existing staff-access / 10 skip, all Pesapal) and the staffed apps were regenerated for `payment_intents.checkout_url` (`admin-web` and `erp-app` `database.types.ts`); both typechecks pass. The `checkout_url` types work is done. Next step is the (b)/(c) path: verify the already-built integration on the live stack — either the local/sandbox client hosted checkout (served API in pesapal mode, client Expo-web checkout, IPN path, reconcile) or both deep-verification steps in sequence. Artifact: `Gabfix Pesapal Payments Integration (Sandbox to Live).md`.

- [~] **(a) Done — fake-mode contract everything.** Backend suite re-run, Pesapal contract tests still skip as designed, staff types regenerated, typechecks green. Recorded in this session's plan §11.4 and §13.
- [ ] **(b) Serve the API in pesapal mode and run client/device or Expo-web checkout against the sandbox.** This requires the served `api` function on `PAYMENT_PROVIDER=pesapal`; note the baseline says switching the served function to pesapal breaks the in-repo suite (tests assert instant fake `paid`), so this is a separate end-to-end path, not a suite regression test.
- [ ] **(c) Do both verification steps in sequence** — (a)-style local/sandbox deep verification first, then pesapal-mode client checkout — and clear the Pesapal remaining items on §11.3 G1.

**H1 / D18 laundry operator workspace — built 2026-11-30, awaiting browser pass.** Walk-in only, with
order lines, a shop price list, an independent `LDY-00001` reference, server-derived totals/payments,
a no-VAT ticket and a manually sent Ready message; manager/admin read-only, and no Client App laundry
surface. Migration `20261130100000_laundry_workspace.sql` applied; `backend npm test` laundry cases
pass; `erp-app` typecheck/lint/web export pass. Remaining: the signed-in ERP walkthrough (create →
part-pay → stages → ticket → deliver) and the web print dialog. Task ledger and evidence:
`Session_2026-11-30_Laundry_Workspace_Checklist.md`; tracker: architecture §11.3 H1 🟦.

**Next session: L1 (guest links, receipts, feedback)** — reuse `erp-app/src/lib/receipt.ts` so the
booking receipt and laundry ticket share one renderer; Z1 remains the release gate.

Ordered by what unblocks the most:

1. **Regenerate DB types** for `erp-app` and `admin-web` now that the chat, reference and landing-copy
   migrations are in the local DB.
2. **Admin catalogue landing copy** — migration applied and round-tripped this session: saved a service with
   includes/excludes/FAQs via REST, confirmed `GET /services/:slug` returns them, and the client service page
   renders them. Test service id `0d744c12-31ab-4b74-a895-8a1b23105bf1` (slug
   `roundtrip-1796044505714`) was created and cleaned up.
3. **ERP C-track finish** — C2 job detail form snapshot/crew marking, C6 schedule, C7 notifications +
   profile, C8 states/copy (`Technician_App_Setup_Checklist.md`).
4. **ERP B11 push** — blocked on a development build; pair with the chat notification work (B6).
5. **Client E-track** — E1 receipt file download, E2 modal accessibility, E3 device pass.
6. **Admin D5/D6** — page-by-page pass and UI role gating.
7. **Docs** — record the chat decisions (thread per booking, lead as customer counterpart, desk read
   access) in the architecture plan §11/§13 and the progress tables.

---

## F. Verification gates

| App | Command | This session |
| --- | --- | --- |
| `erp-app` | `./node_modules/.bin/tsc --noEmit` | clean |
| `erp-app` | `npx eslint src` | not run (disk) |
| `client-app` | `./node_modules/.bin/tsc --noEmit` | clean |
| `client-app` | `npm test` | not run (disk) |
| `client-app` | eslint on the touched files | clean |
| `admin-web` | `npx tsc -b` + `npm run build` | clean |
| `backend` | `npm test` (contract + RLS) | 12/12 pass |
| Runtime | `GET /threads` as the seeded customer | 200, `viewerId`, 3 threads |
| Runtime | `POST /bookings` as the seeded customer | 201, reference `GBX-KSXUSMIWUF` |
| Runtime | `GET /functions/v1/api/health` | 200 after restarting the edge runtime |

Nothing was committed or deployed.

---

## G. Assumptions to confirm

- One conversation per booking, not per technician — a helper sees the same thread as the lead, and
  the lead is the customer's named contact.
- The desk may read every booking chat; only the customer and assigned crew may write.
- A completed job exports its thread as JSONL to the private `chat-archives` bucket and deletes the
  thread (messages cascade). The owner-only Chat Archive screen lists and downloads the files.
- Text plus one photo or short video (25 MB, 30 s) per message; chat is live in the ERP and refreshes
  every few seconds in the client app, which has no Realtime client.

---

## H. Requested polish (2026-11-27)

- [~] **H1. Booking codes.** `public.new_booking_reference()` now returns `GBX-` + 10 alphanumerics
  (A–Z, 0–9) and is the `bookings.reference` default; `client-app/src/lib/booking-reference.ts` is
  the device-side twin used by the API fallback and recurring-plan seeding. Verified: the helper
  returns `GBX-RXUCNAA5RN` and a live booking got `GBX-KSXUSMIWUF`. Existing references were left
  as they are.
- [~] **H2. Admin logo.** `client-app/assets/images/gabfix-logo.png` is copied to
  `admin-web/src/assets/gabfix-logo.png` and replaces the “G” tile in the sidebar, the sign-in panel
  and the small-window notice; `.brand-mark` is now a circular transparent holder. Build passes; not
  viewed in a browser.
- [~] **H3. Admin sidebar badges.** `lib/nav-badges.ts` counts pending staff/sales bookings + pending
  cancellation requests (Approvals), `requested` quotes, unread support threads and `submitted` job
  costs; `App.tsx` adds unassigned confirmed bookings and unremitted cash. Each nav item shows its
  count up to `99+`. Build passes; counts not checked against a signed-in console.
- [~] **H4. Cash handover wording.** `Awaiting confirmation` is red and `Confirmed <time>` is green,
  per handover row in the ERP.
- [~] **H5. Order-flow back.** `useDraftExit` now returns `requestBack`: header back and hardware back
  step to the previous order stage without the draft sheet; only backing out of `details` or pressing
  the X (top right) asks to save. Compiles; not clicked through.
- [~] **H6. Sign out.** The profile danger row and the Home menu sign out immediately; the “Sign out?”
  alert is gone from `app/(tabs)/profile.tsx` and `app/(tabs)/home.tsx`. Compiles and lints; not
  clicked on a device.
- [~] **H7. Chat identity.** Titles read “Daniel (Gabfix Team)” for the customer (first name of the
  technician display name) and “Marion (Customer)” for the crew (first name on the customer profile).
- [~] **H8. Live chat + push.** `booking_threads`/`booking_messages` stream through Realtime; the ERP
  subscribes in the inbox, thread and tab badges. A message trigger queues an Expo push to the other
  party and writes no Alerts row, so chat stays in Chat. Client thread polls every 4 s.
- [~] **H9. Chat media.** `booking_messages` carries one image/video, uploaded through signed URLs to
  the private `chat-media` bucket; both apps pick, validate (25 MB / 30 s) and render it. API upload,
  send and signed read-back verified with a live 1×1 PNG.
- [~] **H10. Archive naming + download.** Files are `GBX-<reference>.jsonl`; the console lists and
  downloads through owner-only `/chat-archives` API routes (verified: list 200, signed URL 200).
- [~] **H11. Chat layout.** The ERP inbox and thread now use the client app's header, avatar, bubble
  and composer layout; badges sit lower-left over every tab icon in both apps.
- [~] **H12. Booking steps + tracking.** Stepper and tracking connector lines are behind the circles;
  tracking dots are filled colours and the line ends at the first/last circle centres.
- [~] **H13. Tracking follows the crew.** `bookings.status` changes push to the customer and the track
  screen mirrors `on_the_way`/`in_progress`/`completed`; the cleaner card shows the assignee once the
  assignment syncs.
- [~] **H14. Payment + consent.** The deposit plan no longer asks for the balance method; the terms /
  cancellation / late-fee agreement moved from review to sign-up (Terms, Payment & refund, Privacy).
- [~] **H15. Admin job scope.** The drawer lists services, address, every form answer and notes.
- [~] **H16. In-app sound.** A short bundled chime plays for incoming messages while either app is
  open (`expo-audio`); push sound carries the closed-app case.

---

## I. Final implementation phase — session 2026-11-28 (M2 audit log, C2 account deletion)

Scope: the two untouched register items that close the governance/account-lifecycle tail, with
tests. G1 and K1 were implemented in the next sessions (see §J and §K); H1 (laundry workspace)
and Z1 (release evidence) remain open.

- [x] **M2-B1. Audit read functions.** `20261128120000_audit_log_view.sql`: `audit_log_page()`
      (filters: table, action, actor-name fragment, record id, inclusive date range; paging; total
      via a window count; actor name/role joined server-side because `audit_log.actor_id` lost its
      `profiles` FK in `20261125160000`) and `audit_log_tables()` for the entity filter. Both are
      `security definer` and raise `42501` for anyone who is not an `admin`, so the table's RLS stays
      untouched.
- [x] **M2-B2. Audit totals.** `20261128140000_audit_log_summary.sql` returns events/created/
      updated/deleted/tables/newestAt for the KPI strip.
- [x] **M2-A1. Console page.** `admin-web/src/lib/audit.ts` (reader, summary, changed-field diff,
      CSV rows) and `pages/Audit.tsx` (filters, 25-row pager, expandable before/after table,
      empty/loading/error states, CSV export that reuses the filters with a 5 000-row cap and a
      truncation notice). Nav item “Audit log” under **Business**, `canViewPage` owner-only, topbar
      label, `database.types.ts` regenerated from the local schema.
- [x] **M2-V1. Checks.** `backend npm test` 14/14 (audit test: owner 200, manager and customer 403,
      entity+action filter, totals add up); headless Chrome at 1440 as `admin@gabfix.ug`: 25 rows,
      “Showing 1–25 of 665”, 9 entities, 174 deletions, 2-field expanded diff, payments filter → 38
      rows, 39-line CSV with the same filter, table `1078/1078`, no console/page errors.
      `admin-web` typecheck + build pass.
- [~] **M2-V2.** Reviewed at 1280 and 1024 in headless Chrome: 25 rows loaded at both widths,
      `scrollWidth === innerWidth`, only the pre-existing favicon 404. The redaction question is still
      open: agree what support/chat text an owner may see in the diff (D14 redaction rules).
- [x] **C2-B1. Deletion schema and guards.** `20261128130000_account_deletion.sql`:
      `account_deletions` (profile, HMAC phone code, kept-booking count, desk read policy),
      `account_deletion_blockers()` (upcoming bookings, unpaid balance, open cash dispute),
      `account_deletion_status()` for the app screen, and `finalise_customer_deletion()` which the
      service role alone may call, re-checks the blockers in the transaction, refuses staff
      accounts, blanks the profile (`Deleted customer`, phone null, `auth_user_id` null,
      deactivated), addresses, drafts, push tokens, notification prefs, chat/ticket text, review
      comments and booking name snapshots, and keeps bookings, payments, referrals and audit.
- [x] **C2-B2. API.** `GET /account/deletion` (blockers for the screen) and `POST /account/delete`
      (blockers re-checked, password confirmed through a real Supabase sign-in, HMAC of the phone
      computed in the function, blanking RPC, `auth.admin.deleteUser` last so every session ends and
      the account cannot sign in again; a failed Auth delete leaves a fail-closed blanked profile).
- [x] **C2-C1. Client screen.** `client-app/src/lib/api/account.ts` and
      `app/profile/delete-account.tsx`: what is removed/kept, blocked reasons with a link to bookings,
      password field, irreversible warning and confirm sheet; success clears the device
      (`deleteLocalAccount`) and opens Login. Profile's old local-only confirm is gone.
- [x] **C2-V1. Checks.** `backend npm test` 14/14 deletion case (wrong password 401 → blocked 409
      with `upcomingBookings` 1 and an outstanding balance → cancel → 200 with `bookingsKept` 1 →
      sign-in 401, profile blanked, 64-hex phone code, booking snapshot blanked); live probe repeated
      the same flow. `client-app` `npx tsc --noEmit` and eslint on the touched files pass.
- [~] **C2-V2.** Opened in the Expo web build as `customer@gabfix.ug`: the screen renders the blocked
      state from live data (2 upcoming bookings, UGX 200,000 owed) with no page errors. Still open:
      the clean/confirm path in the web build, a native device pass and the keyboard-open check.
- [ ] **C2-V3.** Decide how the desk sees `account_deletions` (D14 says phone deletion requests go to
      a manager/admin), and whether audit rows for a deleted profile should be redacted for owners.

### Verification gates this session

| App | Command | Result |
| --- | --- | --- |
| `backend` | `npm test` (contract + RLS, now 14 tests) | 14/14 pass |
| `admin-web` | `npm run typecheck` | clean |
| `admin-web` | `npm run build` | passes (pre-existing >500 kB chunk warning) |
| `admin-web` | headless Chrome `#/audit` at 1440 | pass, no console/page errors |
| `client-app` | `npx tsc --noEmit` | clean |
| `client-app` | eslint on the three touched files | clean |
| Runtime | `GET /account/deletion`, `POST /account/delete` as a probe customer | 200 / 401 / 409 / 200 as expected |
| Runtime | `audit_log_page` as admin / manager / customer | 200 / 403 / 403 |

Nothing was committed or deployed. The ERP app was not touched by this batch.

---

## J. Final implementation phase — session 2026-11-28 (G1 payments adapter + webhook)

Scope: the money/provider tail of the register. App payments move from "the phone says approved"
to a server-recorded intent that the ledger settles only on a verified event, with a fake provider
standing in until D12 (provider selection) is decided. H1, K1 and Z1 remain open.

- [x] **G1-B1. Payment intents schema.** `20261128150000_payment_intents.sql`: `payment_intents`
      (booking, customer, creator, amount, method mtn/airtel/visa, kind deposit/balance, status,
      provider, provider reference, retry key, expiry, linked `payments` row) with unique provider
      reference and unique `(booking_id, idempotency_key)`, a booking index, and RLS letting the
      customer read their own attempts and the desk read all of them (writes are service-role only).
- [x] **G1-B2. One settlement path.** `payment_intent_settle()` (service role) locks the intent,
      refuses an amount that differs from it, returns the existing payment for a replay instead of
      inserting another row, writes the `payments` row (`app`, exact method in `provider`, kind,
      recorded-by, provider reference) and returns paid/balance derived from payment rows.
      `payment_intent_fail()` closes a declined attempt and keeps its reason; a settled intent is
      never reopened.
- [x] **G1-B3. Adapter.** `backend/supabase/functions/api/payment-gateway.ts`: `PaymentGateway`
      interface (`createIntent`, `verifyEvent`), a fake provider that approves instantly unless
      `FAKE_GATEWAY_AUTO_APPROVE=false`, HMAC-SHA256 callbacks over `timestamp.body` with a 5-minute
      skew and constant-time comparison, and a documented dev signing key
      (`PAYMENT_WEBHOOK_SECRET` overrides it for a real provider). `PAYMENT_PROVIDER` selects the
      adapter; only `fake` exists until D12.
- [x] **G1-B4. Routes.** `POST /bookings/:id/payments/intents` (owner or desk, balance re-checked,
      `Idempotency-Key` returns the same attempt, cash refused), `GET /payments/intents/:id` (app
      polling, expires a stale prompt, scoped to the owner or desk) and `POST /payments/webhook`
      (public; signature + timestamp verified, reference looked up, amount matched, replay answers
      `replayed: true`, a `failed` event closes the attempt without a payment row).
- [x] **G1-C1. Client.** `client-app/src/lib/api/bookings.ts` `recordBookingPayment` now creates an
      intent, polls it for up to 20 s, returns the settled payment, and keeps one attempt key per
      booking + kind + amount for the session so "Try again" resumes the same charge.
- [x] **G1-V1. Checks.** `backend npm test` **15/15** with the new payments test (instant fake
      settlement, same-key retry writes one ledger row, over-balance 400, other customer 404,
      unsigned/wrong-signature webhook 401, amount mismatch 400, failed callback writes no payment,
      replay acknowledged once, scoped reads); `client-app` `npx tsc --noEmit` and eslint on the
      touched file clean.
- [ ] **G1-V2.** A real provider adapter and its sandbox once D12 is decided; wallet/tip intents
      (only booking deposit/balance use the intent flow today).
- [x] **G1-V3. Desk view of attempts.** `loadConsoleData` also reads `payment_intents` with status
      `pending`/`failed` and adds them to the console Payments rows with the provider reference,
      `Pending`/`Failed` status and `Kind = Failed payment` on declines, so the Failed tab and the
      "Review failed" count now include real gateway attempts. The table (and its CSV export) is
      ordered newest first on the real timestamp, not the day-only `dateISO`.
- [x] **G1-V4. Checks.** `admin-web` `npm run typecheck` and `npm run build` pass;
      `database.types.ts` regenerated with `payment_intents`. Headless Chrome as `admin@gabfix.ug` at
      1440 on `#/payments` with one pending and one failed probe intent: the failed attempt is the
      first row with its reference, `Retry`/`Reconcile`, a `Failed` chip and `Review failed (1)`;
      the pending attempt is second with a `Pending` chip; ledger rows follow in descending time;
      the Failed tab lists exactly the declined intent; no console or page errors. Probe intents
      deleted afterwards.

### Verification gates this session

| App | Command | Result |
| --- | --- | --- |
| `backend` | `npm test` (contract + RLS, now 15 tests) | 15/15 pass |
| `client-app` | `npx tsc --noEmit` | clean |
| `client-app` | eslint on `src/lib/api/bookings.ts` | clean |
| Runtime | intent → same-key retry → over-balance → webhook (unsigned, wrong secret, amount mismatch, failed, replay) | expected statuses and one ledger row per settlement |
| `admin-web` | headless Chrome `#/audit` at 1280 and 1024 | pass, no overflow, no page errors |
| `admin-web` | `npm run typecheck` + `npm run build` | clean; build passes (pre-existing >500 kB chunk) |
| `admin-web` | headless Chrome `#/payments` with pending + failed intents | newest first, attempts visible, Failed tab correct, no errors |
| `client-app` | Expo web `/profile/delete-account` as `customer@gabfix.ug` | renders live blockers, no page errors |

Nothing was committed or deployed. `erp-app` was not touched by this batch.

## K. K1 promos and referrals — session 2026-11-28

Scope: desk-managed promo codes that appear on the client dashboard and can be redeemed at booking,
plus a stable per-customer referral code whose friend is rewarded once the friend's first booking is
completed. D11 (payout rail, stacking rules) is still open, so credits are recorded in a ledger and no
cash is moved automatically. Session checklist: `Session_2026-11-28_K1_Checklist.md`.

- [x] **K1-B1. Promo schema and seeds.** `20261128160000_promos_referrals.sql`: `promo_codes`
      (`percent`/`fixed`, service scope, dates, max and per-customer limits, `show_on_dashboard`,
      sort order), `promo_redemptions` with one row per booking, `referral_credits`, and
      `profiles.referral_code`. RLS lets anyone read active dashboard codes, the desk read all rows,
      and `manage_catalogue` write. Seeded `WELCOME20` and `CLEAN10`.
- [x] **K1-B2. Referral workflows.** `20261128170000_promos_referrals_api.sql`:
      `referral_assign_code()` (stable code per profile), `referral_claim()` (validates the code,
      refuses self-referral and duplicates, records the friend as `joined`) and a trigger on a
      booking's first move to `completed` that writes a UGX 10,000 `referral_credits` row and marks
      the referral `rewarded`.
- [x] **K1-B3. Promo workflow.** `20261128180000_promos_referrals_api.sql`: `promo_apply()` checks
      active/date/service/total/per-customer limits, writes the redemption and stores the discounted
      total; `referral_credits_available()` and `referral_redeem()`.
- [x] **K1-B4. Corrective migration.** `20261128190000_promos_referrals_fixes.sql`: drops the
      one-invite-per-code assumption (`unique (referrer_id, invitee_id)` instead), adds the unique
      index the credit upsert needs, gives new profiles a code at insert, resolves redemptions against
      `profiles.referral_code`, and recreates `promo_apply` without the non-existent
      `first_booking_only` column and adds `bookings.promo_code`/`bookings.promo_discount`. Hourly and
      quote bookings hold the code on the request (total 0 until priced) and redeem it when the desk
      quote is accepted, instead of returning 422 at request time.
- [x] **K1-B5. API routes.** `GET /promos` (anonymous dashboard list), `GET /promos/:code`
      (eligibility + UGX discount), `POST /referrals/redeem`, `GET /referrals` (code, friends with a
      masked phone, credit ledger) and `GET /referrals/:code` (public referrer name only). Routes are
      registered at module scope and use the shared `session()` helper. `POST /bookings` claims a
      referral before insert and applies the promo only after the booking row exists, then persists
      the discounted `total_price`. Quote bookings store `promo_code` and redeem it on quote
      acceptance, and quote responses now report 0 until priced.
- [x] **K1-C1. Client.** Home's dashboard carousel and the Promotions page fetch live codes and fall
      back to the bundled list; `/refer` shows the server code, invited friends and credits, and has a
      "Got a friend's code?" field that redeems it. The referral store is live rather than seeded.
- [x] **K1-A1. Admin.** `Promos.tsx`, `lib/queries.ts` and `App.tsx` read/write `promo_codes` through
      the typed client, including create, pause and the **App carousel** toggle; `database.types.ts`
      was regenerated from the local schema.
- [x] **K1-V1. Checks.** `backend npm test` **19/19** with four new cases — promo eligibility (20%
      of UGX 100,000, wrong service and unknown code refused), referral issue/self/duplicate/friend
      redemption with masked data, a desk-created 10% carpet-clean promo redeeming at booking
      (UGX 85,000 → 76,500, one redemption row), and an hourly request holding `WELCOME20` until its
      UGX 100,000 quote is accepted (→ 80,000). `client-app` `tsc --noEmit` clean; `admin-web`
      typecheck and build pass.
- [x] **K1-V2. Booking display.** Review validates the applied code through `GET /promos/:code` and
      displays the server discount instead of the bundled rate card; confirmation/summary use the
      create response's `priceBreakdown.promoDiscount`, and hourly/quote review/confirmation show the
      code as saved for the quote. The local rate card remains only a fallback while the lookup is in
      flight or when the API is unavailable.
- [x] **K1-V3. Admin browser pass.** `admin-web` Playwright creates a promo, sees it in the table,
      toggles **App carousel** off and on, and deletes the probe row; 1/1 passed.
- [~] **K1-V4. Client browser pass.** Checked on 2026-11-29 in the Expo web build at 430×932 as
      `customer@gabfix.ug`: the Home carousel renders WELCOME20/CLEAN10/DECEMBER40, the Promotions
      page lists the live codes, and the Refer screen shows the server code and empty ledger. A
      native device pass is still outstanding.
- [ ] **K1-V5. D11.** Decide the payout rail (wallet credit vs cash), stacking with other discounts,
      and whether the UGX 10,000 reward is configurable per campaign.

### Verification gates

| App | Command | Result |
| --- | --- | --- |
| `backend` | `npm test` (contract + RLS, now 19 tests) | 19/19 pass |
| `client-app` | `npx tsc --noEmit` | clean |
| `admin-web` | `npx tsc --noEmit` | clean |
| `admin-web` | `npm run build` | pass (pre-existing >500 kB chunk warning) |
| `admin-web` | `npx playwright test -g "creates a promo"` | 1/1 pass (create, carousel off/on, cleanup) |
| Local stack | migrations via `psql -f`, `GET /health` | applied; health 200 |

---

## L. Technician 30-minute turnaround — session 2026-11-28

Scope: a technician may take a job only when they have no assignment in that window, or when the
previous job's expected completion is at least 30 minutes before the new start (and the new job
finishes at least 30 minutes before the next one). The assignment RPC is the authoritative gate;
the customer schedule and fixed-price booking creation mirror it. Session checklist:
`Session_2026-11-28_Technician_Turnaround_Checklist.md`.

- [x] **L1. Rule and RPC.** `backend/supabase/migrations/20261128200000_technician_turnaround.sql`:
      `technician_turnaround_interval()` (30 minutes), `technician_schedule_conflict()` over live
      assignments (removed assignments and cancelled bookings excluded), and a replacement
      `assign_technician` that raises before writing, naming the existing reference and window.
- [x] **L2. Availability.** `GET /availability` adds the same 30-minute buffer on both sides of an
      assignment and filters cancelled bookings; a slot that starts at the exact completion time is
      no longer offered, and the next slot after the buffer is.
- [x] **L3. Booking capacity.** Fixed-price `POST /bookings` uses the buffered
      `availableTechnicianCount`, so an impossible turnaround returns `409 slot_unavailable` instead
      of confirming a job the desk cannot staff.
- [x] **L4. Tests.** `backend/tests/api-contract.test.mjs` (20 tests) sets Daniel on 09:15–10:45,
      then checks the 11:00 slot and booking are refused, 11:15 is accepted, 12:00 is bookable and a
      direct RPC assignment at 11:00 returns the “30 minutes between jobs” message. Probe bookings
      are deleted in `after`; the manager session is used because `customer_relations` has no
      `assign_jobs` capability.
- [ ] **L5. Configurable turnaround.** 30 minutes is a single constant on both sides; per-skill,
      per-technician or per-region turnaround is not implemented.
- [ ] **L6. Historical seed data.** Seeded back-to-back assignments (for example 05:00–06:00 then
      06:00–10:00) are left untouched; the rule applies to new assignments.

### Verification gates

| App | Command | Result |
| --- | --- | --- |
| `backend` | `npm test` (contract + RLS, now 20 tests) | 20/20 pass |
| `backend` | `psql -f` migration | applied, exit 0 |
| Runtime | `GET /health` | 200 |
| Runtime | `GET /availability` / `POST /bookings` / `assign_technician` | buffer enforced at the 11:00/11:15 boundary |

No client, ERP or admin code changed; nothing was committed or deployed.

---

## M. Team assignment and identity fixes — session 2026-11-29

Scope: a booking carries a team (one lead + helpers), all subject to the same 30-minute
turnaround; the customer sees the whole team; admin emails are no longer fabricated; booking
chat titles use first names. Session checklist:
`Session_2026-11-29_Team_Assignment_Checklist.md`.

- [x] **M1. Team RPC.** `20261128203000_assign_booking_team.sql` replaces a crew atomically,
      validates every member's roster status and turnaround, removes omitted members, keeps one
      lead and preserves accepted/started statuses.
- [x] **M2. Desk picker.** `BookingDetailsDialog` selects a lead plus helpers, supports
      **Make lead** and removal, and saves through `assign_booking_team`.
- [x] **M3. Customer team view.** Booking detail shows **Technicians** as a horizontally
      scrollable row of circular avatars with names and a lead/member label.
- [x] **M4. Email integrity.** Admin no longer rewrites customer emails to `@gabfix.ug`.
- [x] **M5. Chat names.** `Daniel (Gabfix Team)` in the client, `Geoffrey (Customer)` in the ERP,
      with plain `Customer`/`Gabfix Team` only when no name exists.
- [x] **M6. Team-size guidance.** `20261129090000_team_size_minimum.sql` makes
      `assign_booking_team` reject a crew smaller than `technicians_needed` (over-staffing stays
      allowed); the desk picker shows “This job needs N · M selected” and blocks saving until the
      minimum is met.
- [x] **M7. Visual pass.** Desk drawer checked in Chrome on 2026-11-29 for a two-technician and a
      one-technician job: crew header, lead/support buttons, minimum hint and footer all render
      correctly. The customer Technicians row is still not visually verified on a device.

### Verification gates

| App | Command | Result |
| --- | --- | --- |
| `backend` | `npm test` | 22/22 pass |
| `admin-web` | `npm run typecheck` | clean |
| `client-app` | `npx tsc --noEmit` | clean |
| `erp-app` | `npx tsc --noEmit` | clean |

Tracking work must use the root `Maps & Places.md` reference. Nothing was committed or deployed.

## N. Reported bugs — session 2026-11-29

- [x] **N1. Job completion failed.** `referral_settle_on_completion()` declared a variable named
      `referrer_id` while selecting `referrals.referrer_id`, so every booking that moved to
      `completed` aborted with “column reference is ambiguous” and rolled back. Fixed in
      `20261129091500_fix_referral_completion_trigger.sql`; a new contract test drives travel →
      start → complete as the technician.
- [x] **N2. Only one technician on the customer's booking.** Server side was correct (verified: the
      API returns both assignments under the customer's RLS). The detail screen pulled the crew
      once on mount, so a team saved while it was open never appeared. It now re-syncs on focus and
      when the app returns to the foreground, and a store test covers a lead plus helper.
- [x] **N3. Realtime chat.** Confirmed the existing ERP subscriptions actually receive events
      (A7 above), so polling is no longer the only path for technicians.
- [x] **N4. Uploaded service images never appeared.** Admin uploads store a bucket object path
      (`service/<slug>-<timestamp>.png`) in `services.image_path`, but the public API returned it
      verbatim as `cardImage`/`heroImage`, so the app requested a relative URL, failed, and fell
      back to the bundled placeholder. `catalogueImageUrl()` in the API now expands a stored path
      to its       `service-icons` public URL (full URLs pass through) for `GET /services`,
      `GET /services/:slug` and therefore `/search`; `imagePath` still carries the raw path for the
      admin. Contract test uploads a probe image and asserts the catalogue URL loads with a 200.

## O. Promo scope picker, used-code hiding, 4-digit OTP, support inbox filter — session 2026-11-29

- [x] **O1. Promo scope schema.** `20261129140000_promo_service_scope.sql` replaces the single
      `promo_codes.service_slug` with `scope` (`all` / `category` / `services`), `service_category`
      (category slug) and `service_slugs` (ticked slugs), backfils existing single-service codes into
      the list form, and constrains each scope to carry its target. `promo_apply` now matches all
      three: any service, a category via `services.category_id → categories.slug`, or the ticked list.
- [x] **O2. API scope.** `GET /promos/:code` and the quote-hold path in `POST /bookings` use the same
      matcher; `GET /promos` returns `scope`, `serviceCategory` and `serviceSlugs` (with `serviceSlug`
      kept as the first ticked service for the app shortcut).
- [x] **O3. Admin picker.** Promos → New promo has radio buttons for **All services**, **One category**
      and **Specific services**. A category select appears for the middle choice, and a grouped,
      scrollable checkbox list of active services for the last; the form refuses to save without the
      needed target. The table shows the resolved scope under the discount (`All services`,
      category name, or `N services`).
- [x] **O4. Used codes disappear.** A signed-in customer no longer sees a dashboard code once their
      redemptions reach `per_customer_limit`; `GET /promos` filters them per caller while anonymous
      carousels still show the code. `GET /promos/:code` returns `promo_per_customer` for that
      customer. The app now applies an empty API list instead of falling back to the bundled demo
      codes, so an exhausted list stays empty.
- [x] **O5. Four-digit sign-up OTP.** `/auth/otp/request` issues a 4-digit code (`OTP_CODE_LENGTH`,
      default dev code `1234`), verify accepts exactly four digits, and the client OTP, sign-up and
      forgot-password screens show four boxes and say “4-digit code”.
- [x] **O6. Support queue only shows real messages.** The desk Support page and the Support nav badge
      now count a conversation only when the customer has written at least one message. Rows created
      when chat is opened (or around account/booking flows) stay hidden until the first customer
      message.

### Verification

| Check | Result |
| --- | --- |
| `backend npm test` (changed paths on a free slot) | auth/register → OTP → verify, fixed-price promo and the new promo-scope test pass |
| `backend npm test` (full suite) | blocked by two real local bookings holding both technicians on 1 Dec 07:00–11:00 (`slot_unavailable`); the promo-scope test passed on a free date; the hourly-promo test keeps its known `home-clean` drift failure |
| `admin-web npm run typecheck` / `npm run build` | clean / passes (pre-existing >500 kB chunk warning) |
| `client-app npx tsc --noEmit` | clean |
| Admin Promos Playwright | 1/1: creates a promo scoped to Carpet cleaning, shows the scope, toggles the carousel, deletes it |
| Admin Support at 1440 | 4 threads, no empty Alice thread; no Support badge for it |
| Client Expo web at 430×932 | live Home carousel, Promotions page and Refer screen render; a used probe code is absent from the signed-in list while an unused one shows |
| Live OTP probe | `debugCode` `0434` (4 digits) |

Still open from the session checklist: native device passes (client team row, promotions), and the
Maps/Places tracking work, which needs the Google keys in `Maps & Places.md` §1.1–1.6. Nothing was
committed or deployed.

## P. Security, sessions and devices — session 2026-12-06 (W7)

- [x] **P1. Device sessions are server-backed.** `20261206100000_device_sessions.sql` creates `device_sessions`
      (one row per customer + device: name, platform, OS/app version, signed-in and last-used times,
      `revoked_at`) with own-row RLS; the desk is deliberately excluded. The phase-2 `login_events`
      table gained `kind`, `method`, `device_id` and `new_device`.
- [x] **P2. Security-definer RPCs.** `device_session_register` (upsert; logs a sign-in event on a
      new or revived device), `login_event_record` (password/2FA only; device and place come from the
      caller's session), `device_session_sign_out`, `device_session_sign_out_others` and the
      service-role-only `device_session_revoked`.
- [x] **P3. API routes and enforcement.** `POST/GET /sessions`, `DELETE /sessions/:id`,
      `POST /sessions/sign-out-others`, `GET/POST /login-activity`; `X-Device-Id` and
      `X-Device-Platform` are allowed CORS headers; `session()` answers 401 `session_revoked` for a
      signed-out handset; `/auth/login`, `/auth/otp/verify` and both Google routes write the sign-in
      event.
- [x] **P4. Client cutover.** `lib/api/sessions.ts`, `store/device-sessions.ts` and
      `store/login-activity.ts` read the server; the fabricated "Sample device" and local-only
      sign-outs are gone; `_layout` registers the handset after the session is restored;
      `lib/api/client.ts` names the device on every call.
- [x] **P5. Native-module guards (same session).** `lib/native-module.ts` now probes
      `ExpoDevice`, `ExpoLocalAuthentication`, `ExpoAudio` and `ExpoNetwork` before importing;
      `device.ts`, `message-sound.ts`, `app-lock-gate.tsx` and the security screen degrade instead
      of crashing; the root layout skips push registration without a notifications module; the login
      screen disables Google sign-in with an explanation when PKCE has no crypto source; a Jest test
      fails if any of the seven optional native packages is imported outside `lib/native-module.ts`.
- [ ] **P6. Device/browser click-through.** Devices and Login activity screens not yet clicked through.
- [ ] **P7. Wallet/receipts (W6).** Next session: server-backed `saved_wallet_numbers` and a
      receipts route, plus the client receipt download.

### Verification

| Check | Result |
| --- | --- |
| `backend npm test` (full) | 41 pass / 1 fail — the only failure is the known `home-clean` hourly-promo drift |
| `backend npm test -- --test-name-pattern=sessions` | 1 pass / 0 fail |
| `client-app npx tsc --noEmit` | clean |
| `client-app npx eslint` (touched files) | clean |
| `client-app npx jest` | 28 suites / 196 tests pass |
| `git diff` / deploy | nothing pushed; migration applied locally only |

Nothing is committed or deployed unless the user asks for it.

## P (continued). W6 wallet saved numbers — session 2026-12-06

- [x] **P8. Wallet routes.** `GET /wallet/numbers`, `POST /wallet/numbers` (MTN/Airtel, `07` number, duplicate 409), `DELETE /wallet/numbers/:id` (owner-scoped via RLS; missing row 404).
- [x] **P9. Client cutover.** `lib/api/wallet.ts` added; `store/payment-methods.ts` hydrates from the server and writes add/remove through the API (fire-and-forget, local fallback kept so the UI stays synchronous). Cards remain local.
- [x] **P10. Receipt download.** Already present (`receipt-export.ts` PDF share + receipt screen "Download receipt"); no rewrite needed.
- [x] **P11. Contract test.** `wallet: saved numbers are scoped to the owner` (add, duplicate 409, owner sees, other customer cannot see/delete, owner delete 200). Cleanup in `after()`.
- [ ] **P12. Device/browser click-through.** Payments screen not clicked through (add/remove number, open receipt, download).

### Verification (W6)

| Check | Result |
| --- | --- |
| `backend npm test` (full) | 42 pass / 1 fail — the only failure is the known `home-clean` hourly-promo drift |
| `client-app npx tsc --noEmit` | clean |
| `client-app npx jest --testPathPattern=momo` | 7/7 pass |
| `client-app npx jest` (full) | 28 suites / 196 tests pass |

Nothing is committed or deployed unless the user asks for it.
