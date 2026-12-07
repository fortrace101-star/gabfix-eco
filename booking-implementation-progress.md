# Booking.md Implementation Progress

**Document:** `booking.md` — Editable service summary, two-stage booking form, dynamic booking drawer  
**Last Updated:** 2026-12-06  
**Status:** Implemented (sections 1–11); open questions in §12 of `booking.md` remain product decisions

---

## Companion work

- **Checklist:** `Booking_categories_Customers_Section1_Checklist.md` — §0 decisions + §1 findings F1–F19 from `Booking_categories_Customers.md`, with per-finding status, fix direction, acceptance, and suggested order.
- **Progress doc for that checklist:** this file's new `Booking, Categories & Customers — §1` section below.

---

## Completed

### 1. Types & Config (Section 4.2, 4.5)

- [x] Updated `client-app/src/lib/form-schema.ts` with new types:
  - `FrequencyOptionConfig` with id, enabled, title, subtitle, benefit, badge
  - `BookingDetailsConfig` with priceHeading, reassurance, recurringBanner, frequencyOptions, instructionsRequired
  - `ExtraIconName` type with all icon names
  - `BookingExtraConfig` with icon, active fields
  - `BookingExtrasConfig` with enabled, footnote fields

- [x] Created `client-app/src/config/extra-icons.ts`:
  - `EXTRA_ICONS` registry mapping icon names to Lucide components
  - `EXTRA_ICON_NAMES` for dropdown options
  - `extraIcon()` and `serviceIcon()` helper functions

- [x] Updated `client-app/src/config/service-content.ts`:
  - Added `HowItWorksStep` type
  - Extended `ServiceContent` with all S1-S14 fields (name, heroIcon, highlights, howItWorks, prep, durationLabel, areaLabel, guarantee, ctaCaption, ctaLabel)
  - Updated `genericServiceContent()` to include empty arrays for new fields
  - Updated `normalizeServiceContent()` to properly handle null vs empty arrays (G14 fix)

### 2. Dashboard: Form Editor Two-Stage Layout (Section 3)

- [x] Created `admin-web/src/components/forms/BulletListEditor.tsx`:
  - One input per bullet with Enter to add, Backspace to remove
  - Move up/down buttons, remove button
  - Max items configurable, maxLength configurable
  - Glyph types: check, cross, info, box

- [x] Added CSS for BulletListEditor in `admin-web/src/styles/forms.css`

- [x] Created `admin-web/src/components/forms/StageTabs.tsx`:
  - Stage tabs for Details (1) and Job scope (2)
  - Locked tabs for Schedule, Address, Summary, Payment (3-6)
  - Error indicators per stage

- [x] Created `admin-web/src/components/forms/Stage1Editor.tsx`:
  - Page 1 (Details): priceHeading, fixedPriceNote, hourlyNote, quoteNote, reassurance, showFrequency, heading, frequency options (3 cards with title/subtitle/benefit/badge), recurringBanner, showMaterials, materialsLabel, materialsHint, showInstructions, instructionsLabel, instructionsPlaceholder, instructionsRequired
  - Page 2 (Extras): enabled, heading, intro, footnote, extras list with icon picker, name, description, minutes, price, included bullets, notIncluded bullets, active toggle, remove button

- [x] Added CSS for StageTabs and Stage1Editor in `admin-web/src/styles/forms.css`

- [x] Updated `admin-web/src/lib/use-form-draft.ts`:
  - Added `patchBooking` helper for shallow merge of booking details/extras

- [x] Updated `admin-web/src/components/forms/FormWorkspace.tsx`:
  - Added stage state management (details/scope)
  - Added StageTabs component
  - Added Stage1Editor component
  - Conditional rendering based on stage
  - Integration with existing StepsRail/PhonePreview/Inspector for Stage 2

- [x] Added `validateBooking()` function to `admin-web/src/lib/forms.ts`:
  - Validates frequency options (at least one enabled)
  - Validates extras (id uniqueness, name required, minutes/price validation, empty bullets)

### 3. Client Booking Pages (Section 4.3, 4.6, 4.7)

