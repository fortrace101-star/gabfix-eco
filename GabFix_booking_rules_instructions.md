# GabFix: apply the booking rules to the code

Instructions for a coding agent working in the GabFix repository (`gabfix-eco-main`).

## Goal

Make the API, customer app and admin web support:

1. Priced item lists shown only for certain answers (Deep Cleaning, Fumigation).
2. Hourly services paid at booking: rate x hours x cleaners (Basic and Office Cleaning).
3. "Request a quote" answer options.
4. A technician count that multiplies the price, and extra hours added by the desk after the job.

## Rules for the agent

- Work on a new branch. Do not deploy, release, push or run SQL on the production database without the owner's approval.
- Do not publish forms or edit services through an admin connected to production. A later data script checks form versions and will stop if they change.
- Read `client-app/AGENTS.md` before touching the app (check the Expo docs for the installed SDK).
- The snippets below were written from a reading of the code and have **not** been compiled or run. Adapt them to what you find, and keep the behaviour described. Only `booking-rules.ts` and the SQL have been tested.
- Line numbers are not given on purpose. Search for the names.

## Current state

- `gabfix_script_A.sql` is already applied to production. Carpet, Mattress, Sofas, Dining Chairs and Curtains are priced by items; Move-In / Move-Out is fixed, priced by a size question; TV Installation is under Handyman & Repairs.
- `gabfix_script_B.sql` is **not** applied. The owner runs it after the release. Do not run it on production.
- No new form field types are needed. The new form keys are: `option.requires: string[]` (the item is allowed only with one of these), `option.flagsQuote` (exists, currently ignored), `showIf` on a `priced_item_selector`, and `booking.details.technicians: { enabled, max, extraHourRate }`.

## Step 1. Database migration

Save as `backend/supabase/migrations/20261231100000_item_rules_and_extra_hours.sql`. It is safe to run more than once, and the owner may already have run it in the SQL editor. Then regenerate the database types.

```sql
-- 1. Add-on items (free, or only bookable with another item) must not set the
--    "from UGX ..." price of a service.
alter table public.service_options add column if not exists is_addon boolean not null default false;

create or replace function public.sync_service_price_from_options()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_service uuid;
begin
  foreach v_service in array array[
    (case when tg_op in ('INSERT','UPDATE') then new.service_id end),
    (case when tg_op in ('UPDATE','DELETE') then old.service_id end)
  ] loop
    if v_service is null then continue; end if;
    update public.services s
       set price = (select min(o.price) from public.service_options o
                     where o.service_id = v_service and o.active and not o.is_addon and o.price > 0)
     where s.id = v_service and s.pricing_type = 'fixed'
       and exists (select 1 from public.service_options o
                    where o.service_id = v_service and o.active
                       and not o.is_addon and o.price > 0);
  end loop;
  return coalesce(new, old);
end $$;

-- 2. The desk adds extra hours after a job. The booking total goes up, so the
--    customer sees a balance they can pay in the app.
create or replace function public.add_extra_hours(p_booking uuid, p_hours int)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_booking public.bookings;
  v_service uuid;
  v_quantity int;
  v_total numeric;
begin
  if not public.is_desk() then
    raise exception 'only the desk can add extra hours' using errcode = '42501';
  end if;
  if p_hours is null or p_hours < 1 or p_hours > 12 then
    raise exception 'extra hours must be 1 to 12' using errcode = '22023';
  end if;
  select * into v_booking from public.bookings where id = p_booking for update;
  if v_booking.id is null or v_booking.status not in ('in_progress','completed') then
    raise exception 'extra hours apply to a job in progress or completed' using errcode = '23514';
  end if;
  -- Only services whose current form offers technicians bill extra hours.
  select bi.service_id into v_service
    from public.booking_items bi
    join public.service_form_definitions f on f.service_id = bi.service_id and f.is_current
   where bi.booking_id = p_booking
     and (f.schema #>> '{booking,details,technicians,enabled}') = 'true'
   limit 1;
  if v_service is null then
    raise exception 'this service does not bill extra hours' using errcode = '23514';
  end if;

  v_quantity := p_hours * v_booking.technicians_needed;
  insert into public.booking_items (booking_id, service_id, option_name, quantity, price)
  values (p_booking, v_service, 'Extra hour', v_quantity, 50000);
  update public.bookings set total_price = total_price + v_quantity * 50000
   where id = p_booking returning total_price into v_total;
  return v_total;
end $$;

revoke all on function public.add_extra_hours(uuid, int) from public;
grant execute on function public.add_extra_hours(uuid, int) to authenticated;
```

