# Size-Based Fixed Pricing Integration Plan

**Companion docs:** source spec [`GabFix booking flow size-based fixed pricing.md`](./GabFix%20booking%20flow%20size-based%20fixed%20pricing.md) (23 Dec 2026) · live tracker [`Size_Based_Fixed_Pricing_Progress.md`](./Size_Based_Fixed_Pricing_Progress.md)

**Purpose.** Turn the item-based fixed pricing spec into an ordered build plan for the whole stack: database, API, client app, admin web, ERP app and receipts. The spec defines the rules. This plan defines the order, the files, the tests and the release gates.

**Naming.** The spec calls this "item-based fixed pricing". This plan calls it "size-based fixed pricing" because an item is often a size (Single, Double, King). The two names mean the same thing.

---

## 1. What we build

Any fixed-price service can have a list of **priced items**. The customer picks items and quantities, and the total updates with each pick. The desk sets items up in the admin console without a code change or an app release.

**Total = Σ(item price × quantity) + add-ons − promo**

Rules from the spec (do not change them here):

| # | Rule |
|---|---|
| 1 | Items apply to **fixed** services only. |
| 2 | A fixed service with at least one active item is priced by its items. Its single service price is no longer charged. |
| 3 | Each item has its own price, duration and maximum quantity (default 10). |
| 4 | Add-ons are charged once per booking. |
| 5 | Visit length = Σ(item duration × quantity) + add-on minutes. |
| 6 | Service cards show **From UGX** and the cheapest active item. |
| 7 | A booking keeps the item names and prices it was made with. Later price changes do not touch it. |
| 8 | Items are deactivated, never deleted, once a booking has used them. |

Unchanged: hourly services, quote services, fixed services with no items, job questions, add-ons as extras, schedule, location, payment, promos and referrals.

---

## 2. Verified current state (23 Dec 2026)

Each row below was checked in the code on 23 Dec 2026. None of this feature exists yet.

