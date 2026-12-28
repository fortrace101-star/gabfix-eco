# Gabfix — implementation instructions for item-based fixed pricing

> **Audience:** the coding agent implementing this feature in the Gabfix repository.  
> **Scope:** implement and verify item-based fixed pricing end-to-end, with **Deep Cleaning as the only service configured in this rollout**.  
> **Deliverable:** working code across the customer app, admin web app, ERP app, backend API and Supabase data. Do not stop after producing a plan or UI mock-up.

---

## 0. Rules for the implementing agent

1. Start by inspecting the current branch and the exact files listed below. The repository already contains an item-pricing implementation. **Extend and repair that implementation; do not create a parallel pricing system.**
2. Preserve the current architecture, naming conventions, API patterns, authentication, idempotency and booking lifecycle. Do not replace unrelated screens or refactor unrelated code.
3. The backend is authoritative. Never trust a price, duration, line total or grand total submitted by either app.
4. Deep Cleaning is the only service to be changed/configured. Do not enable item pricing for other services.
5. Do not modify, reprice, backfill or delete historical bookings, `booking_items`, form snapshots or payment records.
6. Do not run the production SQL seed or deploy anything without explicit approval. First prepare the code, tests and a reviewed SQL script. Use local/staging for verification.
7. Do not invent unresolved business values. Dining, Kitchen and Garage durations, proposed maximum quantities, frequency behaviour and materials behaviour are approval gates (see §2 and §8). Keep the seed script blocked until approved values are supplied.
8. Keep monetary values numeric in the database/API. Format UGX only in UI presentation.
9. Do not hard-delete options that may be referenced by bookings. Deactivate them instead.
10. At completion, report changed files, migrations/data scripts, commands run, test results, unresolved approvals and deployment steps. Never claim a deployment or database change that was not actually performed.

## 1. Existing implementation to reuse

### 1.1 Existing database migration

`backend/supabase/migrations/20261223100000_service_options.sql` already creates `public.service_options` and adds:

- `services.items_title`
- `booking_items.option_id`
- `booking_items.option_name` (booking-time name snapshot)
- service option fields: `id`, `service_id`, `name`, `description`, `price`, `duration_minutes`, `max_quantity`, `display_order`, `active`, `created_at`
- RLS/policies and a trigger that syncs `services.price` to the cheapest active option for fixed services.

**Do not create this table/columns again.** Verify the migration is present in the target environment and compare the deployed schema with this migration. Only create an additional migration if code review proves a specific missing constraint or behaviour. Keep catalogue seed data in the separate SQL file, not in a schema migration.

### 1.2 Existing code paths

| Area | Existing path | Agent action |
|---|---|---|
| Backend API | `backend/supabase/functions/api/index.ts` | Reuse catalogue option loading and booking line validation/calculation. Inspect around service catalogue loading (~1169, ~1486) and booking item processing (~2412–3010). |
| Backend tests | `backend/tests/item-pricing.test.mjs` | Extend existing integration tests; do not make a second test harness. |
| Customer item step | `client-app/src/app/book/[slug]/items.tsx` | Existing quantity-stepper screen. Verify it uses live service options and handles stale draft IDs. |
| Customer pricing | `client-app/src/lib/pricing.ts` | Reuse/extend existing `price()` and pricing types; avoid duplicate calculation helpers. |
| Customer draft | `client-app/src/store/booking.ts` | Existing `setItems()` stores `{ optionId, quantity }`. Preserve this shape unless API contract review requires a coordinated change. |
| Admin catalogue | `admin-web/src/pages/Catalogue.tsx` | Existing item editor. Complete validation, persistence and preview. |
| Admin catalogue data | `admin-web/src/lib/catalogue.ts` | Existing `CatalogueItem`, service mapping and `saveServiceItems()`. Reuse it. |
| ERP job detail | `erp-app/src/app/(app)/jobs/[id].tsx` | Render saved booking item lines and totals from API response. |
| ERP dispatch | `erp-app/src/app/(app)/dispatch.tsx` | Use persisted backend booking duration; do not estimate from current catalogue. |