## Step 2. Shared rules

Create this file twice, identically: `client-app/src/lib/booking-rules.ts` and `backend/supabase/functions/api/booking-rules.ts`.

```ts
/**
 * Rules shared by the app (client-app/src/lib) and the API (functions/api).
 * Copy into client-app/src/lib/booking-rules.ts and paste the same code into the API.
 */
export type Answers = Record<string, unknown>;
export type Rule = { fieldId: string; op: 'eq' | 'neq' | 'in' | 'gt' | 'lt' | 'truthy'; value?: unknown };
export type Option = { id: string; flagsQuote?: boolean; requires?: string[] };
export type Field = { id: string; type: string; options?: Option[]; showIf?: Rule };
export type Schema = { sections?: { fields?: Field[] }[] };

const blank = (v: unknown) =>
  v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && v.length === 0);
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String) : blank(v) ? [] : [String(v)];

export function conditionHolds(rule: Rule, answers: Answers): boolean {
  const raw = answers[rule.fieldId];
  // Measurement answers arrive as { value, unit }.
  const actual = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { value?: unknown }).value : raw;
  switch (rule.op) {
    case 'truthy': return !blank(actual);
    case 'eq': return String(actual) === String(rule.value);
    case 'neq': return String(actual) !== String(rule.value);
    // Works for single-choice and multiple-choice parents.
    case 'in': return list(actual).some((id) => list(rule.value).includes(id));
    case 'gt': return Number(actual) > Number(rule.value);
    case 'lt': return Number(actual) < Number(rule.value);
  }
  return false;
}

/** Fields on screen. A hidden parent's old answer no longer keeps its children visible. */
export function visibleFields(schema: Schema, answers: Answers): Field[] {
  const seen: Answers = {};
  return (schema.sections ?? [])
    .flatMap((section) => section.fields ?? [])
    .filter((field) => {
      const shown = !field.showIf || conditionHolds(field.showIf, seen);
      if (shown) seen[field.id] = answers[field.id];
      return shown;
    });
}

export function needsQuote(schema: Schema, answers: Answers): boolean {
  return visibleFields(schema, answers).some((field) =>
    (field.options ?? []).some((o) => o.flagsQuote && list(answers[field.id]).includes(o.id)),
  );
}

/** Item ids on offer, or null when the form has no conditional item list (offer all). */
export function allowedItemIds(schema: Schema, answers: Answers): Set<string> | null {
  const selectors = (schema.sections ?? [])
    .flatMap((section) => section.fields ?? [])
    .filter((field) => field.type === 'priced_item_selector');
  if (!selectors.some((field) => field.showIf)) return null;
  return new Set(
    visibleFields(schema, answers)
      .filter((field) => field.type === 'priced_item_selector')
      .flatMap((field) => (field.options ?? []).map((o) => o.id)),
  );
}

/** Returns the id of a picked item that is hidden or missing the item it depends on. */
export function invalidPick(schema: Schema, answers: Answers, picked: string[]): string | null {
  const allowed = allowedItemIds(schema, answers);
  const options = (schema.sections ?? [])
    .flatMap((section) => section.fields ?? [])
    .filter((field) => field.type === 'priced_item_selector')
    .flatMap((field) => field.options ?? []);
  for (const id of picked) {
    if (allowed && !allowed.has(id)) return id;
    const requires = options.find((o) => o.id === id)?.requires;
    if (requires?.length && !requires.some((other) => picked.includes(other))) return id;
  }
  return null;
}

const whole = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export const hourlyChoice = (details: { hours?: unknown; cleaners?: unknown }) => ({
  hours: whole(details.hours, 2, 8, 2),
  cleaners: whole(details.cleaners, 1, 4, 1),
});

export const technicianCount = (
  config: { enabled?: boolean; max?: number } | undefined,
  requested: unknown,
) => (config?.enabled ? whole(requested, 1, config.max ?? 4, 1) : 1);
```