| Area | What the code does today | Where | What this work needs |
|---|---|---|---|
| Database schema | `services` has `pricing_type` (`fixed`, `hourly`, `quote`), `price`, `duration_minutes`. No item table and no `items_title`. `booking_items` has `id, booking_id, service_id, quantity, price` only. `booking_form_snapshots` allows one row per booking per service (unique `(booking_id, service_id)`, `service_id` added by `20261206094000_snapshot_per_service.sql`). | `backend/supabase/migrations/20261123120000_portal_core.sql`, `20261206094000_snapshot_per_service.sql` | New `service_options` table, `services.items_title`, `booking_items.option_id` + `option_name`. |
| RLS | `services`: read for any signed-in user, write for `manage_catalogue`. `booking_items`: read via `can_view_booking`, write for `create_bookings` or desk. | `20261123120200_portal_rls.sql` | `service_options`: same split as `services`. |
| Latest migration | `20261222120000_review_media_desk_read.sql`. | `backend/supabase/migrations/` | New migration goes after it. |
| Catalogue API | `GET /catalogue` and `GET /services` share `cataloguePayload`. `GET /services/:slug` returns one service with `fixedPrice`, `basePrice`, `durationMinutes`. No items. | `backend/supabase/functions/api/index.ts` ~1093–1180, ~1399–1460 | Send `itemsTitle`, active `items`, and the from-price. |
| Create booking API | `POST /bookings` takes `items: [{ serviceId, quantity }]` or `serviceSlug`. It prices each line as `services.price × quantity`. Visit length is the longest single service duration and ignores quantity. It inserts one `booking_items` row per service line. Form snapshots and extras run in a loop over the lines. | `index.ts` ~2119–2760 | Main change: item validation, server prices, item durations, one snapshot per service, add-ons once (Slice 3). |
| Receipts | `GET /bookings/:id/receipt` (`receiptPayload`) and the guest page (`guest.ts`) map `booking_items` to lines with `services(name)` and `price × quantity`. | `index.ts` ~1858–1920, `guest.ts` ~168–200 | Use `option_name` as the line label when it is set. |
| Client pricing | `price(draft)` in `lib/pricing.ts`: fixed = `fixedPrice + add-ons`, promo on that sum; minutes = `hours × 60 + add-on minutes`. `config/services.ts` holds the bundled fallback and `servicePriceLabel`. `lib/api/discovery.ts` reads the API service shape directly. | `client-app/src/lib/pricing.ts`, `config/services.ts`, `lib/api/discovery.ts` | Items on `Service` and `BookingDraft`, item branch in `price()`, "From UGX" card label. |
| Client flow | Screens: `app/book/[slug]/details.tsx`, `scope.tsx`, `add-ons.tsx`, `schedule.tsx`, `location.tsx`, `review.tsx`, `confirmed.tsx`. Summary sheet: `components/booking/summary-sheet.tsx`. Cards: `app/(tabs)/home.tsx`, `app/(tabs)/services.tsx`, `app/search.tsx`, `app/service/[slug].tsx`. Draft: `store/booking.ts` (key `gabfix.booking.draft.v2`). Reconcile: `lib/draft-reconcile.ts`. Rebook: `lib/rebook.ts`. Create call: `lib/api/bookings.ts`. Receipts: `lib/receipt.ts`, `lib/receipt-export.ts`. | `client-app/src/` | New items step before `scope.tsx`, item totals and minutes, draft and rebook handling, one receipt line per item. |
| Admin catalogue | `Catalogue.tsx` editor has pricing mode, one price and one duration. `lib/catalogue.ts saveService` writes directly with the signed-in desk user. | `admin-web/src/pages/Catalogue.tsx`, `admin-web/src/lib/catalogue.ts` | Items editor under Fixed mode and save path. |
| Admin reads and staff | `lib/queries.ts` loads `booking_items` with `services(name)` only. `BookingDetailsDialog`, `lib/snapshot.ts` and `lib/booking-pdf.ts` show the service name only. `NewBookingDialog` + `lib/staff-api.ts createBooking` pick one service. | `admin-web/src/` | Show item lines on booking details; item picker for staff bookings. |
| ERP app | `app/(app)/jobs/index.tsx`, `jobs/[id].tsx` and `dispatch.tsx` select `booking_items(quantity, ..., services(name))`. | `erp-app/src/` | Show option name and quantity on job and dispatch screens. |
| Tests and tools | Backend: `node --test` files in `backend/tests/`. Client: Jest tests in `src/lib/__tests__/`, including `pricing.test.ts`. Admin: `npm run typecheck`, `npm run build` and Playwright smoke, no unit test runner. ERP: typecheck and lint. Local stack: `supabase functions serve api`. | repo | Add `backend/tests/item-pricing.test.mjs` and client pricing and flow tests. |

---

## 3. Decisions to lock before coding

These are the choices the spec leaves open. The default is what this plan assumes. Change a default in the progress tracker before the slice that needs it.

| ID | Decision | Default | Impact |
|---|---|---|---|
| D-P1 | Shape of item lines in `POST /bookings` | Each existing service line in `items[]` takes `options: [{ optionId, quantity }]`. A service with active items must send `options`; its line `quantity` is ignored. Each option becomes one `booking_items` row. Services without items keep the current shape. | API, client `lib/api/bookings.ts`, staff API |
| D-P2 | How `services.price` stays equal to the cheapest active item | Database trigger on `service_options` sets `services.price = MIN(price)` of active options when the service is `fixed` and has at least one active option. When no active option remains, `services.price` stays as it is. | Migration, admin editor shows the price read-only when items exist |
| D-P3 | Delete or deactivate an item | Console only deactivates. `booking_items.option_id` references `service_options(id)` with `on delete restrict`, so a used item can never be deleted. | Migration, admin editor |
| D-P4 | Hours control for an item-based service | Hide the hours picker in `details`; the visit length comes from items + add-ons. Crew size stays as it is today. | Client flow, server `scheduled_end` |
| D-P5 | Older app books a service that now has items | Refuse with HTTP 409 `items_required` and the message "Update the Gabfix app to book this service." | API, client error handling |
| D-P6 | Items on hourly or quote services | No. They stay unchanged (matches the spec default). | None |
| D-P7 | Add-ons and promo with items | Add-ons are charged once per booking, after the item subtotal. Promo discount = round((item subtotal + add-ons) × promo rate), same as current fixed logic. Fixed services keep no materials, VAT or frequency discount. | Client `price()`, server total |
| D-P8 | Card label | A fixed service with active items shows `From UGX <cheapest active item>`. All other services keep the current label. | Client `servicePriceLabel`, catalogue payload |
| D-P9 | Several lines for one service in one booking | One form snapshot per service per booking. Add-ons are counted once per booking, not once per line. | API snapshot and extras loop |
| D-P10 | Price source of truth | The app sends option IDs and quantities only. The server reads every price and duration from the database. The server total is final. | API, client review screen |