The customer item screen currently reads `activeServiceItems(service)`, stores `optionId`/`quantity`, calculates a preview and routes to add-ons. The booking store already persists item choices. The backend already has `BookingItemOptionInput`, option lookup, validation, calculation and `booking_items` insertion. Inspect these implementations before changing them.

## 2. Deep Cleaning catalogue — approval-controlled values

Service identity:

```ts
const DEEP_CLEAN_SLUG = 'deep-clean';
const DEEP_CLEAN_SERVICE_ID = '77223407-0ab8-48d5-9bdb-45adc1d5fa80';
```

Proposed customer-facing item catalogue:

| Display order | Item | Unit price (UGX) | Duration (minutes) | Proposed max quantity |
|---:|---|---:|---:|---:|
| 1 | Bathroom | 40,000 | 35 | 15 |
| 2 | Dining | 60,000 | **Approval required** | 10 |
| 3 | Kitchen | 80,000 | **Approval required** | 10 |
| 4 | Bedroom | 50,000 | 25 | 20 |
| 5 | Garage | 20,000 | **Approval required** | 10 |

- Bathroom 35 minutes and Bedroom 25 minutes are taken from the current Deep Cleaning form.
- Dining, Kitchen and Garage durations are not defined in the reviewed form/database export. Do not guess.
- All maximum quantities are proposals, not confirmed source values. Get approval before using them in the production seed.
- Suggested `services.items_title`: `Choose the rooms to deep clean`.
- Customer must select at least one item. Quantity zero means not selected.

The SQL seed file `02_seed_deep_cleaning_item_pricing.sql` intentionally raises an exception until the three missing durations are supplied. It also contains proposed quantity limits that must be approved or amended.

## 3. Required pricing and API contract

### 3.1 Client submission shape

Keep the current minimal item-choice shape. Example:

```ts
export type BookingItemChoice = {
  optionId: string;
  quantity: number;
};

export type CreateBookingInput = {
  // Preserve the other existing booking fields.
  serviceId: string;
  items?: BookingItemChoice[];
};
```

Do not add client-supplied unit prices or durations as trusted input. If the existing endpoint uses a different outer request DTO, preserve it and add only the equivalent `items` field.

### 3.2 Catalogue response

For fixed services with options, the service response must expose active options ordered by `display_order`, plus the item-step title. Preserve the project's current casing convention; the app currently expects camelCase fields similar to:

```ts
export type ServiceItem = {
  id: string;
  name: string;
  description?: string | null;
  price: number;
  durationMinutes: number;
  maxQuantity: number;
  displayOrder: number;
};

export type ServiceWithItems = {
  pricingType: 'fixed' | 'hourly' | 'quote';
  itemsTitle?: string;
  items: ServiceItem[];
};
```

Do not return inactive options to the customer app. Admin catalogue access may return inactive options so an authorised manager can reactivate them.

### 3.3 Authoritative calculation

For every selected option, load the row from `service_options` by ID and validate that it belongs to the requested service and is active. Validate integer quantity in `[1, max_quantity]`. Reject duplicate option IDs or normalise them deliberately; do not accidentally double count duplicate lines.

```ts
// Illustrative implementation pattern. Adapt to the existing Supabase query
// and error-response helpers in backend/supabase/functions/api/index.ts.
function calculateItemLines(
  selected: Array<{ optionId: string; quantity: number }>,
  catalogue: Array<{
    id: string;
    service_id: string;
    name: string;
    price: number;
    duration_minutes: number;
    max_quantity: number;
    active: boolean;
  }>,
  serviceId: string,
) {
  if (selected.length === 0) {
    throw new Error('Select at least one item.');
  }

  const byId = new Map(catalogue.map((option) => [option.id, option]));
  const seen = new Set<string>();

  return selected.map(({ optionId, quantity }) => {
    if (seen.has(optionId)) throw new Error('Duplicate item selection.');
    seen.add(optionId);

    const option = byId.get(optionId);
    if (!option || option.service_id !== serviceId || !option.active) {
      throw new Error('One selected item is no longer available. Refresh the catalogue.');
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > option.max_quantity) {
      throw new Error(`Invalid quantity for ${option.name}.`);
    }

    return {
      optionId: option.id,
      optionName: option.name, // booking-time snapshot
      quantity,
      unitPrice: Number(option.price),
      lineTotal: Number(option.price) * quantity,
      durationMinutes: option.duration_minutes * quantity,
    };
  });
}

const itemSubtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
const itemDuration = lines.reduce((sum, line) => sum + line.durationMinutes, 0);
```

