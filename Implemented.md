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
7. Do not invent unresolved business values. Dining, Kitchen and Garage durations, proposed maximum quantities, materials behaviour, and the remaining catalogue decisions are approval gates (see §2 and §14). The frequency selector is an agreed requirement: place it on the Service Details page. Place item/room selection and all other Deep Cleaning scope questions under Job Scope. Do not treat frequency as an approval blocker.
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
| Existing item selector | `client-app/src/app/book/[slug]/items.tsx` | Reuse/refactor its item-card and quantity-stepper logic into a reusable field renderer inside Job Scope. Do not retain a separate standalone item-selection page for this feature. |
| Customer pricing | `client-app/src/lib/pricing.ts` | Reuse/extend existing `price()` and pricing types; avoid duplicate calculation helpers. |
| Customer Job Scope and draft | `client-app/src/app/book/[slug]/scope.tsx`, `client-app/src/store/booking.ts` | Render configured scope fields and the priced-item selector in Job Scope; preserve existing `setItems()` shape `{ optionId, quantity }`. |
| Admin catalogue | `admin-web/src/pages/Catalogue.tsx` | Existing item editor. Complete validation, persistence and preview. |
| Admin catalogue data | `admin-web/src/lib/catalogue.ts` | Existing `CatalogueItem`, service mapping and `saveServiceItems()`. Reuse it. |
| ERP job detail | `erp-app/src/app/(app)/jobs/[id].tsx` | Render saved booking item lines and totals from API response. |
| ERP dispatch | `erp-app/src/app/(app)/dispatch.tsx` | Use persisted backend booking duration; do not estimate from current catalogue. |

The current customer item screen reads `activeServiceItems(service)`, stores `optionId`/`quantity` and calculates a preview. Reuse its selection logic and UI inside Job Scope for configured forms; do not route Deep Cleaning through a separate item-selection step. The booking store already persists item choices. The backend already has `BookingItemOptionInput`, option lookup, validation, calculation and `booking_items` insertion. Inspect these implementations before changing them.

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

1. Confirm the service hook returns active service options and maps `items_title` to `itemsTitle`.
2. Render form fields according to their configured placement. The frequency field appears in Service Details; the priced-item selector and Deep Cleaning contextual questions appear in Job Scope.
3. Do not add a separate item-selection page to the booking flow. Reuse/refactor the existing `items.tsx` item-card and quantity-stepper UI as a reusable component rendered inside `scope.tsx` when the active form contains a `priced_item_selector` field. Keep the existing route only if other current consumers depend on it; it must not be a separate step for Deep Cleaning.
4. Render each option in `display_order` with name, optional description, UGX unit price, duration and quantity stepper. Use database `maxQuantity`; do not silently use a fallback maximum if the API omits it. Treat missing/invalid max quantity as a catalogue configuration error and block submit.
5. Use the configured form field label; `itemsTitle` may be retained as a backward-compatible fallback for existing services.
6. Persist only `{ optionId, quantity }` via the existing `setItems()` store method. Keep draft resume behaviour. On catalogue refresh, remove or flag selections whose option IDs no longer exist/are active; never map by display name.
7. Show selected-item subtotal and estimated item duration within Job Scope. The local preview is for convenience only; the review/booking response must show the server-confirmed amount.
8. Require at least one selected item before leaving Job Scope when the configured field is required and `minSelected` is met.
9. On review, display item name, quantity, unit price, line total, item subtotal, add-ons/discounts/fees (as applicable) and final total from the server-calculated response.
10. Remove the old Bedroom and Bathroom quantity counters from Deep Cleaning's Job Scope form only after the reusable selector is enabled. Keep property type, last-clean date, problem areas, photos and free-text instructions in Job Scope.
11. Handle stale option/quantity errors by returning the customer to Job Scope with a readable message.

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
6. Preview the customer-facing Job Scope item selector and show a “From UGX …” price based on the cheapest active option. Explain in the admin UI that `services.price` is compatibility/base display data and the booking total is calculated from selected options.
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

