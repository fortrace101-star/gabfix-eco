# Booking.md Implementation Progress

**Document:** `booking.md` — Editable service summary, two-stage booking form, dynamic booking drawer  
**Last Updated:** 2026-12-06  
**Status:** Implemented (sections 1–11); open questions in §12 of `booking.md` remain product decisions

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