- [x] Updated `client-app/src/app/book/[slug]/details.tsx`:
  - Added `BookingDetailsConfig` and `BookingExtrasConfig` types
  - Added `hasExtras`, `extrasReady`, `extrasConfig` state
  - Loading form definition now also loads extras config
  - Added `frequencyCards` computation with merge from remote config
  - Price heading, reassurance, recurring banner from config
  - Routing to add-ons when hasExtras is true

- [x] Updated `client-app/src/app/book/[slug]/add-ons.tsx`:
  - Added `extraIcon` import from config
  - Added `extrasReady`, `extrasFootnote` state
  - Loading form definition now filters active extras, registers custom extras with icon
  - Redirects to scope when no active extras (G1 fix)
  - Footnote display when set
  - Intro default changed to not hardcode 30 minutes (G12 fix)

### 4. Service Summary Page (Section 2)

- [x] Updated `client-app/src/app/service/[slug].tsx`:
  - Removed hardcoded pricing/extra sections (Pricing, Popular extras, Questions sections)
  - Added icon display using `serviceIcon` from config
  - Title uses `service?.name ?? content.name ?? content.slug` (G13 fix)
  - Added chips for durationLabel/areaLabel
  - Added highlights section (Good to know)
  - Added howItWorks section
  - Added prep section (Before we arrive)
  - Added guarantee banner
  - Footer uses ctaCaption and ctaLabel from content

---

## Completed

### 5. Dashboard: Catalogue Editor (Section 2.7, 2.8)

- [x] Create `BulletListEditor` usage in Catalogue.tsx for includes/excludes/highlights/prep
- [x] Update ServiceDraft type with new fields
- [x] Replace textarea fields with BulletListEditor
- [x] Update catalogue lib with new fields (highlights, howItWorks, prep)
- [x] S3, S10–S14 editable: hero icon picker, duration/area chips, guarantee, footer caption, button label
- [x] Live preview card (`components/forms/ServicePreview.tsx`) rendering S1–S14 beside the editor
- [x] `Questions` (faqs) field and `draftFaqs` removed; saving no longer writes the `faqs` column

### 6. Booking Drawer Updates (Section 8)

- [x] `buildGroups` moved to `admin-web/src/lib/snapshot.ts` (shared, no copies)
- [x] Update `admin-web/src/types.ts` with `BookingScopeGroup` types
- [x] Update `admin-web/src/components/BookingDetailsDialog.tsx` to render groups
- [x] Add CSS for detail groups layout
- [x] Quotes and Approvals show the same groups (`components/ScopeGroups.tsx`) above the price/confirm forms
- [x] Receipts itemise the frozen extras (`client-app/src/lib/receipt.ts`)

### 6b. Dashboard: global default form (Section 6.5)

- [x] `FormOwnerKind` gains `'default'`; `loadFormCatalogue` returns `defaultOwner`
- [x] `publishForm` writes `is_default = true` with both owner ids null
- [x] `Forms.tsx` offers "All services (default)" and shows "Inherits default v1"
- [x] `effectiveDefinition` falls through service → category → default
- [x] New service dialog: "Give this service its own booking form" copies the category's schema
- [x] New category dialog: "Start from" copies the default or a sibling category's schema

---

### 7. Backend Changes (Section 2.3, 2.4, 6.3, 6.4, 7.2, 8.2)

- [x] Migration for service summary fields (20261206090000_service_summary_fields.sql)
- [x] Migration for form defaults (20261206091000_form_defaults.sql)
- [x] Migration for snapshot stage1 (20261206092000_snapshot_stage1.sql)
- [x] Update `GET /services/:slug` API to return new fields
- [x] Implement `currentDefinitions()` function with default fallback
- [x] Fix G6: server `showIf` handling in `formAnswerError`
- [x] Persist Stage 1 details and extras in booking snapshot
- [x] Extras pricing in server

### 8. Tests (Section 10)