**Important:** this is a code pattern, not an instruction to replace existing working backend code wholesale. Integrate with the existing `BookingItemOptionInput` and booking-line calculation around the current item-pricing implementation. Use the existing project's numeric/database types and validation helpers. Add-ons, promo discounts, fees and taxes must be applied once using existing booking semantics. Ensure the final total is not double-counted with `services.price`.

### 3.4 Persist booking-time snapshots

When inserting `booking_items`, persist the option ID, option name snapshot, quantity and unit/line price using the existing schema and established meaning of `booking_items.price`. Inspect current insertion and read code before changing the meaning of `price`.

```ts
// Shape illustration only; preserve the actual DB column semantics in the repo.
const bookingItemRow = {
  booking_id: bookingId,
  service_id: serviceId,
  option_id: line.optionId,
  option_name: line.optionName,
  quantity: line.quantity,
  price: line.unitPrice,
};
```

Historical item names and prices must remain unchanged after future catalogue edits. The ERP must display the booking snapshot, not re-resolve the option name from the current catalogue.

### 3.5 Error handling

Return the existing API's standard structured validation/conflict response for:

- no item selected for a fixed service that has active options;
- option ID not found or belonging to another service;
- inactive/deactivated option;
- quantity not an integer, below 1 or above `max_quantity`;
- duplicate option IDs;
- catalogue changes between customer fetch and booking submission.

Customer app should show a clear message and require the customer to refresh/review the selection. Do not silently substitute another item or price.

## 4. Customer mobile app implementation

Files:

- `client-app/src/app/book/[slug]/items.tsx`
- `client-app/src/lib/pricing.ts`
- `client-app/src/store/booking.ts`
- relevant service config/hooks and `details.tsx`, `add-ons.tsx`, `scope.tsx`, `review.tsx`

Tasks:

1. Confirm the service hook returns current active service options and maps `items_title` to `itemsTitle`.
2. Render the item step only when the selected service is fixed-price and has active options. Hourly/quote services and fixed services with no options must retain their existing flow.
3. Render each option in `display_order` with name, optional description, UGX unit price, duration and quantity stepper. Use the database `maxQuantity`; do not silently use a fallback maximum such as `10` if the API omitted it. Treat missing/invalid max quantity as a catalogue configuration error and block submit.
4. Use the item title from `itemsTitle`, falling back to a neutral title only for other services.
5. Persist only `{ optionId, quantity }` via the existing `setItems()` store method. Keep draft resume behaviour. On catalogue refresh, remove or flag selections whose option IDs no longer exist/are active; never map by display name.
6. Show selected-item subtotal and estimated item duration. The local preview is for convenience only; the review/booking response must show the server-confirmed amount.
7. Require at least one selected item before Next.
8. On review, display item name, quantity, unit price, line total, item subtotal, add-ons/discounts/fees (as applicable) and final total from the server-calculated response.
9. Remove the old Bedrooms and Bathrooms quantity counters from Deep Cleaning's dynamic form when the item step becomes the source of truth. Keep property type, last-clean date, problem areas, photos and free-text instructions as context fields.
10. Handle stale option/quantity errors by returning the customer to the item step with a readable message.

Example preview helper (use only if the existing `price()` helper does not already do this):