---

## 4. Work slices

Build in this order. Each slice has an exit gate. A slice is done only when its gate is met and the progress tracker has the check and the command result.

### Slice 0 — Lock decisions and baseline

**Goal:** agree on D-P1 to D-P10 and record a clean baseline.

Work:
1. Record D-P1 to D-P10 in the progress tracker (open or locked).
2. Run the baseline checks and record the output: backend tests, client Jest `pricing.test.ts`, admin `npm run typecheck`, ERP typecheck.
3. Confirm the local Supabase stack is running and note the last applied migration.

Exit gate: decisions recorded; baseline commands and results logged.

### Slice 1 — Database migration

**Goal:** add the storage for items and booking item lines. No user-visible change.

Files: new migration `backend/supabase/migrations/20261223100000_service_options.sql` (name must sort after `20261222120000_review_media_desk_read.sql`).

Work:
1. Create `public.service_options`:
   - `id uuid primary key default gen_random_uuid()`
   - `service_id uuid not null references public.services(id) on delete cascade`
   - `name text not null`
   - `description text`
   - `price numeric(10,2) not null check (price >= 0)`
   - `duration_minutes int not null check (duration_minutes > 0)`
   - `max_quantity int not null default 10 check (max_quantity > 0)`
   - `display_order int not null default 0`
   - `active boolean not null default true`
   - `created_at timestamptz not null default now()`
   - index on `(service_id, active, display_order)`.
2. Add `services.items_title text`.
3. Add `booking_items.option_id uuid references public.service_options(id) on delete restrict` and `booking_items.option_name text`.
4. RLS on `service_options`: select for authenticated users (same as `services`); insert, update and delete for `has_capability('manage_catalogue')`.
5. Add trigger `sync_service_price_from_options` (after insert, update, delete on `service_options`): when the parent service is `fixed` and has active options, set `services.price` to the minimum active option price. Keep the existing `services.price` when no active option remains. Revoke execute from public as other trigger functions do.
6. Regenerate DB types: `admin-web/src/lib/database.types.ts` and `erp-app/src/lib/database.types.ts`.
7. Apply locally: `cd backend && npx supabase migration up`.

Exit gate:
- Migration applies on the local stack with no error.
- SQL insert of two options sets `services.price` to the cheapest; deactivating the cheapest moves the price to the next active one; deactivating all leaves `services.price` unchanged.
- Deleting an option linked to a `booking_items` row fails (`restrict`).
- Existing bookings and a fixed service without items are untouched.

### Slice 2 — Catalogue API sends items

**Goal:** the app and admin can read items and the from-price.

File: `backend/supabase/functions/api/index.ts` (`cataloguePayload`, `GET /services/:slug`).

Work:
1. In `cataloguePayload`, load active `service_options` for the active services, ordered by `display_order`, then `name`.
2. For each service add:
   - `itemsTitle: row.items_title ?? undefined`
   - `items: [{ id, name, description, price, durationMinutes, maxQuantity, displayOrder }]` (active items only)
   - keep `fixedPrice` and `basePrice`. For a fixed service with active items, set `fixedPrice`/`basePrice` to the cheapest active item price so older screens stay sensible.
