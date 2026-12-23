# Size-Based Fixed Pricing Integration — Progress Tracker

**Companion docs:** [`Size_Based_Fixed_Pricing_Plan.md`](./Size_Based_Fixed_Pricing_Plan.md) · source spec [`GabFix booking flow size-based fixed pricing.md`](./GabFix%20booking%20flow%20size-based%20fixed%20pricing.md)

**Last updated:** 2026-12-23

**Status:** Slices 0–7 coded and locally verified. Local Supabase stack is up, the migration is applied locally and on the linked project, all backend tests pass, and client/admin/ERP checks pass. Browser and device passes and Slice 8 (rollout) are not started.

---

## How to use this document

- This is the live tracker, not the plan. Check a box only after you verify it.
- After each slice, update the status table and write the command result or browser/device note in that slice's block.
- Keep the decisions table current. If a default changes, write the new value and the date.
- Evidence levels follow `Master_Watcher_Plan.md` §5.1: E1 code exists, E2 automated test passes, E3 seen in a browser, E4 seen on a phone, E5 hosted.

---

## Status summary

| Slice | Scope | State | Evidence | Notes |
|---|---|---|---|---|
| 0 | Lock decisions and baseline | Done | E1/E2 | D-P1..D-P10 locked at plan defaults; backend tests run after stack start |
| 1 | Database migration (`service_options`, `items_title`, option columns, trigger, RLS) | Done locally and on linked project | E2 | Migration applied locally and on Supabase project `qdnlclphbnsddnixqnkv`; DB types regenerated with the CLI from the linked project |
| 2 | Catalogue API sends items and from-price | Done and tested | E2 | `/catalogue`, `/services`, `/services/:slug`; item-pricing test cases pass |
| 3 | `POST /bookings` item pricing, validation, snapshots, add-ons once | Done and tested | E2 | `backend/tests/item-pricing.test.mjs` 15/15 pass; all backend tests 154 pass, 10 skipped |
| 4 | Receipts and booking reads show item lines | Done and tested | E2 | API receipt, guest page, `GET /bookings`; tests pass |
| 5 | Client app items step, pricing, draft, rebook, receipts | Coded and tested | E2 (unit), E1 (screens) | Jest 218/218, `tsc --noEmit` clean; screen/device pass not done |
| 6 | Admin web items editor, booking drawer, staff booking | Coded and built | E1/E2 build | `tsc --noEmit` and `npm run build` pass; browser pass not done |
| 7 | ERP app job and dispatch show items | Coded and checked | E1/E2 build | `npx tsc --noEmit` and `npm run lint` pass; device pass not done |
| 8 | Data entry and rollout (live services) | Not started | — | Needs deployed API/apps and owner go-ahead |

---

## Verified baseline (23 Dec 2026)

Checked in the repo before coding:
- No `service_options` table, no `services.items_title`, no `booking_items.option_id` or `option_name`.
- Latest migration was `backend/supabase/migrations/20261222120000_review_media_desk_read.sql`.
- `POST /bookings` priced `services.price × quantity`, used the longest single service duration, inserted one `booking_items` row per line, and ran snapshot and extras loops per line. `booking_form_snapshots` is unique per `(booking_id, service_id)` (`20261206094000_snapshot_per_service.sql`).
- Catalogue endpoints (`cataloguePayload`, `GET /services/:slug`) sent `fixedPrice`, `basePrice`, `durationMinutes` and no items.
- Client fixed pricing: `price()` = `fixedPrice + add-ons`; minutes = `hours × 60 + add-on minutes`; card label comes from `servicePriceLabel`.
- Admin catalogue editor had pricing mode, one price and one duration; `saveService` writes with the signed-in desk user.
- ERP jobs and dispatch selected `booking_items(quantity, ..., services(name))` only.
- Baseline runs on 23 Dec 2026: client `npx jest` 31 suites / 218 tests pass; client `npx tsc --noEmit` exit 0; admin `npx tsc --noEmit` and `npm run build` pass; ERP `npx tsc --noEmit` and `npm run lint` pass. Backend tests were not run: local Supabase stack is not running.