```ts
function previewItems(
  items: Array<{ id: string; price: number; durationMinutes: number; maxQuantity: number }>,
  quantities: Record<string, number>,
) {
  return items.reduce(
    (result, item) => {
      const quantity = quantities[item.id] ?? 0;
      if (quantity <= 0) return result;
      return {
        subtotal: result.subtotal + item.price * quantity,
        minutes: result.minutes + item.durationMinutes * quantity,
      };
    },
    { subtotal: 0, minutes: 0 },
  );
}
```

Do not add a second competing pricing helper if `client-app/src/lib/pricing.ts` already supports item choices. Extend and test the existing helper instead.

## 5. Admin web app implementation

Files:

- `admin-web/src/pages/Catalogue.tsx`
- `admin-web/src/lib/catalogue.ts`
- `admin-web/src/components/NewBookingDialog.tsx`

Tasks:

1. Inspect existing `CatalogueItem`, `ServiceDraft`, `ItemDraft`, `saveServiceItems()` and save orchestration. Preserve the current API and DTO contracts.
2. Ensure an authorised catalogue manager can edit item name, description, unit price, duration minutes, max quantity, display order and active status.
3. Validate before save:
   - non-empty unique names within a service (case-insensitive);
   - finite non-negative price (positive price for this Deep Cleaning catalogue);
   - positive integer duration;
   - positive integer max quantity;
   - valid display order;
   - at least one active option before saving a service as fixed item-priced.
4. Save the service pricing type and options safely. Avoid a state where a service is changed to fixed while its item catalogue is empty. Prefer the existing server-side save sequence/transaction if present; otherwise save options first, verify success, then set pricing type. If the API can support a transaction, implement it there.
5. Support deactivate/reactivate and reorder. Do not hard-delete referenced options. If hard-delete exists in the UI, disable it or replace it with deactivation for referenced rows.
6. Preview the customer-facing item step and show a “From UGX …” price based on the cheapest active option. Explain in the admin UI that `services.price` is compatibility/base display data and the booking total is calculated from selected options.
7. Ensure `NewBookingDialog.tsx` uses the same catalogue options and server validation/calculation as customer bookings. Do not maintain a separate admin price list.
8. For Deep Cleaning, set `itemsTitle` to `Choose the rooms to deep clean` only after the approved catalogue is ready.

Example validation pattern (adapt to existing form library and error presentation):

```ts
function validateItemDrafts(items: ItemDraft[]) {
  const active = items.filter((item) => item.active);
  const names = active.map((item) => item.name.trim().toLocaleLowerCase());
  if (active.length === 0) throw new Error('A fixed item-priced service needs an active item.');
  if (names.some((name) => !name) || new Set(names).size !== names.length) {
    throw new Error('Active item names must be present and unique.');
  }
  for (const item of active) {
    if (!Number.isFinite(Number(item.price)) || Number(item.price) < 0) {
      throw new Error(`Enter a valid price for ${item.name}.`);
    }
    if (!Number.isInteger(Number(item.durationMinutes)) || Number(item.durationMinutes) <= 0) {
      throw new Error(`Enter a positive duration for ${item.name}.`);
    }
    if (!Number.isInteger(Number(item.maxQuantity)) || Number(item.maxQuantity) <= 0) {
      throw new Error(`Enter a positive maximum quantity for ${item.name}.`);
    }
  }
}
```

## 6. ERP / technician app implementation

Files:

- `erp-app/src/app/(app)/jobs/[id].tsx`
- `erp-app/src/app/(app)/dispatch.tsx`

Tasks:

1. Job detail must show item name snapshot, quantity, unit price and line amount for item-priced bookings.
2. Show the booking's persisted total and calculated duration. Do not recalculate old jobs using current `service_options` values.
3. Dispatch planning must use the persisted booking duration / scheduled end returned by the backend. Do not recalculate from today's catalogue because item duration may have changed since booking.
4. Visually distinguish fixed item-priced bookings from hourly and quote bookings.
5. Hide quote/negotiation controls for fixed item-priced bookings unless an existing, authorised and auditable adjustment workflow explicitly supports them.
6. Technicians must not silently mutate the original customer item quantities or price. On-site scope changes require an auditable variation/change-order workflow; do not add an unapproved variation workflow as part of this task.