3. In `GET /services/:slug`, return the same `itemsTitle` and active `items`, and the same from-price rule.
4. Keep services without items identical to today.
5. Add a backend test: a fixed service with items returns the items in order and the cheapest price; an inactive item is not returned; a service without items has `items: []` and the same price as before.

Exit gate: backend test files pass (`api-contract.test.mjs` and the new item test file); response shape matches D-P1 and D-P8.

### Slice 3 — `POST /bookings` prices from items

**Goal:** the server charges items, validates them and stores one row per item line. Hourly, quote and non-item fixed bookings must behave exactly as today.

File: `backend/supabase/functions/api/index.ts` (~2119–2760, `POST /bookings`).

Work:
1. Resolve each service line to a service plus its `options: [{ optionId, quantity }]`.
2. For a fixed service with at least one active option:
   - Require at least one option (D-P5: 409 `items_required` when `options` is missing or empty).
   - Each option must belong to that service, be active, and have a whole quantity from 1 to `max_quantity`. Refuse with 400 `item_invalid` and a clear message otherwise. Merge duplicate option IDs or refuse them (pick one and test it).
   - Unit price = `service_options.price`; line total = unit price × quantity.
   - The line `quantity` from the old shape is ignored.
3. For a service without active options, keep today's behaviour: `services.price × quantity`.
4. Compute `total` = Σ(line totals) + add-ons once − promo. Keep `anyQuote` as today (hourly and quote services still need a quote). Promo validation and discount keep the current order: discount applies to the item subtotal plus add-ons.
5. Compute `minutes` = Σ(item duration × quantity across all option lines) + add-on minutes. Use it for `scheduled_end` and `priceBreakdown.minutes`. For non-item fixed bookings make sure this still matches today's duration rule.
6. Insert `booking_items` rows: one row per option line with `service_id`, `option_id`, `option_name` (name at booking time), `quantity`, `price` (unit price). Non-item lines stay one row with null option columns.
7. Fix the per-line loops (D-P9):
   - Group rows by service and insert one `booking_form_snapshots` row per service with `service_id` set. The unique index `(booking_id, service_id)` allows one snapshot per service, so several item lines of the same service must share that one snapshot. Keep the fallback snapshot for a booking with no resolved service as today.
   - Count add-ons once per booking even when several lines share a service.
   - Keep cleanup on failure (promo failure, media target failure).
8. `priceBreakdown.base` = Σ(line totals); `addOns`, `promoDiscount`, `vat: 0`, `total` as today.
9. Verify a double submit with the same `Idempotency-Key` returns the first response unchanged.

Tests: new `backend/tests/item-pricing.test.mjs`, run against the local stack. Cover every spec testing line:
- A service without items books at the same price and length as before.
- Mixed items and quantities give the right total and visit length.
- Add-ons are charged once and the promo applies once (one line and several lines for the same service).
- Refusals: no item, deactivated item, item from another service, quantity over the limit (and 0 or a fraction), old-app request without `options` for an item service.
- Changing an item price leaves an existing booking and its saved name/price unchanged.
- A staff-created booking (`customerName` + `customerPhone`) uses the same item pricing.
- Hourly and quote services are unchanged.

Exit gate: `item-pricing.test.mjs` passes; existing backend tests (staff booking, booking transitions, api contract) still pass.

### Slice 4 — Receipts and server reads show item lines

**Goal:** every server view of a booking shows items, not just the service name.

Files: `backend/supabase/functions/api/index.ts` (`receiptPayload`, `GET /bookings`, `GET /bookings/:id`), `backend/supabase/functions/api/guest.ts`.

Work:
1. `GET /bookings/:id/receipt`: each line label = `option_name ?? services.name`; unit price × quantity as today. Keep service name available to receipts (for example `serviceName: services.name`) so a receipt can show both when useful.
2. Guest page `guest.ts`: same line label rule. Check the Charges table layout (promo and adjustment rows stay before the Total).
3. `GET /bookings` and `GET /bookings/:id`: include `option_id`, `option_name`, `service_id`, `quantity`, `price` in `booking_items`.
4. Add tests: a booking with two option lines shows two receipt lines with the saved names and totals; an old booking with no option shows the service name as before.