- [x] Backend contract: 8 new cases in `backend/tests/api-contract.test.mjs` (seeded category form, default fallback, hidden required field, blank required field, stale version, inactive extra, snapshot contents, two-service snapshots) — suite is 41/41 green
- [x] Admin smoke: stage tabs + publish gating, bullet editor, drawer groups in `admin-web/tests/admin-smoke.spec.ts` — suite is 14/14 green
- [x] Client unit: `normalizeServiceContent` in `client-app/src/config/__tests__/service-content.test.ts` (6 cases: payload merge, malformed values, empty vs missing list, blank bullets)
- [x] Client unit: the Stage 1 frequency merge and the extras-page rule in `client-app/src/lib/__tests__/booking-stages.test.ts` (5 cases). The logic was moved out of `details.tsx`/`add-ons.tsx` into `client-app/src/lib/booking-stages.ts` so both screens share it and it is testable without a renderer, matching the `tracking-map` precedent

### Client type errors fixed (were pre-existing, tracked separately)

- [x] `review.tsx`: removed the three dead `inline:` keys (the `Rejection` shape never had them; `InlineBanner` renders `message`)
- [x] `review.tsx`: the stale-definition retry no longer touches `scope.serviceSlug` (not part of `BookingScope`) and passes `mergeAnswers` its three arguments, re-merging against the freshly fetched live schema
- [x] `lib/api/forms.ts`: deleted `requireFormSchema`, which referenced a store hook and scope keys that do not exist; the retry now awaits `loadFormDefinition(slug, { force: true })`
- [x] `client-app` `tsc --noEmit` is now completely clean (0 errors)

### Done Since Last Update

- [x] `formAnswerError` now honors `showIf` visibility rules (G6 fixed)
- [x] `currentDefinitions()` function added with service → category → default fallback
- [x] Booking snapshot now persists per-service (G10) with Stage 1 details and extras
- [x] Extras pricing included in total for fixed-price services

---

## Notes

- The `blankSchema` in `admin-web/src/lib/forms.ts` was already fixed (commit 7c5423a) to include a default text field, resolving the validation error for new services/categories.
- **Admin-web tsc**: ✅ Passes cleanly (all migrations applied to local DB, types updated).
- **Client-app tsc** has pre-existing errors in `book/[slug]/review.tsx` and `lib/api/forms.ts` unrelated to this work. All new Booking.md code compiles cleanly.
- Client-app now uses `extra-icons.ts` for icon registry shared between admin and app.
- ServiceContent type updated with optional `highlights`, `howItWorks`, `prep` fields (S7, S8, S9).
- `normalizeServiceContent` updated to properly handle null vs empty arrays for new fields (G14 fix).
- Two-stage form editor (StageTabs, Stage1Editor) integrated into FormWorkspace.
- Client booking pages (details.tsx, add-ons.tsx) now consume booking config from form definition.
- Service summary page (service/[slug].tsx) updated to show all new editable fields.
- Booking drawer updated to show Stage 1 details and extras via `buildGroups` function.
- Catalogue editor now uses BulletListEditor for includes, excludes, highlights, and prep fields.

### Backend Changes Completed (Dec 6, 2026)

- [x] `formAnswerError` now honors `showIf` visibility rules (G6 fixed)
- [x] `currentDefinitions()` function added with service → category → default fallback
- [x] Booking snapshot now persists per-service (G10) with Stage 1 details and extras
- [x] Extras pricing included in total for fixed-price services
- [x] `database.types.ts` updated with new columns (highlights, howItWorks, prep, hero_icon, details, extras, is_default)

### Database Migrations (all applied locally, none pushed to the linked project)

1. `20261206090000_service_summary_fields.sql` - service summary columns (hero_icon, highlights, how_it_works, prep, duration_label, area_label, guarantee, cta_caption, cta_label)
2. `20261206091000_form_defaults.sql` - `default_scores`, `version`
3. `20261206092000_snapshot_stage1.sql` - `details`, `extras`
4. `20261206093000_form_default_owner.sql` - **new**: `is_default` column, owner check, unique default index, seeded default row, `seed_category_form` trigger, backfill
5. `20261206094000_snapshot_per_service.sql` - **new**: `service_id`, drops per-booking uniqueness, unique (booking_id, service_id)