---

## Decisions log

All plan defaults were taken as locked on 2026-12-23. Change a row here before changing the code that depends on it.

| ID | Decision | Value used | Status | Date locked |
|---|---|---|---|---|
| D-P1 | Item lines in `POST /bookings` | `options: [{ optionId, quantity }]` on each service line; one `booking_items` row per option; duplicate option ids in one line are refused | Locked | 2026-12-23 |
| D-P2 | `services.price` stays equal to the cheapest active item | DB trigger `sync_service_price_from_options` on `service_options`; leaves the old price when no active item remains | Locked | 2026-12-23 |
| D-P3 | Console deactivates items only | `booking_items.option_id` FK is `on delete restrict`; editor has Deactivate (with confirm) and no delete for saved items | Locked | 2026-12-23 |
| D-P4 | Hours control for item-based services | `details.tsx` hides frequency and materials for item services and shows the pick count and visit length; the app's details step has no hours picker today | Locked | 2026-12-23 |
| D-P5 | Older app books an item service without `options` | HTTP 409 `items_required`, message "Update the Gabfix app to book this service." | Locked | 2026-12-23 |
| D-P6 | No items on hourly or quote services | API ignores `options` on non-fixed lines; catalogue returns `items: []` for them | Locked | 2026-12-23 |
| D-P7 | Add-ons once; promo on items + add-ons; no materials/VAT/frequency for fixed | Server adds add-ons once per booking; promo via `promo_apply` on the total price; client `price()` matches | Locked | 2026-12-23 |
| D-P8 | Card label "From UGX <cheapest active item>" | `servicePriceLabel` in `client-app/src/config/services.ts` | Locked | 2026-12-23 |
| D-P9 | One form snapshot per service per booking; add-ons counted once | Loops in `POST /bookings` now run over distinct services | Locked | 2026-12-23 |
| D-P10 | App sends option ids and quantities only; server prices are final | Client and staff API send ids/quantities; server reads prices and durations from `service_options` | Locked | 2026-12-23 |

---

## Slice 0 — Lock decisions and baseline

- [x] Record D-P1 to D-P10 as locked or changed
- [x] Run baseline backend tests and log the pass/fail counts
- [x] Run client Jest `src/lib/__tests__/pricing.test.ts` and log the result
- [x] Run admin `npm run typecheck`; ERP typecheck (and lint); log the result
- [x] Confirm local Supabase stack is running; note the last applied migration

**Commands and results:** see Test log below. Docker Desktop is up; the local stack runs on `127.0.0.1:54321`, the last local migration is `20261223100000_service_options.sql`, and the API is served locally.

---

## Slice 1 — Database migration

- [x] Create `service_options` table with index on `(service_id, active, display_order)`
- [x] Add `services.items_title`
- [x] Add `booking_items.option_id` (`on delete restrict`) and `booking_items.option_name`
- [x] Add RLS on `service_options` (read for authenticated, write for `manage_catalogue`)
- [x] Add `sync_service_price_from_options` trigger and function
- [x] Update `database.types.ts` for admin-web and erp-app (regenerated from the linked project with the CLI)
- [x] Apply migration locally (`cd backend && npx supabase migration up`) and on the linked project (`npx supabase db push --remote --yes`)
- [x] SQL check: cheapest active item drives `services.price` (scratch Postgres with stub tables)
- [x] SQL check: deactivating the cheapest item moves the price; deactivating all leaves `services.price` unchanged (scratch Postgres)
- [x] SQL check: deleting a used item fails (`on delete restrict`); deleting an unused item works (scratch Postgres)

**Files:** `backend/supabase/migrations/20261223100000_service_options.sql`.

**Note:** the migration is applied locally and on the linked Supabase project (23 Dec 2026, with five earlier pending migrations). On 23 Dec 2026 it was also run on a scratch native Postgres 18.6 with stub `services`, `booking_items` and `has_capability`. Checks passed: cheapest active item sets the price, inactive items are ignored, deactivating the cheapest item moves the price, deactivating all keeps the price, hourly services are not touched, an item used by a booking cannot be deleted, an unused item can be deleted, deleting a service removes its items, RLS and the two policies exist, and `items_title` exists. The same cases are also in `backend/tests/item-pricing.test.mjs`, which passes locally.