Exit gate: backend receipt test and guest receipt test pass; old receipts are byte-for-byte unchanged in structure.

### Slice 5 — Client app booking flow

**Goal:** customers pick items and see the live total and duration.

Files: `client-app/src/config/services.ts`, `client-app/src/lib/pricing.ts`, `client-app/src/lib/booking-stages.ts`, `client-app/src/lib/draft-reconcile.ts`, `client-app/src/lib/rebook.ts`, `client-app/src/lib/api/bookings.ts`, `client-app/src/app/book/[slug]/items.tsx` (new), `details.tsx`, `review.tsx`, `scope.tsx`, `components/booking/summary-sheet.tsx`, `app/(tabs)/home.tsx`, `app/(tabs)/services.tsx`, `app/search.tsx`, `app/service/[slug].tsx`, `client-app/src/lib/receipt.ts`, `client-app/src/lib/receipt-export.ts`.

Work:
1. `Service` type: add `itemsTitle?: string` and `items?: ServiceItem[]` with `{ id, name, description?, price, durationMinutes, maxQuantity, displayOrder }`. Update `servicePriceLabel`: fixed with active items → `From UGX <cheapest>`; otherwise unchanged. Bundled fallback services keep no items until the desk adds real ones.
2. `BookingDraft`: add `items?: { optionId: string; quantity: number }[]`. Keep old drafts readable (missing field = no items chosen).
3. `price(draft)`: for a fixed service with items, base = Σ(item price × quantity), minutes = Σ(item duration × quantity) + add-on minutes, add-ons and promo per D-P7. No materials, no frequency discount, no VAT. Keep the non-item branch unchanged.
4. New items step `book/[slug]/items.tsx`:
   - Title = `itemsTitle` or a default ("Choose your items").
   - One row per active item: name, description, price, quantity counter (0 to `maxQuantity`, default 1 for the first pick or 0).
   - Running total on screen; Next is disabled until at least one item has quantity ≥ 1.
   - Save the chosen items in the draft store and continue to `scope.tsx`.
5. Flow order: for item-based fixed services, `details` → `items` → `scope` → `add-ons` → `schedule` → `location` → `review`. Update route guards so a draft without items cannot reach review. For other services keep the current order.
6. Hide the hours control for item-based services (D-P4) and show the computed visit length instead. Check `details.tsx`, `lib/booking-scope.ts` and any schedule availability call that sends duration.
7. `review.tsx`: show one line per item (name, quantity, unit price, line total), add-ons, promo and total; send `options` in `lib/api/bookings.ts` (D-P1). If the API refuses with `items_required`, show the "update the app" message.
8. `summary-sheet.tsx`: show the item count and running total.
9. `draft-reconcile.ts`: when the service items change (item removed or deactivated), drop the missing option IDs and send the customer back to the items step to choose again. Same check on resume for saved drafts.
10. `rebook.ts`: when rebooking, keep items that are still active; if any is gone, ask the customer to choose again (spec rule).
11. Local receipts `lib/receipt.ts` and `lib/receipt-export.ts`: one line per item, using the saved names and prices from the booking snapshot.