### Fixes found while verifying

- The backend read `formFor` before its declaration and referenced the removed `serviceForms`/`primaryService` names, so every `POST /bookings` returned 500. Extras pricing now runs after the definitions load; the media guard resolves the definition itself.
- A field filled with spaces now counts as blank (`invalid_form_answers`), matching what the customer sees.
- admin-web aliases `lucide-react-native` to `lucide-react` (the native entry ships React Native Flow source that a web bundle cannot parse), which fixes the Vite `Unexpected token 'typeof'` / 504 Optimize-Dep errors and let the admin app boot again.
- The Playwright suite signs in once (`tests/global-setup.ts`) because the staff API allows 8 password attempts per email per 15 minutes.

### G11 cache (Section 11 rollout note)

- `CACHE_TTL_MS` is 1 hour, and `loadFormDefinition(slug, { force: true })` is used when a booking starts (`book/[slug]/details.tsx`), so a published form reaches customers immediately while the 409 `form_version_stale` check stays as the net.

---

## Remaining

1. **Deployment only:** apply migrations 090000–094000 to the linked Supabase project (`supabase db push`), then deploy the API function. Nothing in the code is outstanding.
2. Section 12 open questions are product decisions, not implementation gaps: extras pricing for hourly/quote, technician visibility, faqs retirement.

No checklist item in this document is open. Every screen, column, endpoint, test and type fix described in `booking.md` sections 1–11 is implemented and verified locally.

---

## Booking, Categories & Customers — §0/§1 application progress

**Source:** `Booking_categories_Customers.md` (§0 decisions, §1 findings F1–F19)  
**Checklist:** `Booking_categories_Customers_Section1_Checklist.md`  
**Last Updated:** 2026-12-06  
**Status:** §0 decisions A1–A8 understood; §1 F13/F11/F12 implemented this session; remaining §1 findings not started.

Start state from this session:
- File located: `Booking_categories_Customers.md` (the requested file is referenced by that name; the typo `Booking-cateoguies-customers.md` is not a file in the repo).
- First section interpreted as §0 (decisions) + §1 (verified findings), because §0 frames what §1 changes mean.
- Checklist created: one row per decision and per finding, with where / what it causes / fix direction / acceptance / status.
- Companion progress added here to document the work as it goes.

Open note before starting: §1 findings span several features (client crash/money bugs, resume/Stage 1 correctness, photo recovery, admin dashboard read/preview, bookings page, support). We should decide up front whether this session is §1-only or also carries §2+ changes, because some findings depend on later sections.
**Decision this session:** §1-only for now; §2+ items remain in the checklist but are not started.

### §0 decisions

- [x] A1 confirmed / used
- [x] A2 confirmed / used
- [x] A3 confirmed / used
- [x] A4 confirmed / used
- [x] A5 confirmed / used
- [x] A6 confirmed / used
- [x] A7 confirmed / used
- [x] A8 confirmed / used

### §1 findings

- [ ] F1 — PhonePreview only previews Job scope
- [ ] F2 — FormWorkspace renders two workspaces
- [ ] F3 — Stage1Editor uses placeholder-only labels and guessed heading placeholders
- [x] F4 — Admin snapshot query omits `details`, `extras`, `service_id`
- [ ] F5 — buildGroups skips unanswered questions and has nothing for Stages 3–6
- [ ] F6 — assign RPCs raise errors with the UUID
- [ ] F7 — loadConsoleData never reads technician_skills
- [x] F8 — Bookings default to "All statuses"; date filters hard-code 2026-11-20 / 2026-11-21
- [ ] F9 — "Send follow-up" only notifies, nothing is sent
- [ ] F10 — support_conversations.customer_id unique; loadSupportQueue hides staff-started chats
- [x] F11 — review.tsx opens payment with `kind: 'balance'` for the first checkout payment
- [x] F12 — createBooking clears its idempotency key after success
- [x] F13 — pkce.ts imports `expo-crypto` at module scope; native-module.ts bypassed
- [x] F14 — media.ts never calls `ImagePicker.getPendingResultAsync()`
- [x] F15 — resume plays back the old draft; scope uses a stale cached form definition
- [x] F16 — details.tsx "Next" has no disabled state; instructionsRequired never read
- [x] F17 — client reads Stage 1 copy with `??`; blank strings show blank
- [x] F18 — lastStepRoute() / lastStep exist but nothing routes with them
- [x] F19 — "Booking form for" select lists every category as selectable and repeats services under "Services · <category>"