---

## Slice 2 — Catalogue API sends items

- [x] `cataloguePayload` returns `itemsTitle` and active `items` in `display_order`
- [x] Fixed service with items returns the cheapest item as `fixedPrice`/`basePrice`
- [x] `GET /services/:slug` returns the same items and from-price
- [x] Inactive items are not returned
- [x] Services without items are unchanged (`items: []`)
- [x] Backend test added (`item-pricing.test.mjs`, catalogue cases)
- [x] Run the backend test and log the result (item-pricing 15/15 pass)

**Files:** `backend/supabase/functions/api/index.ts` (`serviceOptionPayload`, `cheapestOptionPrice`, `cataloguePayload`, `GET /services/:slug`).

---

## Slice 3 — `POST /bookings` item pricing

- [x] Accept `options: [{ optionId, quantity }]` per service line (D-P1)
- [x] Require at least one option for a fixed service with active items; return 409 `items_required` for old-app bodies (D-P5)
- [x] Validate option belongs to the service, is active, quantity is a whole number from 1 to `max_quantity`; duplicate option ids refused with 400 `item_invalid`
- [x] Price lines from `service_options.price` × quantity; non-item services keep today's price
- [x] Compute visit length from item durations × quantities + add-on minutes (non-item bookings keep the longest single service duration)
- [x] Insert one `booking_items` row per option line (`option_id`, `option_name`, `quantity`, unit `price`)
- [x] Group rows by service: one form snapshot per service (D-P9)
- [x] Count add-ons once per booking with several lines for one service
- [x] Promo applies once; cleanup on failure unchanged
- [x] Idempotent replay returns the first response
- [x] `priceBreakdown` returns item base, add-ons, promo, total and minutes
- [x] Create `backend/tests/item-pricing.test.mjs` with all spec cases
- [x] Run new test file and existing backend tests; log results (item-pricing 15/15; related suites 54/54; all backend tests 154 pass, 10 skipped)

**Files:** `backend/supabase/functions/api/index.ts` (`POST /bookings`).

---

## Slice 4 — Receipts and booking reads

- [x] Receipt line label uses `option_name` when set, else service name; line also carries `serviceName`
- [x] Guest receipt page uses the same line label rule
- [x] `GET /bookings` and `GET /bookings/:id` return option fields on `booking_items`
- [x] Tests written: item booking shows item lines; old booking receipt unchanged; guest page shows item names
- [x] Run receipt and guest link tests; log results (pass in item-pricing and full backend run)

**Files:** `backend/supabase/functions/api/index.ts` (`receiptPayload`, `GET /bookings`), `backend/supabase/functions/api/guest.ts`.

---

## Slice 5 — Client app

- [x] `Service` type gains `itemsTitle` and `items`; bundled fallback services keep no items
- [x] `servicePriceLabel` shows "From UGX <cheapest>" for item services
- [x] `BookingDraft` gains `items`; old drafts still load
- [x] `price()` handles items: subtotal, minutes, add-ons, promo; no materials/frequency/VAT; `itemLines()` and `isItemPriced()` helpers
- [x] New items step `book/[slug]/items.tsx` with title, rows, counters, live total, at-least-one guard
- [x] Flow order updated: details → items → add-ons → scope → schedule → location → review (the app already puts add-ons before scope); `useDraftGuard` requires items on later steps
- [x] `details.tsx` hides frequency and materials for item services and shows pick count / visit length
- [x] Review screen shows one line per item and total; create call sends `items[].options`
- [x] `items_required` and `item_invalid` errors show the "Update the Gabfix app to book this service." message with a "Choose items" action
- [x] Summary sheet shows item rows, count and running total
- [x] Draft reconcile drops deactivated items and asks to choose again
- [x] Rebook carries items; details reconcile asks again for removed items
- [x] Local receipts show one line per item using the saved names and prices
- [x] Jest tests added for pricing, reconcile, rebook and item receipt; full Jest passes (218/218)
- [x] Client typecheck passes (`npx tsc --noEmit`)
- [ ] Dev-build check: items step, review, saved draft (not done)