## 8. Booking-form-driven configuration and Deep Cleaning placement

The reviewed current Deep Cleaning form is version 2. It contains property type, bedroom and bathroom counters (Bedroom max 20 / 25 minutes each; Bathroom max 15 / 35 minutes each), last-clean date, problem areas and photos. Booking details currently include frequency and materials. Inactive extras include Inside appliances and Inside cupboards. Create a new form version; never mutate version 2 or historical snapshots.

### 8.1 Required page placement

Keep the existing booking flow and page structure. Configure Deep Cleaning as follows:

- **Service Details page:** cleaning frequency appears in its own place, using the same location and interaction pattern as frequency selectors on other services. Do not put frequency under Job Scope or combine it with item selection.
- **Job Scope page:** room/item selection, quantities, item prices, line totals and Deep Cleaning-specific scope questions appear here. This is where customers describe exactly what needs cleaning.
- Remove the old Bedroom and Bathroom quantity questions from Job Scope only after the item selector works. There must be one source of truth for room quantities.
- Keep property type, last-clean date, problem areas, photos and free-text instructions under Job Scope as contextual questions.
- Do not move unrelated fields or change the placement of other services.

### 8.2 Make the capability reusable through booking forms

Do not implement Deep Cleaning as a one-off screen or scatter service-specific conditionals through the customer app. Extend the existing booking-form definition/configuration system with reusable typed field capabilities. First inspect the actual stored form JSON, form editor, renderer, validation and persistence conventions; adapt the examples below to those conventions rather than introducing a parallel form system.

A form definition must express the field type, its placement/section, its configuration and its required status. Illustrative TypeScript types:

```ts
type BookingFormPlacement = 'details' | 'job_scope';

type FrequencyFormField = {
  id: string;
  type: 'frequency';
  placement: 'details';
  label: string;
  required: boolean;
  options: Array<{ id: string; label: string }>;
};

type PricedItemSelectorFormField = {
  id: string;
  type: 'priced_item_selector';
  placement: 'job_scope';
  label: string;
  required: boolean;
  optionSource: 'service_options';
  minSelected: number;
  showUnitPrice: boolean;
  showQuantity: boolean;
};

// Union this with the project's existing dynamic field definitions.
type ReusableBookingFormField =
  | FrequencyFormField
  | PricedItemSelectorFormField
  | ExistingBookingFormField;
```

Illustrative Deep Cleaning form configuration (merge with the real versioned form schema; preserve its actual keys and IDs where applicable):

```json
{
  "details": {
    "fields": [
      {
        "id": "cleaning_frequency",
        "type": "frequency",
        "placement": "details",
        "label": "How often do you need cleaning?",
        "required": true,
        "options": [
          { "id": "onceWeekly", "label": "Once a week" },
          { "id": "twiceWeekly", "label": "Twice a week" },
          { "id": "threeTimesWeekly", "label": "Three times a week" }
        ]
      }
    ]
  },
  "jobScope": {
    "fields": [
      {
        "id": "deep_cleaning_rooms",
        "type": "priced_item_selector",
        "placement": "job_scope",
        "label": "Choose the rooms to deep clean",
        "required": true,
        "optionSource": "service_options",
        "minSelected": 1,
        "showUnitPrice": true,
        "showQuantity": true
      }
    ]
  }
}
```

Implementation requirements:

1. Extend the existing form-definition types and validation so `frequency` and `priced_item_selector` are reusable field types, not Deep Cleaning-only controls.
2. Extend the existing form editor/admin configuration flow so an authorised admin can add/configure these field types in the appropriate section, set labels and required status, configure frequency options, and enable the priced-item selector for a service. If the editor cannot yet configure these field types, add the smallest reusable editor support; do not hardcode only Deep Cleaning.
3. Build reusable renderer components selected by field `type` and `placement`. The Service Details renderer renders `frequency`; the Job Scope renderer renders `priced_item_selector`. Use existing UI components and visual conventions.
4. The priced-item selector loads options from the service's `service_options` catalogue using the current service ID. Do not duplicate option names, prices, durations or limits inside form JSON. Form JSON configures presentation and behaviour; `service_options` remains the single source of truth for item catalogue data.
5. Store the selected frequency under its form field ID in the form answers/snapshot. Store selected priced-item option IDs and quantities using the existing booking item payload/store. Do not store client prices as authoritative answers.
6. Validate field IDs, required status and frequency option IDs against the active published form version on the backend. Validate priced-item option IDs and quantities against `service_options` as described in §3. A form cannot make an inactive or foreign-service option valid.
7. Capture the form definition/version and submitted answers in the booking snapshot so historical bookings remain readable after later form edits. Never rewrite old snapshots.
8. Preserve the existing flow for forms that do not use these field types. Other services remain unchanged unless an admin explicitly configures the reusable field in that service's booking form.
9. Add a test proving the same field types can be configured for a second service fixture without a service-specific UI branch. Do not activate item pricing for that second service in production.

### 8.3 Deep Cleaning frequency field — Service Details

Restore the frequency selector on the **Service Details page**. The current exported schema had `showFrequency: true` and legacy option IDs `weekly` and `severalPerWeek`; preserve compatibility when reading historical values, but use these agreed choices for new bookings:

- `onceWeekly` — “Once a week”
- `twiceWeekly` — “Twice a week”
- `threeTimesWeekly` — “Three times a week”

Persist the selected value in the booking form answers/snapshot and expose it in admin and ERP booking details. Validate it against the active form version; reject arbitrary client strings. Map old `weekly` and `severalPerWeek` values for display only; never rewrite historical snapshots.

Frequency is informational for the booking request and does not change the item price or one-visit duration. Do not automatically create repeat bookings, subscriptions, recurring payments or multiple visits. Those require a separate approved recurring-booking workflow.

### 8.4 Deep Cleaning item selector — Job Scope

Configure the reusable `priced_item_selector` under Job Scope, backed by the five Deep Cleaning `service_options`: Bathroom, Dining, Kitchen, Bedroom and Garage. Show unit prices, quantity controls, per-line totals and selected-item subtotal. Use the server-calculated booking total as authoritative at review/confirmation.

Remove the old Bedroom and Bathroom counters only after the reusable item selector is working. Keep the other contextual questions under Job Scope. Keep inactive extras inactive unless separately approved and priced. Update the quote-oriented FAQ only when the fixed-price flow is approved and ready to publish.

## 9. SQL seed and rollout

Companion file: `02_seed_deep_cleaning_item_pricing.sql`.

Before execution:

1. Verify `20261223100000_service_options.sql` is applied in the intended Supabase project.
2. Obtain approval for Dining, Kitchen and Garage durations.
3. Obtain approval for all proposed max quantities (Bathroom 15, Dining 10, Kitchen 10, Bedroom 20, Garage 10).
4. Frequency placement and options are agreed: Service Details page with Once a week, Twice a week and Three times a week. Confirm materials behaviour and the remaining catalogue inputs before publishing the full Deep Cleaning fixed-price flow.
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


## 13. Agent execution contract — concrete implementation order

The agent must execute the work in this order and must not treat the illustrative snippets above as complete production code without adapting them to the repository's actual types and helpers.

### Phase A — repository reconnaissance (no edits yet)

1. Read the root README and the `package.json` files in `backend`, `client-app`, `admin-web` and `erp-app`.
2. Read the complete item-pricing migration and the complete existing item-pricing backend/test implementation.
3. Trace one existing booking request end-to-end: customer request DTO → API validation → price calculation → booking insert → `booking_items` insert → API response → customer review/confirmation → ERP job detail and dispatch.
4. Record the actual DTO field names, `booking_items.price` meaning (unit or line price), total/duration fields, booking transaction/idempotency mechanism, and response shapes. Do not infer them from the examples in this document.
5. Produce a short gap list tied to exact files and functions. Then implement only confirmed gaps.