Example display calculation only (prefer backend-supplied line totals if available):

```ts
const lineTotal = bookingItem.price * bookingItem.quantity;
```

## 7. Backend implementation checklist

File: `backend/supabase/functions/api/index.ts`

1. Inspect and preserve existing service option loading, `BookingItemOptionInput`, booking line calculation and `booking_items` insertion.
2. Ensure public service catalogue queries return active options for fixed item services, ordered by `display_order`.
3. Ensure admin catalogue reads include inactive options where needed.
4. Ensure service ownership, active status, quantity limits and non-empty selection are validated server-side.
5. Compute item subtotal and duration from database option rows, not request payload.
6. Integrate item totals with add-ons, promo codes, fees and discounts exactly once.
7. Preserve current quote/hourly workflows and the single-price fixed-service path where there are no options.
8. Ensure Deep Cleaning's fixed item booking follows the existing fixed-price confirmation path. It must not enter quote creation or quote-trigger logic.
9. Keep idempotency and transaction/partial-failure handling intact. A failed booking must not leave orphaned booking item rows or inconsistent totals.
10. Ensure API response DTOs consumed by all three apps expose consistent item data and server-confirmed totals/duration.
11. Return useful validation/conflict errors for stale catalogue state.
12. Do not change historical booking rows.

## 8. Deep Cleaning form and service content

The reviewed current Deep Cleaning form is version 2. It contains property type, bedroom and bathroom counters (Bedroom max 20 / 25 minutes each; Bathroom max 15 / 35 minutes each), last-clean date, problem areas and photos. Booking details currently include frequency and materials. Inactive extras include Inside appliances and Inside cupboards.

Implement these content changes only after business approval:

- Remove the Bedrooms and Bathrooms counters from the dynamic form because the dedicated item step becomes the single source of room quantities. Avoid double counting.
- Keep property type, last-clean date, problem areas, photos and free-text instructions as contextual questions.
- **Frequency approval:** current form includes weekly and several-per-week options. Decide whether frequency is removed for one-off Deep Cleaning or whether it changes the booking/pricing. Do not carry it over without a defined rule.
- **Materials approval:** decide whether materials are included by default (remove redundant question) or are a real separately priced add-on. Do not treat materials as a room item.
- Keep existing inactive extras inactive unless separately reviewed and priced.
- Update the FAQ currently answering “When will I know the price?” with a quote promise. Only change it once fixed pricing is approved and live.
- Publish a new current form definition/version. Do not overwrite version 2 or rewrite existing `booking_form_snapshots`.

## 9. SQL seed and rollout

Companion file: `02_seed_deep_cleaning_item_pricing.sql`.

Before execution:

1. Verify `20261223100000_service_options.sql` is applied in the intended Supabase project.
2. Obtain approval for Dining, Kitchen and Garage durations.
3. Obtain approval for all proposed max quantities (Bathroom 15, Dining 10, Kitchen 10, Bedroom 20, Garage 10).
4. Confirm frequency and materials decisions.
5. Review the seed SQL against the current live rows. The exported database showed zero `service_options` rows, but re-check because the live database may have changed since the export.
6. Review the five active option names and prices with the business owner.

The SQL is transactional and checks the service slug and UUID. It updates existing matching option names, inserts missing names, deactivates other options for the service, and changes Deep Cleaning to `pricing_type = 'fixed'` with the item title. It does not modify historical bookings. It intentionally refuses to run while Dining/Kitchen/Garage durations are `NULL`.

**Do not run the seed while any approval value is unresolved.** Once approved, fill the SQL variables and limits, run against staging, inspect the verification output, then obtain production approval before production execution.

Suggested rollout order:

1. Confirm migration/schema state.
2. Finish code and automated tests without changing production data.
3. Apply any genuinely required schema migration to staging.
4. Complete and approve the Deep Cleaning seed SQL inputs.
5. Seed staging and verify exactly five active options in the intended order.
6. Publish the new Deep Cleaning form version and approved FAQ/content changes.
7. Deploy backend first, then admin web app, customer app and ERP app according to release dependencies.
8. Run end-to-end staging acceptance tests (§10).
9. Obtain explicit approval before production seed/deployment.