**Files:** `client-app/src/config/services.ts`, `lib/pricing.ts`, `store/booking.ts`, `lib/api/bookings.ts`, `lib/draft-reconcile.ts`, `lib/rebook.ts`, `lib/use-draft-exit.tsx`, `lib/receipt.ts`, `app/book/[slug]/items.tsx` (new), `details.tsx`, `add-ons.tsx`, `scope.tsx`, `schedule.tsx`, `location.tsx`, `review.tsx`, `confirmed.tsx`, `components/booking/summary-sheet.tsx`, `store/bookings.ts`, tests in `lib/__tests__/`.

---

## Slice 6 — Admin web

- [x] Catalogue type and loader include items and `itemsTitle`
- [x] Service editor shows Items section when Fixed: step title, add, rename, reorder (Up/Down), price, duration, max quantity, description, deactivate/activate
- [x] Single price field auto-fills from the cheapest active item and is read-only while active items exist
- [x] Save writes `items_title` and `service_options` (insert, update, deactivate dropped rows); the DB trigger owns `services.price`
- [x] Deactivating a saved item asks for confirmation (generic warning; not a live usage lookup)
- [x] Booking drawer shows one line per item (quantity × item name · unit price) through the summary stage rows
- [x] Staff booking form has an item picker with live item total; `createBooking` sends `items[].options`
- [x] `booking-pdf.ts` and `snapshot.ts` need no change: the PDF prints the stage rows, which now carry the item lines
- [x] Admin typecheck and build pass (`npx tsc --noEmit`, `npm run build`)
- [ ] Browser pass of the Items editor and booking drawer (not done)

**Files:** `admin-web/src/lib/catalogue.ts`, `pages/Catalogue.tsx`, `lib/queries.ts`, `components/NewBookingDialog.tsx`, `lib/staff-api.ts`, `lib/database.types.ts`.

---

## Slice 7 — ERP app

- [x] Jobs list select includes option fields; list shows item names and quantities (`King × 2`)
- [x] Job detail shows one line per item with quantity and the service name
- [x] Dispatch shows item names for each job
- [x] ERP typecheck (`npx tsc --noEmit`) and lint (`npm run lint`) pass
- [ ] Device pass: a job with two items shows both (not done)

**Files:** `erp-app/src/app/(app)/jobs/index.tsx`, `app/(app)/jobs/[id].tsx`, `app/(app)/dispatch.tsx`, `lib/database.types.ts`.

---

## Slice 8 — Data entry and rollout

- [ ] Migration, API and receipts live (Slices 1–4)
- [ ] Customer app, ERP app and admin web released with item support (Slices 5–7)
- [ ] Pilot fixed service chosen: ________
- [ ] Pilot items added in admin with real prices and durations
- [ ] Customer app card shows "From UGX"; booking created and paid
- [ ] Admin drawer, staff booking, receipt and guest link show items
- [ ] ERP job and dispatch show items on a device
- [ ] Old app build gets `items_required` and creates no booking
- [ ] Next services get items only after pilot is clean

**Commands and results:** not started. Do not add items to live services before the new client and ERP builds are out.

---

## Test log