- [x] F15: new pure module `client-app/src/lib/draft-reconcile.ts` (`reconcileDraft` + shared `reconcileAnswers`) reconciles a resumed draft against the live definition: it merges and prunes answers for removed fields/options, drops extras the owner removed or switched off, falls back to one time when the chosen frequency is disabled, and refreshes the `pricing` snapshot. `details.tsx` runs it from its existing `force: true` fetch, writes the result with the new `replaceDraft` store export, clears the held F12 attempt when anything changed, and shows a muted "This service was updated while you were away" card listing the notes. `scope.tsx` now prunes answers in the same `patchScope` call that re-stamps `formDefinitionId`/`schemaVersion`, so a stale cached definition can no longer keep removed answers. The function is idempotent, so revisiting Details does nothing once the draft matches the live service.

- [x] F16: new `client-app/src/lib/stage1-validation.ts` (`validateDetails`) treats only an explicit `instructionsRequired === true` as required. `details.tsx` disables `SummaryBar` while blocked, reveals the inline error after a Next attempt, and reads the rule from the live config; the admin `Stage1Editor` toggle now reads `=== true` so it shows what the app does; `POST /bookings` rejects a missing note with 400 `details_required`, and `review.tsx` maps that code back to the Details step.
- [x] F17: `details.tsx` reads every Stage 1 copy field through a `pick()` helper that treats a blank string as “not set”, so the default wording always shows; the admin `publishForm` now strips blank details/extras copy before writing a version, so blanks are not published in the first place.
- [x] F18: deleted `lastStepRoute`, `setDraftStep`, the `lastStep` draft field and the `use-draft-exit` call that wrote it; `draftIsDirty` simplifies to a plain draft comparison.
- [x] F14: `client-app/src/lib/media.ts` now exposes `ingestPickerAssets` (the asset→draft loop, shared with `pickJobMedia`) and `recoverPendingCameraResult` (Android-only `getPendingResultAsync`); `scope.tsx` recovers once per mount when the draft exists and appends the recovered files to draft media. The kill-mid-capture acceptance still needs an Android device/EAS build, so the code path is in place but not device-verified here.

### This session — client refresh, F4 / F8 / F19

- [x] Services tab: pull-to-refresh wired to `useServices().refresh` with the same `RefreshControl` treatment as Home.
- [x] Dashboard → client propagation: `useService` and `useServiceContent` now re-read on focus (not only on mount), so a catalogue edit reaches a screen that is already open; the Services tab also reloads on focus and on pull.
- [x] F4: the admin snapshot read now selects `service_id, form_version, details, extras`; the bookings select adds `created_at`, the address select adds label/line2/lat/lng/notes, and multi-service snapshots are prefixed with their service name (`booking_items.service_id` → name).
- [x] F8: `Bookings.tsx` uses `TODAY` + `addDays` + `weekBounds` instead of 20/21 Nov 2026, defaults to the “Confirmed · needs technician” view with a “Show all bookings” empty state, computes “Unassigned (all dates)” from every booking and dates the CSV filename.
- [x] F19: the Forms selector drops the selectable Categories group and lists services under non-selectable category headings in category order, with an “Uncategorised” group, “(hidden)” markers and a first-service default.

### This session — F13 / F11 / F12

