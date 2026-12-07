# Booking, Categories & Customers — Section 1 application checklist

Source: `Booking_categories_Customers.md`, §0 (decisions) and §1 (verified findings F1–F19).

How to use: work one finding at a time. Mark status, record the repo change, and note the acceptance check before moving on. Do not start a new finding until the current one is complete and its checks pass.

---

## §0 decisions to hold

| # | Decision | How we are using it here |
|---|---|---|
| A1 | “Edit Modal for each service” = the **service** editor in `Catalogue.tsx`. Category editor keeps its normal width. | Relevant when we reach §3. Not part of §1. |
| A2 | “Technicians not already assigned to a job” = not on an overlapping job within the 30-minute turnaround (the rule `assign_booking_team` already enforces). Strict “no job at all” is optional (§5.3). | Relevant for §5. |
| A3 | “Technicians with the qualifications for that service” = has the service `required_skill_id`. Service with no required skill lists every technician. | Relevant for §5. |
| A4 | “Active chat session in support” = a `support_conversations` row that is not `resolved` and has at least one message. | Relevant for §11. |
| A5 | “Stage 6” = Payment, `book/[slug]/review.tsx` (`StepperHeader current={5}`). | Used in §1 F11 and §7. |
| A6 | Downloadable PDF = browser-generated with `jspdf`, lazy-loaded. | Relevant for §4.6. |
| A7 | “Merge the two sections” = delete the duplicated top workspace in `FormWorkspace.tsx`. One workspace, one navigator, one preview. | Relevant for §6. |
| A8 | Jobs “default to confirmed but not yet assigned” = status `Confirmed` with no lead technician. | Relevant for §5.5. |

---

## §1 findings checklist

Legend for status:
- ⬜ not started
- 🟦 in progress
- 🟩 done
- 🟥 blocked / deferred with a note

For each finding: root cause, where, fix, acceptance, and the repo change that closes it.

### F1 — PhonePreview only previews Job scope

- Where: `admin-web/src/components/forms/PhonePreview.tsx`
- What it causes: Details and Extras pages never preview while being edited.
- Fix direction: split `PhonePreview` into a shell plus per-page screens (Details, Extras, Job scope). Feed each screen from the active page.
- Acceptance: selecting Details · Pricing, Details · Extras, and any Job scope step changes the phone to that page with the stepper on the correct stage.
- Status: ✅ done — `PhonePreview` became `PhoneShell` (frame, stepper, footer) plus `DetailsScreen`, `ExtrasScreen` and `ScopeScreen`; `PreviewPane` swaps the screen for the active page and keeps the stepper on stage 1 or 2. The details screen has a preview-only Fixed/Hourly/Quote switch.

### F2 — FormWorkspace renders two workspaces

- Where: `admin-web/src/components/forms/FormWorkspace.tsx`, `workspace-grid` blocks
- What it causes: two screens, two phones.
- Fix direction: one workspace, one “active page” state, one preview pane that follows it. Remove the second `workspace-grid` and `stage-footer`.
- Acceptance: exactly one phone and one editor on screen at any time.
- Status: ✅ done — `FormWorkspace` now keeps one `active` `PageRef`, one `workspace-grid is-unified` (rail, editor, preview); `StageTabs`, the second grid and the `stage-footer` are gone. §6.2 is done too: at ≥1280px the sidebar collapses to a 72px icon rail on Booking forms, the toggle overrides it, and the preference is remembered in `localStorage` (`gabfix.sidebar`).

### F3 — Stage1Editor uses placeholder-only labels, guessed heading placeholders

- Where: `admin-web/src/components/forms/Stage1Editor.tsx`
- What it causes: fields have no real titles; heading placeholders are guesses.
- Fix direction: every input gets a visible `<label>`; heading placeholders come from a shared defaults module.
- Acceptance: every editable Stage 1 string has a label and a placeholder that matches what the customer currently sees.
- Status: ✅ done — `DetailsPageEditor`/`ExtrasPageEditor` use `DefaultableField` (visible label, default as placeholder, Reset when overridden) fed by the new shared `client-app/src/lib/stage1-defaults.ts`, which the client screens now read too. Publishing strips blank strings, including nested frequency copy.