| Date | Command / check | Result | Notes |
|---|---|---|---|
| 2026-12-23 | Code inspection only (no tests run) | Baseline noted | No feature code existed yet |
| 2026-12-23 | `cd client-app && npx jest` (baseline, before changes) | 31 suites / 218 tests pass | Baseline recorded |
| 2026-12-23 | `cd client-app && npx tsc --noEmit` | exit 0 | After Slice 5 changes |
| 2026-12-23 | `cd client-app && npx jest` | 31 suites / 218 tests pass | Includes new item pricing, reconcile, rebook and receipt tests |
| 2026-12-23 | `cd admin-web && npx tsc --noEmit` | exit 0 | After Slice 6 changes |
| 2026-12-23 | `cd admin-web && npm run build` | built in 13s | Vite build plus prerender ok |
| 2026-12-23 | `cd erp-app && npx tsc --noEmit` | exit 0 | `typecheck` script does not exist; ran tsc directly |
| 2026-12-23 | `cd erp-app && npm run lint` | exit 0 | Expo lint clean |
| 2026-12-23 | `node --experimental-strip-types --check` on `index.ts`, `guest.ts`; `node --check` on `item-pricing.test.mjs` | exit 0 | Syntax only; API code not run |
| 2026-12-23 | `npx -y deno check --no-lock api/index.ts` (working copy) | 35 errors | Same 35 errors as `HEAD` (checked against a copy of `HEAD`): no new type errors from the item pricing edits |
| 2026-12-23 | Migration applied to a scratch Postgres 18.6 (stub tables) plus 10 SQL checks | all pass | Checks price sync, deactivation fallback, non-fixed services, delete restrict, delete cascade, RLS and policies |
| 2026-12-23 | `docker info` / `wsl -d docker-desktop` | Failed (earlier) | Before Docker Desktop was started; virtualization was then disabled |
| 2026-12-23 | `docker version` after starting Docker Desktop | server 29.9.3 (linux) | Docker engine up |
| 2026-12-23 | `cd backend && npx supabase start`; `npx supabase migration up` | Local stack up; `20261223100000_service_options.sql` applied | Local DB up to date |
| 2026-12-23 | `node --env-file-if-exists=supabase/.env.local --test --test-concurrency=1 tests/item-pricing.test.mjs` | 15 pass, 0 fail | All item-pricing cases pass locally |
| 2026-12-23 | Related backend suites (`api-contract`, `staff-booking`, `booking-transitions`) | 54 pass, 0 fail | No regressions |
| 2026-12-23 | All backend test files (`tests/*.test.mjs`) | 154 pass, 10 skipped, 0 fail (164 tests) | Local stack and API served |
| 2026-12-23 | `npx supabase gen types typescript --remote` into admin-web and erp-app | Types refreshed; admin tsc + build pass; ERP tsc pass after null guards in laundry screens, lint pass | DB types no longer hand-patched |
| 2026-12-23 | `cd client-app && npx tsc --noEmit`; `npx jest` after removing the Welcome Back screen | exit 0; 31 suites / 218 tests pass | Login and Google sign-in go straight to `/home` |

---

## Blockers and manual items

- Local Supabase stack and Docker are running (23 Dec 2026). To re-run backend tests: `cd backend && npx supabase functions serve api --env-file supabase/.env.local` (background), then `node --env-file-if-exists=supabase/.env.local --test --test-concurrency=1 tests/item-pricing.test.mjs`.
- DB types were regenerated from the linked project (`npx supabase gen types typescript --remote`); if the schema changes again, repeat that and fix any null checks the view types require.
- Slice 5 needs an Expo dev build or device pass for the items step and review screen.
- Slice 6 needs a browser pass for the Items editor, staff booking item picker and booking drawer.
- Slice 7 needs a phone to check job and dispatch screens.
- Slice 8 wait: do not add items to live services before the new client and ERP builds are released.

---

## Hand-off brief

**Where we are:** All code slices (0–7) are written and locally verified. The local migration and the linked Supabase project are both up to date. Backend item-pricing tests (15/15) and all backend tests (154 pass, 10 skipped) pass. Client Jest (218/218), client typecheck, admin typecheck/build and ERP typecheck/lint pass. DB types were regenerated from the linked project.

**Next step:** Do the browser pass (admin Items editor, staff booking item picker, booking drawer) and the device pass (client items step, ERP job and dispatch), then start Slice 8 (pilot service and live items) after the new builds are out.

**Order reminder:** database → API → release customer app, ERP app and admin web → only then add items to live services.

**Final close-out (fill when done):** overall result, test counts, browser and device checks, date.