Rollback: deactivate the new Deep Cleaning options and restore the service's previous quote configuration/content if the feature must be withdrawn. Do not delete referenced options or alter historical booking rows. Confirm the existing fixed/quote code paths remain backward compatible.

## 10. Required tests and acceptance criteria

### Backend integration tests

Extend `backend/tests/item-pricing.test.mjs` to cover:

- valid item-priced booking with one option;
- multiple options and quantities;
- server-derived total and duration, ignoring forged client prices/durations;
- empty selection rejected for fixed service with active options;
- option belonging to another service rejected;
- inactive option rejected;
- quantity zero, negative, fractional and over max rejected;
- duplicate option ID rejected or deliberately consolidated;
- stale option after catalogue fetch rejected cleanly;
- fixed service without options retains existing single-price behaviour;
- hourly and quote service flows unchanged;
- add-ons and promotions are applied exactly once;
- idempotent retry does not duplicate booking item rows;
- historical item snapshots remain unchanged after option rename/price update/deactivation.

Use the existing local Supabase test setup documented at the top of `backend/tests/item-pricing.test.mjs`. Run the repository's relevant lint/typecheck/test scripts; discover the exact package scripts from each package's `package.json` rather than inventing commands.

### Customer acceptance

- Deep Cleaning displays the five approved options in correct order and with approved unit prices/durations/max quantities.
- User can select several room types and quantities; subtotal and estimated duration update.
- User cannot continue with no selection or exceed a maximum.
- Draft survives navigation and resume.
- Booking review and confirmation show server-calculated figures.
- Other service booking flows remain unchanged.

### Admin acceptance

- Manager can edit, reorder and deactivate options.
- Invalid item catalogue cannot be saved as active fixed item pricing.
- Customer preview matches the customer app catalogue.
- Admin-created booking uses the same option IDs, validation and backend totals.

### ERP acceptance

- Job shows immutable booking-time item names, quantities and amounts.
- Dispatch uses persisted booking duration.
- Fixed item bookings do not expose quote negotiation controls.

### Data acceptance

- Deep Cleaning is the only service configured in this rollout.
- Exactly five approved options are active for Deep Cleaning.
- `services.price` is the expected compatibility “from” price (currently the cheapest option would be Garage at UGX 20,000, if that price is approved).
- Existing bookings and booking snapshots are unchanged.

## 11. Repository commands and final report

Do not assume a package manager or script. Inspect root and package `package.json` files first. Run the relevant checks for the changed packages and the existing backend integration test command. Include exact command/output summary in the final report.

Final implementation report must include:

```md
## Implementation report
- [x] Backend changes: ...
- [x] Customer app changes: ...
- [x] Admin app changes: ...
- [x] ERP changes: ...
- [x] Database migration status: ...
- [x] Deep Cleaning seed status: not run / staging / production
- [x] Tests run: ...
- [ ] Outstanding business approvals: ...
- [ ] Deployment actions still required: ...
```

Do not mark any item complete unless the code/data/test action was actually performed.

## 12. Current database facts and constraints

The reviewed database export showed:

- 26 services, 10 categories, 37 current form definitions;
- `service_options` table exists and had 0 rows in that export;
- five fixed, five hourly and sixteen quote services at export time;
- Deep Cleaning slug `deep-clean`, UUID above, currently `pricing_type = 'quote'`, `price = 0`, `duration_minutes = 240`, `items_title = NULL`, current form version 2;
- four existing Deep Cleaning bookings (three confirmed, one requested); their item option IDs/names are null and item prices are zero;
- no historical booking should be backfilled as part of this work.

These are export-time facts, not a guarantee of current production state. Re-check the target database before applying SQL.

---

**Implementation boundary:** this document instructs an agent to implement and test the feature. It does not itself approve the proposed business values, run the SQL, modify the database, or authorise deployment.