### F4 — Admin snapshot query omits `details`, `extras`, `service_id`

- Where: `admin-web/src/lib/queries.ts` (the `booking_form_snapshots` select)
- What it causes: `buildGroups` reads `snapshot.details` and `snapshot.extras` which are always `undefined`; Stage 1 never shows in the drawer; multi-service answers are not attributed to a service.
- Fix direction: add the missing columns to the select. Regenerate admin types if needed.
- Acceptance: a booking with Stage 1 data shows Details and Extras in the drawer.
- Status: ✅ done — snapshot select reads `service_id, form_version, details, extras`; bookings add `created_at`; addresses add label/line2/lat/lng/notes; multi-service snapshots are prefixed with their service name.

### F5 — buildGroups skips unanswered questions and has nothing for Stages 3–6

- Where: `admin-web/src/lib/snapshot.ts`
- What it causes: the drawer cannot show “all questions from all stages”.
- Fix direction: show every question the customer was shown (answered or not) using `visibleFields`; build Schedule, Address, Summary, Payment rows from the data the console already loads.
- Acceptance: unanswered visible questions read “Not answered”; hidden conditional questions are absent; a two-service booking prefixes each group with its service.
- Status: ✅ done — `snapshot.ts` gained `buildDetailsGroups`, `buildExtrasGroups` and `buildScopeGroups` (using `visibleFields`); `queries.ts` builds all six `BookingStage`s and `BookingDetailsDialog` renders them with stage chips and a scrollable panel. PDF export (§4.6) is not part of this finding and was not added.

### F6 — assign RPCs raise errors with the UUID

- Where: `20261128203000_assign_booking_team.sql` and related RPCs
- What it causes: the toast shows an ID, not a name.
- Fix direction: build or use a `technician_label()` lookup in the error text; also sanitize any `technicianId` interpolations on the client.
- Acceptance: an assignment failure toast names the technician and the booking, never a UUID.
- Status: ✅ done — new migration `20261207100000_eligible_technicians.sql` adds `technician_label()` and re-issues `assign_booking_team` / `assign_technician` with name-based errors; `lib/names.ts` (`withNames`) is the client safety net in `App.tsx`.

### F7 — loadConsoleData never reads technician_skills

- Where: `admin-web/src/lib/queries.ts`, `types.ts`, `BookingDetailsDialog.tsx`
- What it causes: no qualification filter is possible today; the drawer lists every technician.
- Fix direction: add the eligibility read (database function per §10.1) and filter the picker from it.
- Acceptance: the picker for a plumbing job lists only plumbers; a technician without the required skill is absent.
- Status: ✅ done — the same migration adds `eligible_technicians(booking, strict)`; `loadEligibleTechnicians` + the drawer picker now show eligible people, pin the selected crew, search in place, and reveal hidden people with their reason.

### F8 — Bookings default to “All statuses”; date filters hard-code 2026-11-20 / 2026-11-21

- Where: `admin-web/src/pages/Bookings.tsx`
- What it causes: “Today” and “This week” are wrong on any other day.
- Fix direction: compute Today / This week from `new Date()` in the session timezone; default view to “Confirmed, needs technician” (A8).
- Acceptance: “Today” is correct on a day other than 20 Nov 2026; default view shows only Confirmed bookings with no technician.
- Status: ✅ done — `TODAY`/`addDays`/`weekBounds` drive the date filters, the default view is Confirmed + no cleaner with a “Show all bookings” empty state, the unassigned stat is all-dates, and the CSV is named with today’s date.

### F9 — “Send follow-up” only notifies, nothing is sent