## Step 3. API (`backend/supabase/functions/api/index.ts`)

3.1 Import from `'./booking-rules.ts'`: `visibleFields`, `needsQuote`, `invalidPick`, `hourlyChoice`, `technicianCount`, and the types `Schema` and `Answers`. Delete the local `conditionHolds`. Use `visibleFields(form.schema ?? {}, answers)` in `formAnswerError`, `optionPriceOverride`, `multiselectPrice` and the snapshot answer filter (cast the result to the local field type where needed).

3.2 In `app.post('/bookings')`, move `currentDefinitions(...)`, `formFor` and `earlyAnswers` **above** the loop that builds `resolved`. Take `serviceIds` and `categoryIds` from `lineServices`, because `resolved` does not exist yet at that point. Then add:

```ts
const answers = (earlyAnswers ?? {}) as Answers;
const stage1 = (body.details ?? {}) as Record<string, unknown>;
const schemaOf = (service: BookableService) => (formFor(service)?.schema ?? {}) as Schema;
const quoted = lineServices.some(
  (s) => s.pricing_type === 'quote' || needsQuote(schemaOf(s), answers));
const hourly = !quoted && lineServices[0]!.pricing_type === 'hourly';
const crew = hourlyChoice(stage1);
if (hourly && !staffBooking && stage1.hoursConfirmed !== true) {
  return fail(c, 409, 'update_required', 'Update the Gabfix app to book this service.');
}
```

3.3 Item loop:
- Require items only when `serviceOptions.length > 0 && !quoted`. A quoted booking gets one plain line at price 0.
- After the picks are collected (the desk sends no answers, so staff skip this check):

```ts
if (!staffBooking && invalidPick(schemaOf(service), answers, [...pickedIds])) {
  return fail(c, 400, 'item_invalid', 'Check the items you picked.');
}
```

- For an hourly service: `price = money(service.price) * crew.hours * crew.cleaners`, `quantity = 1`, `durationMinutes = crew.hours * 60`.

3.4 Replace every `anyQuote` with `quoted`. Skip the option-price block when `quoted`.

3.5 After the option-price block, apply technicians and recompute `baseTotal` and `total` from the lines:

```ts
const techs = technicianCount(
  (schemaOf(lineServices[0]!) as { booking?: { details?: { technicians?: { enabled?: boolean; max?: number } } } })
    .booking?.details?.technicians,
  stage1.technicians);
if (!quoted && !hourly) {
  for (const entry of resolved) for (const line of entry.lines) line.price *= techs;
}
```

3.6 Booking insert: `technicians_needed: hourly ? crew.cleaners : techs`, `billed_hours: hourly ? crew.hours : null`. An hourly visit lasts `crew.hours * 60` minutes plus extras. Add `technicians` to `detailsSnapshot`.

3.7 Extras: charge them when `pricing_type !== 'quote'` (today only `fixed`), and never when `quoted`.

3.8 Service list and service detail: add `is_addon` to both `service_options` selects, and compute the "from" price only from items where `!is_addon && price > 0`.

## Step 4. Customer app (`client-app/src`)

4.1 `lib/form-schema.ts`: add `requires?: string[]` to `FieldOption` and `technicians?: { enabled: boolean; max: number; extraHourRate: number }` to `BookingDetailsConfig`. Make `visibleFields` use the shared one (keep its current signature).

4.2 `lib/pricing.ts`: add `technicians?: number` and `hoursConfirmed?: boolean` to `BookingDetails`. In `price()`, for fixed services without items, multiply the service or option price (not extras) by `details.technicians ?? 1`. Check `store/booking.ts` and `lib/draft-reconcile.ts` keep both new keys.