Tests:
- Extend `client-app/src/lib/__tests__/pricing.test.ts`: item totals, mixed quantities, duration with add-ons, promo, no materials/frequency, "From" label.
- Add tests for draft reconcile with removed items and for rebook validation.
- Run `npx tsc --noEmit` (or the project's typecheck script) and the Jest suite.

Exit gate: Jest passes; typecheck passes; items step, review and a saved draft work in the Expo dev build.

### Slice 6 — Admin web

**Goal:** the desk manages items on a fixed service and sees item lines on bookings and staff bookings.

Files: `admin-web/src/lib/catalogue.ts`, `admin-web/src/pages/Catalogue.tsx`, `admin-web/src/lib/queries.ts`, `admin-web/src/components/BookingDetailsDialog.tsx`, `admin-web/src/components/NewBookingDialog.tsx`, `admin-web/src/lib/staff-api.ts`, `admin-web/src/lib/snapshot.ts`, `admin-web/src/lib/booking-pdf.ts` (check).

Work:
1. `CatalogueService` type: add `itemsTitle: string | null` and `items: CatalogueItem[]` (`id, name, description, price, durationMinutes, maxQuantity, displayOrder, active`). Load items with the catalogue (`admin-web/src/lib/catalogue.ts`), sorted by `display_order`.
2. `Catalogue.tsx` service editor:
   - Under **Pricing mode = Fixed**, add an **Items** section. Fields: step title; item rows with name, optional description, price, duration (minutes), max quantity (default 10), move up/down, deactivate/activate.
   - "Add item" creates a row. Save sends `itemsTitle` and the item rows.
   - Once the service has at least one active item, the single price field is filled from the cheapest active item and is read-only (D-P2).
   - Warn before deactivating an item that is used by bookings (deactivation only, never delete — D-P3).
3. `saveService` (or a new `saveServiceItems` helper in `lib/catalogue.ts`): write `services.items_title` and upsert `service_options` rows (insert new, update changed, set `active` on deactivate). The DB trigger owns `services.price`; do not fight it in code.
4. Booking details: `lib/queries.ts` loads `booking_items` with `option_id, option_name, quantity, price, services(name)`; build item labels. `BookingDetailsDialog` shows one line per item (name or option, quantity × unit price). `lib/snapshot.ts` shows frozen extras as today; check `lib/booking-pdf.ts` and include items if it prints a charge list.
5. Staff bookings: `NewBookingDialog` shows the item picker when the chosen service has active items (title, item rows, quantity, live total) and sends `options` through `staffApi.createBooking`. The API prices it (no client-trusted prices).
6. Run `npm run typecheck` and `npm run build`. Do a browser pass of the editor and the booking drawer.

Exit gate: typecheck and build pass; in the browser the desk adds items to a fixed service, sees the auto price, deactivates one item, and sees item lines in a booking.

### Slice 7 — ERP app

**Goal:** the crew sees items and quantities on jobs and dispatch.

Files: `erp-app/src/app/(app)/jobs/index.tsx`, `erp-app/src/app/(app)/jobs/[id].tsx`, `erp-app/src/app/(app)/dispatch.tsx` (and their types).

Work:
1. Add `option_id` and `option_name` to the `booking_items` selects.
2. Job list: show item names (or service name) with quantity.
3. Job detail: one line per item with quantity and unit price (price optional if the screen hides money from technicians).
4. Dispatch: list item names for each job so the crew brings the right equipment.
5. Run typecheck and lint. Check on a phone (device pass) before saying it is done.

Exit gate: typecheck and lint pass; a job with two item lines shows both on the job detail on a phone.

### Slice 8 — Data entry and rollout

**Goal:** turn the feature on only after every app has item support.

Order (do not reorder):
1. Migration is already live (Slice 1).
2. API and receipts are live (Slices 2–4).
3. The customer app, ERP app and admin web are released with item support (Slices 5–7).
4. Only then add items to live services.

Work:
1. Pick one pilot fixed service (for example mattress cleaning). Add items with real prices and durations in the admin console.
2. Check in the customer app: card shows "From UGX", items step works, review total and duration match the server, booking is created and paid.
3. Check the admin booking drawer, the staff booking form, the receipt and the guest link page.
4. Check the ERP job and dispatch screens on a device.
5. Confirm an old app build (if any remains installed) gets the `items_required` message and does not create a wrong booking.
6. Add items to the next services only after the pilot is clean.

Rollback: deactivate the items. The service then falls back to its single `services.price` (D-P2 keeps that value unchanged when no active item remains). Existing bookings keep their saved names and prices.

---

## 5. Test matrix

| Spec requirement | Automated check | Manual check |
|---|---|---|
| Service without items books at the same price as before | `backend/tests/item-pricing.test.mjs` | One old service booking |
| Mixed items and quantities give the right total and length | same file; client `pricing.test.ts` | Customer app items step and review |
| Add-ons charged once, promo applied once | same file (one line and several lines per service) | One booking with add-on and promo |
| No item, deactivated item, other service's item, quantity over limit refused | same file | Try each case from the app or curl |
| Price change leaves old bookings and receipts unchanged | same file; receipt test | Open an old booking receipt |
| Catalogue returns items and from-price | new catalogue test in `backend/tests/` | Customer cards and admin table |
| Item editor saves and auto-fills price | none (admin has no unit runner) | Browser pass |
| ERP shows items and quantities | none | Device pass |
| Old app gets `items_required` | same file | Curl with the old body |

Commands (run from the repo root):
- Backend: `cd backend && node --env-file-if-exists=supabase/.env.local --test --test-concurrency=1 tests/item-pricing.test.mjs` (add other files as needed).
- Client: `cd client-app && npx jest src/lib/__tests__/pricing.test.ts` (and the new tests).
- Admin: `cd admin-web && npm run typecheck && npm run build`.
- ERP: `cd erp-app && npm run typecheck && npm run lint`.
- Migration: `cd backend && npx supabase migration up`.
- API serve: `cd backend && npx supabase functions serve api --env-file supabase/.env.local`.

---

## 6. Risks and watch-outs

1. **One snapshot per service, not per line.** `booking_form_snapshots` is unique per `(booking_id, service_id)` (`20261206094000_snapshot_per_service.sql`), and the current loop inserts one row per item line. Several lines for one service would fail on the second insert. Group by service first (D-P9).
2. **Add-ons counted per line.** The extras loop runs per resolved entry today. With two lines for one service, add-ons would be charged twice.
3. **Duration rule mismatch.** Today `scheduled_end` uses the longest single service duration and ignores quantity. With items it must add duration × quantity and add-on minutes, on both server and client.
4. **`services.price` drift.** Admin web writes the catalogue directly with the desk user. Keep the price mirror in the DB trigger so no screen can forget it.
5. **Booking item triggers.** `booking_items` has an `after insert or update or delete` notification trigger (`20261215130000_notifications_pipeline_phase2.sql`). Several rows for one booking will fire it more than once; check the admin notifications are not duplicated.
6. **Promo scope.** Promo checks read `booking_items.service_id`. Several rows for the same service should still pass; confirm in the booking tests.
7. **Saved drafts and rebooking.** Old drafts may hold an item that was deactivated later. Drop it and ask the customer to choose again; do not book silently.
8. **Older app builds.** They send no `options`. Refuse with a clear message (D-P5) and only add items to live services after the new apps are out.
9. **Hourly and quote services.** Do not let items leak into them (D-P6). Test that they still behave as before.

---

## 7. Definition of done

1. All slices 0 to 8 are checked in the progress tracker with the command output or browser/device note.
2. `backend/tests/item-pricing.test.mjs` passes, and existing backend tests still pass.
3. Client Jest passes (including the new item tests) and client typecheck passes.
4. Admin typecheck and build pass; ERP typecheck and lint pass.
5. Browser pass done: admin item editor, booking details with items, staff booking with items.
6. Device pass done: customer app items step with a live booking; ERP job and dispatch screens show items.
7. One live service is taking item bookings end to end: app, payment, receipt, guest link, admin, ERP.
8. Related docs updated: `booking.md` pricing section, the Master Watcher register and run log if the owner adds this item there, and this progress tracker closed with a final hand-off.

---

## 8. Open questions (to confirm with the owner)

- D-P5 wording and status code: 409 `items_required` or a 400 code?
- Should the items step also show a small photo per item? The spec does not ask for it, so this plan leaves it out.
- Do hourly or quote services ever need items for information only? Default: no (matches the spec).
- Which service goes first as the live pilot?