- Where: `admin-web/src/pages/Customers.tsx`
- What it causes: the button makes no change.
- Fix direction: either route it through a real send path or replace it with a Start chat flow (§11). Decide which before implementing.
- Acceptance: the chosen behaviour actually reaches the customer or is clearly renamed/disabled.
- Status: ✅ done — the customer modal now has §11’s **Start chat** / **Open chat** action. `loadCustomerChat` in `lib/support.ts` reads the single conversation and its message count; Start opens an in-modal composer (first message, topic) that calls the atomic `startSupportChat` RPC, while Open chat jumps straight to the thread. `App` carries the conversation id to `SupportPage`, which refreshes the queue and selects it. Customers with no app account get a disabled button and a hint. “Send follow-up” remains a notify-only stub (Q11 leaves it as is).

### F10 — support_conversations.customer_id is unique; loadSupportQueue hides staff-started chats

- Where: `20261124120000_phase2_core.sql`, `admin-web/src/lib/support.ts`
- What it causes: a staff-started chat is invisible in Support until the customer replies.
- Fix direction: change the visibility rule to “has any message”; use an atomic start helper so a desk-started chat reuses the single row.
- Acceptance: a desk-started thread appears in the Support list even though the customer has not replied.
- Status: ✅ done — migration `20261207100100_start_support_chat.sql` adds the atomic `start_support_chat()` (reuses the single row, returns an active thread with `sent = false`) and `startSupportChat()` wraps it in `lib/support.ts`. `loadSupportQueue` now shows every conversation that has at least one message, whoever sent it. F9/§11’s Customers “Start chat” flow now uses it and the new thread opens in Support.

### F11 — review.tsx opens payment with `kind: 'balance'` for the first checkout payment

- Where: `client-app/src/app/book/[slug]/review.tsx`
- What it causes: `isBalance` true → `holdsBooking` false → `markPaymentFailed` never runs → 30-minute hold never starts; failure text says “your balance is unchanged”; `anotherMethod()` routes to `/profile/payments`.
- Fix direction: add an `origin: 'checkout'` flag (keep `kind` for the ledger) and make failure routing return to stage 6 of the same booking.
- Acceptance: declining a MoMo prompt on a new booking lands on stage 6 of that booking, with a 30-minute hold notice.
- Status: ✅ done — `payment/[id].tsx` reads `origin`, holds the booking, returns to review with `resume`/`failed`; `review.tsx` shows the hold banner and reuses the held booking on retry. Not device-tested.

### F12 — createBooking clears its idempotency key after success

- Where: `client-app/src/lib/api/bookings.ts`
- What it causes: returning to review and pressing Pay again can create a second booking.
- Fix direction: remember the pending booking on the client (id + fingerprint) and reuse it when the draft is unchanged; optionally add a server duplicate guard.
- Acceptance: pressing Pay again after a failure does not create a second booking.
- Status: ✅ done — `store/booking.ts` remembers the pending booking with a draft fingerprint (`isDuplicateBookingAttempt`/`rememberBookingAttempt`/`clearBookingAttempt`); `review.tsx` reuses the held booking on retry.

### F13 — pkce.ts imports `expo-crypto` at module scope; native-module.ts bypassed

- Where: `client-app/src/lib/pkce.ts`
- What it causes: any build without `ExpoCrypto` crashes at startup. This is the screenshot error.
- Fix direction: use `getCrypto()` from `native-module.ts` with lazy access; hide Google sign-in when crypto is unavailable.
- Acceptance: the app boots where `ExpoCrypto` is missing; the Google button is hidden; the import of `pkce.ts` does not throw.
- Status: ✅ done — `pkce.ts` goes through `getCrypto()` from `native-module.ts`; no module-scope native import remains.

### F14 — media.ts never calls `ImagePicker.getPendingResultAsync()`