4.3 `app/book/[slug]/details.tsx`: for hourly services add two `CounterStepper`s, Hours (2 to 8) and Cleaners (1 to 4). Set `hoursConfirmed: true` in `onNext`. When `detailsConfig.technicians.enabled`, add a Technicians stepper (1 to `max`).

4.4 `components/booking/dynamic-form.tsx`: when a selector has `showIf`, list only the items in its `options`. Disable "+" on an item whose `requires` are not picked.

4.5 `app/book/[slug]/scope.tsx`: when answers or picks change, remove picks that `invalidPick` returns until it returns null. Keep hooks above the early returns. Do not require a pick when `needsQuote` is true. Show the time suggestion for hourly services only.

4.6 `app/book/[slug]/review.tsx` and `scope.tsx`: replace the "not fixed means quote" test:

```ts
const schema = formSchemaById(draft?.scope?.schemaId);
const isQuote = service?.pricingMode === 'quote' ||
  (!!schema && needsQuote(schema, draft?.scope?.answers ?? {}));
```

4.7 Hourly is now paid at booking. Update the "hourly is quoted" wording and comments, and show hours, cleaners or technicians in the review and summary.

## Step 5. Admin web (`admin-web/src`)

5.1 `components/forms/Inspector.tsx`: when the condition is "is one of" and the parent has options, show checkboxes instead of the text input:

```tsx
dependencyOptions.map((option) => {
  const chosen = Array.isArray(field.showIf!.value) ? (field.showIf!.value as string[]) : [];
  return (
    <label key={option.id} className="option-flag">
      <input type="checkbox" checked={chosen.includes(option.id)}
        onChange={(e) => edit({ showIf: { ...field.showIf!, value: e.target.checked
          ? [...chosen, option.id] : chosen.filter((id) => id !== option.id) } })} />
      {option.label}
    </label>
  );
})
```

5.2 `lib/forms.ts`, `withServiceItems`: keep each conditional selector's own items and every `requires`:

```ts
if (field.type !== 'priced_item_selector') return field;
const own = new Map((field.options ?? []).map((o) => [o.id, o]));
const list = field.showIf ? options.filter((o) => own.has(o.id)) : options;
return { ...field, options: list.map((o) => ({ ...o, requires: own.get(o.id)?.requires })) };
```

Also confirm that publishing a form keeps `booking.details.technicians`.

5.3 `components/NewBookingDialog.tsx`: group items under their selector label and `showIf` value, so Apartment and Bungalow rooms are distinct. Add hours and cleaners inputs for hourly services and technicians where enabled, and send them in `details`.

5.4 `pages/Bookings.tsx`, booking details: for jobs in progress or completed, add "Add extra hours", calling `supabase.rpc('add_extra_hours', { p_booking, p_hours })`. Show the returned total and any error. The function itself refuses services without technicians.

## Step 6. Checks

Run, and report the real results:
- `client-app`: `npx tsc --noEmit`, `npx expo lint`, `npm test`
- `admin-web`: `npm run typecheck`, `npm run build`
- `backend`: `npm test` against a local or test database only

Add tests for the shared rules and the new pricing. To test the cases below, apply Script A, the migration and Script B to a **local or staging copy**.

| Case | Expected (UGX) |
| --- | --- |
| Deep Cleaning, Other, 1 Bedroom | 80,000 |
| Deep Cleaning, Bungalow, 1 Bedroom | 50,000 |
| Basic Cleaning, 2 cleaners, 3 hours | 180,000, confirmed |
| Older app books Basic Cleaning | Told to update |
| Fumigation, Warehouse | Quote request, total 0 |
| Fumigation, Single Room inside and outside | 100,000 |
| Sofas, extra seat alone | Rejected |
| Toilet repair, 2 technicians, then 1 extra hour | 160,000, then 260,000 |

One known limit: an item added later in the admin catalogue does not appear in a conditional list until it is added to that list in the form.

## Finish

Report what changed, what was tested and how, and anything that did not match these instructions. Then stop: the owner deploys, releases and runs Script B.