### Phase B — backend as the source of truth

Implement or verify a single backend function that resolves submitted option IDs against active database rows and returns canonical booking lines. It must reject invalid input before any booking is committed. Adapt this typed pattern to the actual runtime (the project currently uses Deno/TypeScript):

```ts
type RequestedItem = { optionId: string; quantity: number };
type ResolvedItem = {
  optionId: string;
  optionName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  durationMinutes: number;
};

function resolveItemChoices(
  requested: RequestedItem[],
  options: Array<{
    id: string;
    service_id: string;
    name: string;
    price: number | string;
    duration_minutes: number;
    max_quantity: number;
    active: boolean;
  }>,
  serviceId: string,
): ResolvedItem[] {
  if (!Array.isArray(requested) || requested.length === 0) {
    throw new Error('Select at least one item.');
  }
  const byId = new Map(options.map((option) => [option.id, option]));
  const seen = new Set<string>();
  return requested.map(({ optionId, quantity }) => {
    if (typeof optionId !== 'string' || seen.has(optionId)) {
      throw new Error('Each item can only be selected once.');
    }
    seen.add(optionId);
    const option = byId.get(optionId);
    if (!option || option.service_id !== serviceId || !option.active) {
      throw new Error('An item is no longer available. Refresh your selection.');
    }
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > option.max_quantity) {
      throw new Error(`Enter a quantity between 1 and ${option.max_quantity} for ${option.name}.`);
    }
    const unitPrice = Number(option.price);
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isSafeInteger(option.duration_minutes) || option.duration_minutes <= 0) {
      throw new Error(`The catalogue configuration for ${option.name} is invalid.`);
    }
    return {
      optionId: option.id,
      optionName: option.name,
      quantity,
      unitPrice,
      lineTotal: unitPrice * quantity,
      durationMinutes: option.duration_minutes * quantity,
    };
  });
}
```

The actual booking endpoint must then use the resolved lines for all calculations and persistence. The agent must establish whether the current code has a database transaction or compensating cleanup. If it does not, add the smallest safe transaction/RPC or equivalent mechanism so a failed item insert cannot leave a partially-created booking. Preserve existing idempotency semantics. Do not invent a new endpoint if the current create-booking endpoint can be extended.

### Phase C — align all three clients with the real API DTO

- Customer app: render form-configured fields in their configured sections (frequency in Service Details; priced-item selector in Job Scope), use active options from the service response, submit IDs and integer quantities only, and render authoritative totals returned after booking creation. Reuse the current item-step UI as an embedded Job Scope component, not a separate Deep Cleaning step.
- Admin app: use the existing catalogue API and manager capability. Validate drafts before save and prevent switching a service to item-fixed pricing before its active catalogue is persisted successfully.
- ERP app: display immutable booking item snapshots and backend-persisted duration/total. Do not derive historical values from current service options.
- Add a shared API contract/type only if the repository already has a shared-types convention. Otherwise keep each package's existing API type boundary and test the serialized response for parity.

### Phase D — content/form migration

Create a new Deep Cleaning form version; do not mutate version 2 or historical snapshots. Use the existing form-management mechanism and implement reusable form field types/configuration as specified in §8. Put frequency on Service Details and the priced-item selector plus contextual questions under Job Scope. Remove the old bedroom/bathroom counters only after the item selector is enabled. Persist frequency in the new form snapshot and display it in admin/ERP. Keep frequency out of price/duration calculations and do not create recurring bookings. The agreed frequency options do not need further approval. Materials behaviour remains blocked until the owner answers §14. Update the quote-oriented FAQ only as part of the same approved release.

### Phase E — SQL safety and verification

Use `02_seed_deep_cleaning_item_pricing.sql` as a reviewed data seed, not a schema migration. The revised script now:

- refuses to run until all three missing durations and the two approval flags are supplied;
- checks the service slug and UUID;
- detects duplicate existing target option names instead of updating an arbitrary duplicate;
- updates or inserts the five canonical options;
- deactivates other Deep Cleaning options without deleting them;
- switches the service to fixed only after options exist;
- explicitly synchronizes `services.price` to the cheapest active option (the existing trigger alone does not guarantee this when the service was previously quote-priced);
- verifies exactly five active options and one of each expected name;
- leaves bookings, booking item snapshots, form snapshots and payments untouched.

The agent must compare the script to the live target schema and current rows before running it. The script is still intentionally non-runnable until the owner-approved inputs are filled in. Do not bypass its approval checks.

### Phase F — tests and completion evidence

In addition to §10, capture evidence for:

1. Deep Cleaning catalogue response contains exactly the active approved options in display order.
2. The server ignores forged client prices/durations and calculates the expected total and duration from database rows.
3. A failed/stale selection creates no partial booking or duplicate booking items.
4. The quote workflow still works for all quote services; hourly and ordinary fixed services still work.
5. A historical Deep Cleaning booking still displays its original saved values after the catalogue is seeded.
6. Admin edits are reflected in a new booking but do not alter prior bookings.
7. `services.price` matches the minimum active option price after the seed.
8. The Deep Cleaning Service Details page visibly renders the frequency selector with Once a week, Twice a week and Three times a week, and validates a selection according to the form's required setting.
9. The Deep Cleaning Job Scope page renders the reusable priced-item selector with item quantities and prices; the old bedroom/bathroom counters are removed to avoid duplicate quantity entry.
10. The same reusable form field types can be configured in a second service test fixture without service-specific code. Existing services remain unchanged unless configured.
11. The selected frequency is saved in the new booking's form answers/snapshot and is visible to admin and ERP users.
12. Frequency selection does not alter item subtotal, per-visit duration or the service-option price calculation; no repeat bookings or recurring charges are generated.
13. Older bookings containing `weekly` or `severalPerWeek` remain readable without rewriting their historical snapshots.

The final report must distinguish **code implemented**, **tests passed**, **SQL prepared**, **SQL executed in staging**, and **SQL executed in production**. These are separate statuses.

## 14. Information required from the business owner

The coding agent can complete most code and tests without these answers by using test fixtures and leaving the production seed blocked. The following decisions are required before the Deep Cleaning catalogue and content can be activated:

1. **Dining duration:** how many minutes should one dining area take?
2. **Kitchen duration:** how many minutes should one kitchen take?
3. **Garage duration:** how many minutes should one garage take?
4. **Maximum quantities:** are these limits acceptable, or what should replace them?
   - Bathroom: 15
   - Dining: 10
   - Kitchen: 10
   - Bedroom: 20
   - Garage: 10
5. **Frequency:** decided. Place the selector on the Service Details page with “Once a week”, “Twice a week” and “Three times a week”. It is informational only and does not change item prices or create automatic repeat bookings. No further input is required for this decision.
6. **Cleaning materials:** are cleaning materials included in the listed room prices, an optional paid add-on, or something the customer supplies? If paid, provide the price and whether it is per booking or per room.
7. **Item meaning:** does “Dining” mean one dining room/area, and does “Garage” mean one garage regardless of size? Confirm the unit represented by each quantity.
8. **Property type:** should all five item types be available for every property type, or should the app hide/disable items based on property type?
9. **Price confirmation:** confirm the five proposed prices are final and are per room/unit: Bathroom UGX 40,000; Dining UGX 60,000; Kitchen UGX 80,000; Bedroom UGX 50,000; Garage UGX 20,000.
10. **Starting price display:** the cheapest item is Garage at UGX 20,000. Is it acceptable for Deep Cleaning cards to display “From UGX 20,000”, or should the card use a different label/starting price rule?

Until these are answered, the agent should finish code, tests and staging fixtures, but must not activate the production catalogue or publish the new customer-facing fixed-price flow.