- Where: `client-app/src/lib/media.ts`
- What it causes: on Android, if the process is killed while the camera is open, the photo is lost on restart.
- Fix direction: recover pending camera results after the booking draft hydrates and ingest them.
- Acceptance: after killing the app mid-capture and reopening, the photo appears attached to the resumed draft.
- Status: ✅ done — `media.ts` split out `ingestPickerAssets` + `recoverPendingCameraResult`; `scope.tsx` recovers once per mount when a draft exists. Device acceptance (kill mid-capture) still needs an Android test build.

### F15 — resume plays back the old draft; scope uses a stale cached form definition

- Where: `home.tsx`, `scope.tsx`, `store/booking.ts`
- What it causes: resumed drafts silently use old rules; removed add-on ids and the pricing snapshot stay stale.
- Fix direction: reconcile the draft with the live service on resume (prune removed options/extras, refresh pricing, drop stale answers).
- Acceptance: after editing the service in the dashboard and resuming, the app shows what changed and the draft reflects the live service.
- Status: ✅ done — `lib/draft-reconcile.ts` (`reconcileDraft`) applied in `details.tsx` with a “service was updated” notice; `scope.tsx` prunes answers when it re-stamps the definition.

### F16 — details.tsx “Next” has no disabled state; instructionsRequired is never read

- Where: `client-app/src/app/book/[slug]/details.tsx`, `form-schema.ts`
- What it causes: a required Stage 1 field cannot block Next today.
- Fix direction: validate Stage 1 in a shared module; disable Next while a required field is blank; enforce on the server too.
- Acceptance: Next is grey until required Stage 1 fields are filled; the required rule is also enforced server-side.
- Status: ✅ done — `lib/stage1-validation.ts`; `details.tsx` disables Next and shows the inline error; admin toggle reads `=== true`; `POST /bookings` returns 400 `details_required`; `review.tsx` maps it back to Details.

### F17 — client reads Stage 1 copy with `??`; blank strings show blank

- Where: `client-app/src/app/book/[slug]/details.tsx`
- What it causes: a field saved as `''` shows blank, not the default.
- Fix direction: read with a `pick()` helper that treats blank as “not set”; stop saving blanks on publish.
- Acceptance: a published form with empty strings still shows the default wording in the app.
- Status: ✅ done — `pick()` in `details.tsx` for all Stage 1 copy; `publishForm` strips blank details/extras copy before it writes a version.

### F18 — lastStepRoute() and lastStep exist but nothing routes with them

- Where: `client-app/src/store/booking.ts`
- What it causes: dead code.
- Fix direction: delete `lastStepRoute` and any unused `lastStep` wiring.
- Acceptance: no routing path depends on `lastStepRoute`; the removed code is gone.
- Status: ✅ done — removed `lastStepRoute`, `setDraftStep`, the `lastStep` draft field and its `use-draft-exit` call.

### F19 — “Booking form for” select lists every category as selectable and repeats services under “Services · <category>”

- Where: `admin-web/src/pages/Forms.tsx`
- What it causes: categories are selectable when they should only be headings.
- Fix direction: make services selectable and categories non-selectable headings; group services under their category in category display order.
- Acceptance: category headings cannot be chosen; categories with no services do not appear; services without a category appear under “Uncategorised”.
- Status: ✅ done — the Categories optgroup is gone; services are grouped by category order with an “Uncategorised” group, hidden services are marked, and the page opens on the first service.

---

## Suggested order for §1-only work

This list is for applying the §1 findings themselves, after the §0 decisions above are accepted. It is not the whole plan; §2 onward is separate.

1. Crash and money bugs first: F13, F11, F12 (client, highest impact, no dashboard dependency).
2. Then the client resume/Stage 1 correctness cluster: F15, F16, F17, F18.
3. Then the photo loss case: F14.
4. Then the admin dashboard read/preview fixes that §1 depends on: F4, F5, F1, F2, F3.
5. Then the bookings page and drawer behaviour: F8, F7, F6, F19.
6. Then support/customer behaviour: F10, F9 (decide F9’s target first).

If you want, I can turn this into a status-tracked checklist file next to `booking-implementation-progress.md` and seed the progress doc with today’s starting state.