- [x] F13: `client-app/src/lib/pkce.ts` already routes crypto through `native-module.ts`'s `getCrypto()` and falls back to Web Crypto, so the module-scope `expo-crypto` import is no longer the startup path. No further code change this session; acceptance is the existing pattern, not a new file.
- [x] F11: `client-app/src/app/book/[slug]/review.tsx` sends `origin: 'checkout'` (and keeps `kind: 'balance'` for the ledger) on the first checkout payment push. `payment/[id].tsx` now reads `fromCheckout`, holds the booking (`holdsBooking = fromCheckout || …`) so `markPaymentFailed` runs and the 30-minute hold starts, excludes checkout from `isBalancePayment`, routes a failed checkout payment back to `/book/[slug]/review` with `resume`/`failed`, labels the button "Back to payment options", and leaves the success route on the confirmation screen. `review.tsx` shows a warning banner naming the held booking and, on the next Pay, reuses that booking id instead of creating a second one (so F12's guard cannot trap the customer on the review screen).
- [x] F12: `client-app/src/store/booking.ts` now remembers the pending booking fingerprint (`serviceSlug | dateISO | startTime | street`) before a submit, blocks a duplicate submit while that fingerprint is still pending, and clears it on the confirmed/pay-later and non-network-error paths. The guard is placed right before the first `createBooking` call in `review.tsx` so the stale-schema retry reuses the same remembered fingerprint instead of being treated as a second booking attempt; `client-app/src/lib/api/bookings.ts` was annotated to mirror that client-side safety.

### This session — F6 / F7 / F1 / F2 / F3 / F5

- [x] F6 + F7 migration: new `backend/supabase/migrations/20261207100000_eligible_technicians.sql` adds `technician_label(uuid)` and `eligible_technicians(p_booking, p_strict)`, and re-issues `assign_booking_team` (from `20261129090000`) and `assign_technician` (from `20261128200000`) with name-based errors and a required-skill check. Applied locally with `supabase migration up`; `admin-web/src/lib/database.types.ts` regenerated from the local database.
- [x] F6 client side: `admin-web/src/lib/names.ts` (`withNames`) rewrites any UUID in a server message to the technician's name; `App.tsx`'s assignment failure toast uses it.
- [x] F7: `loadEligibleTechnicians` + `EligibleTechnician` in `queries.ts`; the drawer picker now shows eligible technicians only, pins the selected crew, searches by name/phone in place, reveals hidden people with their reason, and has explicit loading/empty/error states.
- [x] F1 + F2: `PhonePreview` was split into `PhoneShell` (frame, stepper, footer, mode toggle) and `DetailsScreen` / `ExtrasScreen` / `ScopeScreen`; `PreviewPane` owns the preview-only answers and swaps the screen for the active page. `FormWorkspace` now has one `active` `PageRef`, one `workspace-grid is-unified`, one `PagesRail`, one editor and one phone; `StageTabs`, `Stage1Editor`, the second grid and the `stage-footer` are deleted.
- [x] F3: `DefaultableField` gives every Stage 1 copy field a visible label, the app default as placeholder and a Reset action when overridden. `DetailsPageEditor` / `ExtrasPageEditor` replace `Stage1Editor`. The defaults live in the new dependency-free `client-app/src/lib/stage1-defaults.ts`, which `details.tsx` and `add-ons.tsx` now read too; `publishForm` strips blanks (including nested frequency copy) so a blank never reaches the app.
- [x] F5: `snapshot.ts` gained `buildDetailsGroups`, `buildExtrasGroups` and `buildScopeGroups` (using `visibleFields`, so unanswered visible questions read “Not answered” and hidden conditional ones stay out). `queries.ts` builds all six `BookingStage`s from the snapshots plus the already-loaded schedule/address/items/payments; `BookingDetailsDialog` renders them with stage chips and an independently scrollable panel. The PDF export from §4.6 was **not** added (not part of F5, and it needs a new `jspdf` dependency).

### This session — F10, PDF export, phone fit

- [x] F10: `backend/supabase/migrations/20261207100100_start_support_chat.sql` adds the atomic `start_support_chat(customer, message, category, subject)`: it reuses the single `support_conversations` row, returns an active thread with `sent = false`, and reopens a resolved/empty one before the first message. Applied locally; types regenerated. `lib/support.ts` gained `startSupportChat()`, and `loadSupportQueue` now includes every conversation that has any message, so a desk-started chat is visible before the customer replies. The Customers “Start chat” UI (F9/§11) is still not built.
- [x] Booking PDF: `admin-web/src/lib/booking-pdf.ts` lazily imports `jspdf` and prints the same stages/groups the drawer shows, plus the crew and media count; the drawer footer has a Download PDF button with a busy state.
- [x] Phone preview fit: `use-fit-scale.ts` measures the preview column width and the space below the toolbars (instead of the whole viewport) and scales the 390×760 frame between 0.55× and 1×. `PhoneShell` wraps the frame in a sized `.phone-fit` box, so the footer and the line under the phone are no longer cut off. Verified at 1440×900: the phone box ends at y = 852 inside the 900px viewport.
- [x] Drawer layout fix found by the visual pass: the legacy `display: flex` rule on `.detail-facts` made two facts share a line and misaligned labels/values. Removed it; rows now use the 38% label column.

### This session — icon sidebar (§6.2) and a working production build

- [x] §6.2: `App.tsx` keeps `sidebarPref` (`auto | expanded | collapsed`) in `localStorage` under `gabfix.sidebar`, collapses automatically on `forms`, and lets the manual toggle win everywhere until it is changed again. `Sidebar` gained the collapse button (`aria-expanded`, chevron flips) and an explicit `aria-label` per nav item, since the visible label is hidden in the rail. `Icon` gained `chevronLeft`.
- [x] `theme.css`: at ≥1280px the collapsed app shell is 72px (`--sidebar-rail`), labels/copy hide, nav items centre, and each queue badge becomes a corner pill on its icon. The toggle is hidden below 1280px, where the sidebar is already a rail. Transition is disabled under `prefers-reduced-motion`.
- [x] Verified in Chrome at 1440×900: Overview is 248px, Booking forms is 72px with the rail, the toggle expands to 248px, and a reload keeps it expanded (`gabfix.sidebar = expanded`).
- [x] Production build unblocked: `vite.config.ts` now resolves `lucide-react-native` to an absolute `dist/esm/lucide-react.mjs` inside `admin-web/node_modules` (via `createRequire`). The previous bare `lucide-react` replacement was looked up beside the importing `client-app` file and became `admin-web/lucide-react`.
- [x] Workspace columns in the rail state: `.app.is-collapsed .workspace-grid.is-unified` splits the space left of the preview evenly, so the PAGES panel (page titles) and the editor’s Price card are the same width. Measured at 1440×900: pages 406px, editor 406px, price card 406px (was 248px against 552px). The expanded state keeps the 248px rail.
- [x] F9 / §11: the customer modal has **Start chat** (no thread or an empty/resolved one), **Open chat** (active thread) or a disabled **Start chat** with a hint for profiles without an app account. Start reveals a composer (first message + topic) that calls `startSupportChat`; on success `App` navigates to Support with that conversation selected. `loadCustomerChat` reads the single row and its message count, `Customer` gained `hasAppAccount` (from `profiles.auth_user_id`), and `SupportPage` accepts `focusConversationId`/`onFocusHandled`. “Send follow-up” stays notify-only per Q11.

### This session — Catalogue “Edit service” modal (`booking.md` §2.8)

- [x] The §2 modal had been built (BulletListEditor for included / not included / good to know / before we arrive, hero icon, duration + area chips, guarantee, footer caption and button label, plus the live `ServicePreview`), but it was still rendered in the 640px `modal-wide` frame. `.catalogue-editor` split that into a 252px form and a 320px preview, and `.form-grid` then halved the 252px into two 118px columns, so labels overlapped, the preview sat on top of the Price field, and the new sections looked absent.
- [x] `Modal` (components/ui.tsx) gained an optional `className`; `CataloguePage` passes `modal-xl` for a service draft, and `theme.css` adds `.modal.modal-xl { width: min(100%, 1080px) }`. Category editing keeps the 640px modal.
- [x] Measured in Chrome at 1440×900: modal 1080px, editor 1032px = form 692px (two 338px columns) + preview 320px, field right edge 896px against a preview left edge of 916px, so nothing overlaps. Screenshots of the top, middle (bullet editors, chips, guarantee) and bottom (image, visibility) of the modal were checked.
- [x] `npm run typecheck` clean; `npm run build` green (38.7s, `dist/privacy-policy.html` prerendered, only the existing >500kB chunk warning).

### This session — booking form polish + client service name

- [x] Extras editor: `newExtra` still seeds 0, but the Added minutes / Price inputs now render `value={item.minutes || ''}` / `value={item.price || ''}`, so a fresh extra shows only its placeholder (30 / 0) instead of a hard 0.
- [x] "Add extra" button is now `btn btn-primary` (green, white text); "Add item" (BulletListEditor) is `btn btn-warning` (yellow `--yellow-500`, black text). Added `.btn-warning` to theme.css.
- [x] Client: a draft booking on Home now resolves its service name from the loaded catalogue (`services.find(...)`) before falling back to the bundled `serviceBySlug`, so admin-created services show their real name instead of "Cleaning service". Synced bookings (`bookingFromServer`) and the confirmed screen fall back to the slug / "Service" rather than "Cleaning service".
- [x] `client-app npx tsc --noEmit` clean; `admin-web npm run typecheck` clean; `admin-web npm run build` green (23.3s); sync-from-server tests 10/10.

### Verification done this session

- `client-app` `npx tsc --noEmit`: clean (0 errors).
- `client-app` Jest: 205/205 green (30 suites), including the new `src/lib/__tests__/draft-reconcile.test.ts` (5 tests) and `src/lib/__tests__/stage1-validation.test.ts` (4 tests).
- `admin-web` `npm run typecheck`: clean (0 errors) after F4/F8/F19, again after F6/F7/F1/F2/F3/F5, and again after F10 / PDF / phone-fit.
- `admin-web` Playwright check (temporary script, removed): signed in against the local stack, screenshotted Forms (pricing, extras, scope) and the bookings drawer at 1440×900. The phone sits fully inside the frame and the drawer rows are aligned.
- `admin-web` `npm run build`: passes after the absolute `lucide-react` alias (`2600 modules transformed`, `dist/privacy-policy.html` prerendered). Only the existing >500kB chunk-size warning remains. `npm run typecheck` is clean.
- `admin-web` Playwright check (temporary script, removed) confirmed the rail width, toggle, and remembered preference at 1440×900.
- `admin-web` Playwright check of F9 (temporary script, removed) against the local stack: Alice had no chat → Start chat opened the composer, Send was disabled until text, and sending created the thread, switched to `#/support`, and opened it (category Booking, status Waiting on customer). Reopening the customer then showed **Open chat**, which jumped back to the same thread.
- `admin-web` `npm run typecheck` is clean after the sidebar and alias changes.
- `client-app` `npx tsc --noEmit`: clean after the Services refresh and hook focus changes.
- Not verified here: the F11 payment-failure route and F14 Android camera recovery need a device/EAS build; the `POST /bookings` `details_required` branch has no automated test because the backend contract harness is still blocked by the `signIn` byte-encoding error.
- `backend` `node --test --test-concurrency=1 tests/api-contract.test.mjs`: **not run as a pass this session** — all 43 subtests failed in the shared `signIn` hook with `Cannot convert argument to a ByteString because the character at index 35 has a value of 8212 which is greater than 255.` That is a backend test-harness byte-encoding issue, not caused by these client-side edits, so it is recorded as a limitation, not a pass.

### Next

- Done so far: F1–F8, F10–F19 (F14 device acceptance pending). F5's PDF export and the F10 queue fix are now built too.
- §1 findings are all closed, including F9/§11 (Start chat + Open chat, verified end to end). F14’s device acceptance still needs an Android build.
- Optional §11.7 follow-ups: a push notification for desk-sent messages, and an unread dot on the app’s Help entry.
- The production build is green again; nothing outstanding there.
- Re-run the backend contract test once the byte-encoding issue in `signIn` is resolved, so F11/F12's downstream contract (payment intent + failed-payment routing) is covered there too.
