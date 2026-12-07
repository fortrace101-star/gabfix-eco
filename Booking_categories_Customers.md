# Booking, Categories & Customers: Implementation Guide

Covers the admin dashboard (`admin-web`), the client app (`client-app`) and the Supabase backend (`backend/supabase`), plus an optimisation plan derived from the current state of the code.

> **How this was written.** From reading the code and migrations in `gabfix-eco-main` and the two error screenshots in `Errors.zip`. Nothing was built, run or tested. Line numbers are approximate; search by the function or file name. Snippets are proposals that follow the existing conventions (React 19, TypeScript, Supabase RPC, the `@mobile` alias). Treat them as the intended shape, and run `tsc` and the existing tests after each phase.

---

## 0. Decisions made where the request was open

| # | Request wording | Interpretation used | Cheap to change? |
|---|---|---|---|
| A1 | "Edit Modal for each service" | The **service** editor in `Catalogue.tsx`. The category editor keeps its normal width. | Yes |
| A2 | Technicians "not already assigned to a job" | Not on another job that **overlaps this booking's window plus the 30-minute turnaround** (the rule `assign_booking_team` already enforces). A strict "has no job at all" switch is described in §5.3. | Yes |
| A3 | Technicians "with the qualifications for that service" | Technician has the service's `required_skill_id` (the "Required skill" field in the service editor). A service with no required skill lists every technician. | Yes |
| A4 | "Active chat session in support" | A `support_conversations` row that is not `resolved` **and** has at least one message. | Yes |
| A5 | "Stage 6" | **Payment**, which is `book/[slug]/review.tsx` (`StepperHeader current={5}`). | No |
| A6 | Downloadable PDF | Generated in the browser with `jspdf` (one new dependency, lazy-loaded). | Yes |
| A7 | "Merge the two sections" | Delete the duplicated top workspace in `FormWorkspace.tsx`. One workspace, one page navigator, one preview. | No |
| A8 | Jobs "default to confirmed but not yet assigned" | Status `Confirmed` with no lead technician, the same rule the sidebar badge already uses. | Yes |

---

## 1. What the code does today (verified findings)

Each row is the root cause behind something you asked for.

| # | Finding | Where | Consequence |
|---|---|---|---|
| F1 | `PhonePreview` takes a `stage` prop but only uses it to highlight the stepper. It always draws Job scope sections. | `admin-web/src/components/forms/PhonePreview.tsx` | The Details and Extras pages never preview while being edited. |
| F2 | `FormWorkspace` renders a full workspace (steps rail, phone, inspector) at the top **and** a second tabbed workspace below it. | `FormWorkspace.tsx`, the `workspace-grid` blocks | Two screens, two phones. This is the "two screens" you described. |
| F3 | `Stage1Editor` uses `placeholder="Title"`, `"Subtitle"`, `"Name"`, `"Price (UGX)"` as the only label, and placeholders for heading fields are guesses. | `Stage1Editor.tsx` | Fields have no real titles, and the placeholder does not show what customers currently see. |
| F4 | The admin snapshot query is `select('booking_id, questions, answers')`. It never selects `details`, `extras` or `service_id`. | `admin-web/src/lib/queries.ts` (`booking_form_snapshots` select) | `buildGroups` reads `snapshot.details` and `snapshot.extras`, which are always `undefined`. **Stage 1 never shows in the drawer**, and multi-service answers are not attributed to a service. |
| F5 | `buildGroups` skips unanswered questions and has nothing for Schedule, Address, Summary or Payment. | `admin-web/src/lib/snapshot.ts` | The drawer cannot show "all questions from all stages". |
| F6 | `assign_booking_team` / `assign_technician` raise errors like `'Technician % is not available for assignment'` with the **UUID**. | `20261128203000_assign_booking_team.sql` | The toast shows an ID, not a name. |
| F7 | `loadConsoleData` never reads `technician_skills`. `Cleaner` has no skills. The drawer lists every technician. | `queries.ts`, `types.ts`, `BookingDetailsDialog.tsx` | No qualification filter is possible today. |
| F8 | Bookings default to "All statuses". Date filters hard-code `'2026-11-20'` / `'2026-11-21'`. | `pages/Bookings.tsx` | "Today" and "This week" are wrong on any other day. |
| F9 | "Send follow-up" only calls `notify('Follow-up message queued…')`. | `pages/Customers.tsx` | Nothing is sent. |
| F10 | `support_conversations.customer_id` is `unique`. `loadSupportQueue` drops any conversation the customer never wrote in. | `20261124120000_phase2_core.sql`, `admin-web/src/lib/support.ts` | A staff-started chat would be **invisible** in Support until the customer replies. |
| F11 | `review.tsx` opens `/payment/[id]` with `kind: 'balance'` for the first checkout payment. | `client-app/src/app/book/[slug]/review.tsx` | `isBalance` is true, so `holdsBooking` is false. `anotherMethod()` sends the user to `/profile/payments`. `markPaymentFailed` never runs, so the 30-minute hold never starts. The failure text says "your balance is unchanged". |
| F12 | `createBooking` sets `bookingAttempt = null` after success. | `client-app/src/lib/api/bookings.ts` | Returning to review and pressing Pay again would create a **second booking**. |
| F13 | `pkce.ts` has `import * as Crypto from 'expo-crypto'` at module scope. `native-module.ts` exists for this problem but is bypassed. | `client-app/src/lib/pkce.ts` | Any build without `ExpoCrypto` crashes at startup. This is the screenshot error. |
| F14 | `media.ts` never calls `ImagePicker.getPendingResultAsync()`. | `client-app/src/lib/media.ts` | On Android, if the process is killed while the camera is open, the photo is lost on restart. |
| F15 | Home's resume card pushes `/book/[slug]/details`, but nothing reconciles the old draft with the updated service. `scope.tsx` uses a form definition cached for up to 1 hour and re-stamps `formDefinitionId` without dropping answers that no longer fit. Removed add-on ids and the `pricing` snapshot stay stale. | `home.tsx`, `scope.tsx`, `store/booking.ts` | Resumed drafts silently use old rules. |
| F16 | `details.tsx` "Next" has no `disabled` state. `instructionsRequired` is in the schema and the admin toggle, but the client never reads it. | `details.tsx`, `form-schema.ts` | A required Stage 1 field cannot block Next today. |
| F17 | Client reads Stage 1 copy with `??` (e.g. `detailsConfig?.heading ?? 'How often?'`). | `details.tsx` | A field saved as `''` shows **blank**, not the default. "Blank means default" must be enforced when publishing. |
| F18 | `lastStepRoute()` and `lastStep` exist but nothing routes with them. | `store/booking.ts` | Dead code; delete it (§9.1). |
| F19 | The "Booking form for" select lists every category as selectable and repeats services under "Services · <category>". | `pages/Forms.tsx` | Categories are selectable when they should only be headings (§6.11). |

---

## 2. Build order

Do these in order. Each phase ships on its own.

1. **Phase 1, crash and money bugs (client):** §8 ExpoCrypto, §7 payment-failure routing.
2. **Phase 2, resume reconciliation (client):** §9.
3. **Phase 3, database:** §10 migrations (skills RPC, desk chat RPC, snapshot index).
4. **Phase 4, bookings (admin):** §4 drawer + PDF, §5 technician picker, toasts, jobs default and sort.
5. **Phase 5, catalogue modal (admin):** §3.
6. **Phase 6, booking form workspace (admin):** §6 (largest change), including the service selector in §6.11.
7. **Phase 7, customers (admin):** §11 chat button.
8. **Phase 8, optimisation:** §13.

---

## 3. Categories page: wide service edit modal with 35% preview

**Files:** `admin-web/src/components/ui.tsx` (Modal), `admin-web/src/pages/Catalogue.tsx`, `admin-web/src/styles/forms.css`, `admin-web/src/components/forms/ServicePreview.tsx`.

### 3.1 Target layout

```
┌───────────────────────────────────── Edit service ─────────────────────────────────────┐
│ ┌──────────────── fields (65%, scrolls) ───────────────┐ ┌─ preview (35%, fixed) ─┐ │
│ │ BASICS        Name | Slug | Category | Required skill │ │  ┌──────────────────┐  │ │
│ │ PRICING       Mode | Price | Duration | Rank | Tag    │ │  │ hero image       │  │ │
│ │ PAGE COPY     Description | Hero icon | Chips ...     │ │  │ Service name  tag│  │ │
│ │ LISTS         Included | Not included                 │ │  │ UGX 120,000      │  │ │
│ │               Good to know | Before we arrive         │ │  │ ✓ ✓ ✕ ℹ ☐       │  │ │
│ │ IMAGE         upload                                  │ │  │ [ Book now ]     │  │ │
│ │ VISIBILITY    own form · visible                      │ │  └──────────────────┘  │ │
│ └───────────────────────────────────────────────────────┘ └────────────────────────┘ │
│                                                              [ Cancel ]  [ Save ]     │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

Today the modal is capped at `min(100%, 780px)` and the preview column is `minmax(260px, 320px)`, so fields get about 440px. The fix is a wider modal size, a 65/35 split, and a fields column laid out in grouped sections.

### 3.2 Add a size option to `Modal`

`Modal` currently only has a boolean `wide`. Add `size` and `bodyClassName` and keep `wide` working so no other caller changes.

```tsx
// admin-web/src/components/ui.tsx
export function Modal({
  open, title, description, onClose, children, footer, wide,
  size,
  bodyClassName,
}: {
  // ...existing props
  size?: 'default' | 'wide' | 'xwide';
  /** Extra class on `.modal-body`, e.g. to let a split layout manage its own scrolling. */
  bodyClassName?: string;
}) {
  // ...
  <div
    className={cx('modal', (wide || size === 'wide') && 'modal-wide', size === 'xwide' && 'modal-xwide')}
    // ...
  >
    {/* head unchanged */}
    <div className={cx('modal-body', bodyClassName)}>{children}</div>
```

### 3.3 CSS

```css
/* styles/forms.css (or styles.css next to .modal-wide) */
.modal-xwide {
  width: min(100%, 1280px);
  max-height: min(92vh, 920px);
}

/* The split layout scrolls its own columns, so the modal body must not. */
.modal-body-split {
  padding: 0;
  overflow: hidden;
  display: flex;          /* lets .catalogue-editor fill the height */
  min-height: 0;
}

.catalogue-editor {
  display: grid;
  grid-template-columns: minmax(0, 65fr) minmax(0, 35fr);
  gap: 0;
  width: 100%;
  min-height: 0;
  align-items: stretch;
}

.catalogue-fields {
  min-height: 0;
  overflow-y: auto;
  padding: 18px 20px 24px;
  display: grid;
  gap: 18px;
  align-content: start;
}

.catalogue-preview-col {
  min-height: 0;
  overflow-y: auto;
  padding: 18px 20px;
  background: var(--surface-soft);
  border-left: 1px solid var(--border);
}

.form-section { display: grid; gap: 12px; }
.form-section > h3 {
  font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase;
  color: var(--green-700); padding-bottom: 6px; border-bottom: 1px solid var(--border);
}
.form-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.form-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.span-2 { grid-column: span 2; }
.span-3 { grid-column: 1 / -1; }

@media (max-width: 1180px) {
  .catalogue-editor { grid-template-columns: minmax(0, 1fr); overflow-y: auto; }
  .catalogue-fields, .catalogue-preview-col { overflow: visible; }
  .catalogue-preview-col { border-left: 0; border-top: 1px solid var(--border); }
  .form-grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
```

`ServicePreview` already has `position: sticky; top: 0`. Because `.catalogue-preview-col` is now its own scroll column, the preview stays in view while the left column scrolls.

### 3.4 Re-lay the service fields

Only the `editor?.kind === 'service'` branch changes. The category branch is untouched. Keep every handler as it is; only the wrapping markup moves.

```tsx
<Modal
  open={editor !== null}
  size={editor?.kind === 'service' ? 'xwide' : 'wide'}
  bodyClassName={editor?.kind === 'service' ? 'modal-body-split' : undefined}
  /* title, description, onClose, footer unchanged */
>
  {editor?.kind === 'service' ? (
    <div className="catalogue-editor">
      <div className="catalogue-fields">
        <section className="form-section">
          <h3>Basics</h3>
          <div className="form-grid-2">
            <Field label="Name">…</Field>
            <Field label="Slug" hint="Client route and API key">…</Field>
            <Field label="Category">…</Field>
            <Field label="Required skill" hint="Only technicians with this skill can be assigned">…</Field>
          </div>
        </section>

        <section className="form-section">
          <h3>Pricing & time</h3>
          <div className="form-grid-3">
            <div className="span-3"><Field label="Pricing mode">{/* segmented */}</Field></div>
            <Field label="Price (UGX)">…</Field>
            <Field label="Duration (minutes)">…</Field>
            <Field label="Popular rank">…</Field>
            <Field label="Tag">…</Field>
          </div>
        </section>

        <section className="form-section">
          <h3>Service page copy</h3>
          <div className="form-grid-2">
            <div className="span-2"><Field label="Description">…</Field></div>
            <Field label="Hero icon">…</Field>
            <Field label="Typical duration chip">…</Field>
            <Field label="Service area chip">…</Field>
            <Field label="Guarantee line">…</Field>
            <Field label="Footer caption">…</Field>
            <Field label="Button label">…</Field>
          </div>
        </section>

        <section className="form-section">
          <h3>Lists shown to customers</h3>
          <div className="form-grid-2">
            <Field label="What's included">…BulletListEditor…</Field>
            <Field label="Not included">…</Field>
            <Field label="Good to know">…</Field>
            <Field label="Before we arrive">…</Field>
          </div>
        </section>

        <section className="form-section">
          <h3>Image & visibility</h3>
          {/* image-field block, own-form toggle (new only), visible toggle, warning + error */}
        </section>
      </div>

      <div className="catalogue-preview-col">
        <ServicePreview draft={editor.draft} imageUrl={catalogueImageUrl(editor.draft.imagePath)} />
      </div>
    </div>
  ) : null}
```

Notes:

- The error and warning paragraphs (`formError`, `pricingChangeWarning`) sit at the bottom of the scrolling column, so they can be missed. Also render them in the modal `footer`, to the left of the buttons, or scroll them into view in `submit()` when set.
- `Field` renders a `<label>` around its children. Wrapping `BulletListEditor` (many buttons and inputs) in a `<label>` makes a click on the label focus the first control. Pass `htmlFor`-free wrappers instead: add a `Field` variant `as="div"` and use it for list editors and the segmented control.

### 3.5 Fields with defaults stay blank, showing placeholders

Today `blankServiceDraft` pre-fills `durationMinutes: '60'`. Several empty fields have no placeholder at all.

1. Define one defaults object, shared with the preview so what the placeholder says is what the customer sees.

```ts
// admin-web/src/lib/catalogue-defaults.ts
export const SERVICE_DEFAULTS = {
  durationMinutes: 60,
  ctaLabel: 'Book now',
  heroIcon: '',                    // select option label: "No icon"
  areaLabel: 'Kampala',            // use the real value the client falls back to
} as const;

export const ctaCaptionDefault = (mode: 'fixed' | 'hourly' | 'quote') =>
  mode === 'quote' ? 'Quoted after your photos' : mode === 'hourly' ? 'From, per hour' : 'Fixed price';
```

> Confirm `areaLabel`'s real client fallback in `client-app/src/app/service/[slug]` before shipping. The preview currently shows no area chip when it is empty.

2. Blank the draft and add placeholders.

```tsx
const blankServiceDraft = (categoryId: string): ServiceDraft => ({
  // ...
  durationMinutes: '',           // was '60'
});

<input className="text-input" type="number" min="15" step="15"
  placeholder={String(SERVICE_DEFAULTS.durationMinutes)}
  value={editor.draft.durationMinutes} … />

<input className="text-input" placeholder={SERVICE_DEFAULTS.ctaLabel} value={editor.draft.ctaLabel} … />
<input className="text-input" placeholder={ctaCaptionDefault(editor.draft.pricingType)} value={editor.draft.ctaCaption} … />
<input className="text-input" placeholder={editor.draft.durationMinutes || String(SERVICE_DEFAULTS.durationMinutes) + ' min'} value={editor.draft.durationLabel} … />
```

3. Resolve blanks on save, so a blank is never rejected and never stored as a wrong value.

```ts
// in submit(), service branch, replacing the duration check
const duration = draft.durationMinutes.trim() === ''
  ? SERVICE_DEFAULTS.durationMinutes
  : Number(draft.durationMinutes);
if (!Number.isInteger(duration) || duration <= 0) {
  return setFormError('Duration must be a whole number of minutes.');
}
```

4. Keep the preview honest: `ServicePreview` already falls back (`draft.ctaLabel.trim() || 'Book now'`). Import the same constants there so the two never drift.

Not blanked on purpose: `pricingMode` (a segmented choice, one option must be selected), `active` (toggle), `categoryId` (required, no default).

### 3.6 Acceptance checks

- At 1440×900 the modal is about 1280px wide and the preview column is 35% of it (±1px).
- Scrolling the fields leaves the preview in place; typing in any field updates the preview.
- A new service opens with Duration empty and "60" greyed; saving without touching it stores 60.
- Below 1180px the preview stacks under the fields and the modal body scrolls.
- The category editor looks and behaves exactly as before.

---

## 4. Bookings drawer: every question from every stage, scrollable, with PDF

**Files:** `admin-web/src/lib/queries.ts`, `admin-web/src/lib/snapshot.ts`, `admin-web/src/types.ts`, `admin-web/src/components/BookingDetailsDialog.tsx`, new `admin-web/src/lib/booking-pdf.ts`, `admin-web/src/styles/forms.css`.

### 4.1 What is stored, and what is missing from the read

The booking flow has six stages. Their data lives in different places:

| Stage | Data source | Reaches the drawer today? |
|---|---|---|
| 1 Details (frequency, crew, hours, materials, instructions) | `booking_form_snapshots.details` | **No.** The admin `select` omits the column (F4). |
| 1 Extras | `booking_form_snapshots.extras` | **No** (same cause). |
| 2 Job scope (dynamic questions) | `booking_form_snapshots.questions` + `.answers` | Only answered questions. |
| 3 Schedule | `bookings.scheduled_start/_end`, `billed_hours`, `technicians_needed` | Partly, as flat fields. |
| 4 Address | `addresses` (`label, line1, line2, area, latitude, longitude, notes`) | Only `line1` and `area`. |
| 5 Summary | `booking_items`, `bookings.total_price`, `bookings.notes` | Partly. |
| 6 Payment | `payments` (`method, kind, status, amount`) | Yes, as installments. |

The snapshot also stores `service_id` (migration `20261206094000`), so a multi-service booking has one snapshot per service.

### 4.2 Fix the read

```ts
// admin-web/src/lib/queries.ts, inside loadConsoleData's Promise.all
supabase
  .from('booking_form_snapshots')
  .select('booking_id, service_id, form_version, questions, answers, details, extras, services(name)'),

supabase.from('addresses')
  .select('id, label, line1, line2, area, latitude, longitude, notes'),

// the bookings select also needs created_at (used for sorting in §5.5)
.select('id, reference, status, scheduled_start, scheduled_end, billed_hours, total_price, customer_id, address_id, technicians_needed, notes, created_at')
```

This does not add a query, only columns. If the snapshot payload grows large, see §13.2 (load per booking on drawer open instead of for all bookings).

### 4.3 New data shape

```ts
// admin-web/src/types.ts
export type StageRow = { label: string; value: string; answered: boolean };
export type StageGroup = { id: string; title: string; rows: StageRow[] };
export type BookingStage = {
  no: 1 | 2 | 3 | 4 | 5 | 6;
  title: 'Details' | 'Job scope' | 'Schedule' | 'Address' | 'Summary' | 'Payment';
  groups: StageGroup[];
};

// on Booking
stages?: BookingStage[];
```

`scope.groups` stays for the quote desk and anything else that reads it, so nothing else breaks.

### 4.4 Build the stages from the frozen snapshot

Key rules:

- **Use the frozen copy, never the live form.** `snapshot.questions` is the whole schema as the customer saw it, including `booking.details` labels. A form edited later must not rewrite history (the existing rule in `snapshot.ts`).
- **Show every question the customer was shown, answered or not.** Use `visibleFields` from the shared schema module so conditional questions that never appeared stay out.
- **Never invent a question.** If a label is missing from the frozen schema, use the client's default wording from `stage1-defaults.ts` (§6.7).

```ts
// admin-web/src/lib/snapshot.ts (new export, alongside buildGroups)
import { visibleFields, type FormSchema, type FormValue } from '@mobile/lib/form-schema';
import { STAGE1_DEFAULTS } from '@mobile/lib/stage1-defaults';

const NOT_ANSWERED = 'Not answered';

export function buildScopeGroups(snapshot: SnapshotRow, prefix = ''): StageGroup[] {
  const schema = snapshot.questions as FormSchema | undefined;
  const answers = (snapshot.answers ?? {}) as Record<string, FormValue>;
  if (!schema?.sections) return [];

  const shown = new Set(visibleFields(schema, answers).map((f) => f.id));
  return schema.sections.map((section) => ({
    id: section.id,
    title: `${prefix}${section.title || 'Job scope'}`,
    rows: section.fields
      .filter((field) => shown.has(field.id) && field.type !== 'media-slot')
      .map((field) => {
        const value = answerText(field, answers[field.id]);
        return { label: field.label ?? field.id, value: value ?? NOT_ANSWERED, answered: value !== null };
      }),
  })).filter((group) => group.rows.length > 0);
}

export function buildDetailsGroups(snapshot: SnapshotRow, prefix = ''): StageGroup[] {
  const d = (snapshot.details ?? {}) as Record<string, unknown>;
  const cfg = ((snapshot.questions as FormSchema | undefined)?.booking?.details ?? {}) as Record<string, string | undefined>;
  const rows: StageRow[] = [
    { label: cfg.heading || STAGE1_DEFAULTS.details.heading, value: FREQUENCY_LABEL[String(d.frequency)] ?? '—', answered: Boolean(d.frequency) },
    { label: 'Crew size', value: d.cleaners ? `${d.cleaners}` : '—', answered: Boolean(d.cleaners) },
    { label: 'Booked length', value: d.hours ? `${d.hours} h` : '—', answered: Boolean(d.hours) },
    { label: cfg.materialsLabel || STAGE1_DEFAULTS.details.materialsLabel, value: typeof d.materials === 'boolean' ? (d.materials ? 'Yes' : 'No') : '—', answered: typeof d.materials === 'boolean' },
    { label: cfg.instructionsLabel || STAGE1_DEFAULTS.details.instructionsLabel, value: (d.instructions as string) || NOT_ANSWERED, answered: Boolean(d.instructions) },
  ];
  return [{ id: 'details', title: `${prefix}Details`, rows }];
}

export function buildExtrasGroups(snapshot: SnapshotRow, prefix = ''): StageGroup[] {
  const extras = Array.isArray(snapshot.extras) ? (snapshot.extras as { name: string; minutes: number; price: number }[]) : [];
  return [{
    id: 'extras',
    title: `${prefix}Extras`,
    rows: extras.length
      ? extras.map((e) => ({ label: e.name, value: `+${e.minutes} min · ${ugx(e.price)}`, answered: true }))
      : [{ label: 'Extras', value: 'None selected', answered: false }],
  }];
}
```

Stages 3 to 6 come from rows the console already loads:

```ts
// admin-web/src/lib/queries.ts, when mapping each booking row
const fmt = (iso: string) => new Date(iso).toLocaleString('en-UG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kampala' });
const address = row.address_id ? addressById.get(row.address_id) : undefined;

stages: [
  { no: 1, title: 'Details',   groups: snapshotsFor(row.id).flatMap((s) => [...buildDetailsGroups(s, prefixFor(s)), ...buildExtrasGroups(s, prefixFor(s))]) },
  { no: 2, title: 'Job scope', groups: snapshotsFor(row.id).flatMap((s) => buildScopeGroups(s, prefixFor(s))) },
  { no: 3, title: 'Schedule',  groups: [{ id: 'schedule', title: 'When', rows: [
      { label: 'Starts',  value: fmt(row.scheduled_start), answered: true },
      { label: 'Ends',    value: fmt(row.scheduled_end),   answered: true },
      { label: 'Billed hours', value: String(row.billed_hours ?? '—'), answered: row.billed_hours != null },
      { label: 'Technicians needed', value: String(row.technicians_needed ?? 1), answered: true },
  ] }] },
  { no: 4, title: 'Address',   groups: [{ id: 'address', title: address?.label ?? 'Address', rows: [
      { label: 'Street', value: [address?.line1, address?.line2].filter(Boolean).join(', ') || '—', answered: Boolean(address?.line1) },
      { label: 'Area',   value: address?.area ?? '—', answered: Boolean(address?.area) },
      { label: 'Directions', value: address?.notes || NOT_ANSWERED, answered: Boolean(address?.notes) },
      { label: 'Map pin', value: address?.latitude != null ? `${address.latitude.toFixed(5)}, ${address.longitude?.toFixed(5)}` : '—', answered: address?.latitude != null },
  ] }] },
  { no: 5, title: 'Summary',   groups: [{ id: 'summary', title: 'Order', rows: [
      ...(servicesByBooking.get(row.id) ?? []).map((s) => ({ label: 'Service', value: s, answered: true })),
      { label: 'Total', value: ugx(total), answered: true },
      { label: 'Notes', value: row.notes || NOT_ANSWERED, answered: Boolean(row.notes) },
  ] }] },
  { no: 6, title: 'Payment',   groups: [{ id: 'payment', title: 'Payments', rows: (historyByBooking.get(row.id) ?? []).map((p) => ({
      label: `${p.kind} · ${p.method}`, value: `${ugx(p.amount)} · ${p.status}`, answered: true,
  })) }] },
],
```

`prefixFor(snapshot)` returns `"<Service name> · "` only when the booking has more than one snapshot.

> **Promo code and payment plan.** Stage 5 and 6 in the app also carry a promo code and a "pay now / pay after service" choice. This guide did not confirm which table stores them for a finished booking (`promo_redemptions` and the `payments` rows are the likely sources). Check before adding rows, and add them as extra rows in the same groups.

Old bookings have `details`/`extras` = `null` (made before migration `20261206092000`). The builders already return a row of dashes; also hide an empty stage's heading and show "Not recorded for this booking" instead.

### 4.5 The drawer: stage navigation and a scrollable details area

Replace the current `Booking details` block with a bounded, scrollable panel with a sticky stage bar. The Drawer body already scrolls, so a nested scroll area is only needed for the details so the technician picker and payments stay reachable.

```tsx
// BookingDetailsDialog.tsx
const [stageNo, setStageNo] = useState<number | null>(null);
const scrollRef = useRef<HTMLDivElement>(null);

const jumpTo = (no: number) => {
  setStageNo(no);
  scrollRef.current?.querySelector(`[data-stage="${no}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
};

<section className="detail-section job-details">
  <div className="job-details-head">
    <strong className="detail-section-title">Job details</strong>
    <nav className="stage-chips" aria-label="Jump to stage">
      {(booking.stages ?? []).map((s) => (
        <button key={s.no} type="button"
          className={cx('stage-chip', stageNo === s.no && 'is-on')}
          onClick={() => jumpTo(s.no)}>
          <span>{s.no}</span>{s.title}
        </button>
      ))}
    </nav>
  </div>

  <div className="job-details-scroll" ref={scrollRef} tabIndex={0} role="region" aria-label="Job details">
    {(booking.stages ?? []).map((stage) => (
      <div key={stage.no} data-stage={stage.no} className="stage-block">
        <h4 className="stage-title"><span>{stage.no}</span>{stage.title}</h4>
        {stage.groups.length === 0 ? <p className="cell-sub">Not recorded for this booking.</p> : stage.groups.map((group) => (
          <div key={group.id} className="detail-group">
            <span className="detail-group-title">{group.title}</span>
            <dl className="detail-facts">
              {group.rows.map((row, i) => (
                <div key={`${row.label}-${i}`} className={cx('detail-fact', !row.answered && 'is-blank')}>
                  <dt>{row.label}</dt><dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    ))}
  </div>
</section>
```

```css
.job-details-head { position: sticky; top: 0; z-index: 2; background: var(--surface); padding-bottom: 8px; }
.stage-chips { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.stage-chip { display: inline-flex; gap: 6px; align-items: center; padding: 4px 10px; border-radius: 999px;
  border: 1px solid var(--border); background: var(--surface-soft); font-size: 12px; cursor: pointer; }
.stage-chip.is-on { background: var(--green-50); border-color: var(--green-700); color: var(--green-700); }
.job-details-scroll { max-height: min(56vh, 560px); overflow-y: auto; display: grid; gap: 14px;
  padding-right: 6px; scroll-padding-top: 4px; overscroll-behavior: contain; }
.stage-title { position: sticky; top: 0; background: var(--surface); padding: 4px 0; font-size: 13px; z-index: 1; }
.detail-fact.is-blank dd { color: var(--text-muted); font-style: italic; }
```

Keep the existing Media section below it. Drawer title and footer stay.

### 4.6 PDF of all booking information

Add the dependency (admin only) and load it lazily so the main bundle does not grow:

```bash
cd admin-web && npm i jspdf
```

```ts
// admin-web/src/lib/booking-pdf.ts
import type { Booking } from '../types';
import { ugx } from './format';

/** Plain-text PDF: header, money summary, every stage and group, crew, media count. */
export async function downloadBookingPdf(booking: Booking): Promise<void> {
  const { jsPDF } = await import('jspdf');          // lazy chunk
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const M = 48, W = doc.internal.pageSize.getWidth() - M * 2, H = doc.internal.pageSize.getHeight();
  let y = M;

  const room = (need: number) => { if (y + need > H - M) { doc.addPage(); y = M; } };
  const text = (s: string, size = 10, bold = false, color = 30) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(color);
    for (const line of doc.splitTextToSize(s, W) as string[]) { room(size + 4); doc.text(line, M, y); y += size + 4; }
  };

  text(`Booking ${booking.id}`, 18, true);
  text(`${booking.customer} · ${booking.phone || 'no phone'}`, 11);
  text(`${booking.service} · ${booking.area} · ${booking.dateISO} ${booking.time}`, 11);
  text(`Total ${ugx(booking.total)} · Paid ${ugx(booking.paid)} · Balance ${ugx(Math.max(booking.total - booking.paid, 0))}`, 11, true);
  y += 8;

  for (const stage of booking.stages ?? []) {
    room(40); y += 6;
    text(`${stage.no}. ${stage.title}`, 13, true, 17);
    if (stage.groups.length === 0) text('Not recorded for this booking.', 10, false, 120);
    for (const group of stage.groups) {
      text(group.title.toUpperCase(), 9, true, 90);
      for (const row of group.rows) {
        // Label then value on one wrapped paragraph so long answers never overflow.
        text(`${row.label}: ${row.value}`, 10, false, row.answered ? 30 : 130);
      }
      y += 4;
    }
  }

  room(40); y += 6;
  text('Crew', 13, true, 17);
  text((booking.crew ?? []).map((m) => `${m.name} (${m.role})`).join(', ') || 'Not assigned yet');
  if (booking.media?.length) text(`Customer media: ${booking.media.length} file(s). View in the dashboard; links expire.`, 10, false, 90);

  const stamp = new Date().toLocaleString('en-UG', { timeZone: 'Africa/Kampala' });
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(140);
    doc.text(`Gabfix · ${booking.id} · generated ${stamp} · page ${i}/${pages}`, M, H - 24);
  }
  doc.save(`${booking.id}-booking.pdf`);
}
```

```tsx
// BookingDetailsDialog footer
const [pdfBusy, setPdfBusy] = useState(false);
<Button icon="download" disabled={pdfBusy} onClick={async () => {
  setPdfBusy(true);
  try { await downloadBookingPdf(booking); } finally { setPdfBusy(false); }
}}>
  {pdfBusy ? 'Preparing…' : 'Download PDF'}
</Button>
```

Notes:

- jsPDF's built-in fonts cover Latin text only. Customer answers in other scripts would render as boxes. If you expect that, embed a TTF (Noto Sans) with `doc.addFileToVFS` / `addFont`.
- Photos are listed by count, not embedded: signed URLs expire in one hour and large images bloat the file. If you need thumbnails, fetch each URL, draw with `doc.addImage` at 160px wide, and cap at 12 images.
- Alternative with no dependency: a print stylesheet plus a hidden iframe calling `window.print()`. It prints fine but is not a true file download, which is why `jspdf` is recommended.

### 4.7 Acceptance checks

- A booking with Stage 1 data shows Details and Extras (this fails today because of F4).
- Every question shown to the customer appears; unanswered ones read "Not answered" in grey.
- A conditional question that never appeared is absent.
- A two-service booking shows two sets of groups, each prefixed with its service.
- The stage chips scroll the panel; the panel scrolls independently of the rest of the drawer.
- The PDF contains the same rows as the screen, in the same order, and is named `GBX-XXXXXX-booking.pdf`.
- A pre-snapshot booking opens without errors and says "Not recorded".

---

## 5. Bookings page: eligible technicians, readable toasts, default view and sorting

**Files:** `admin-web/src/lib/queries.ts`, `admin-web/src/types.ts`, `admin-web/src/components/BookingDetailsDialog.tsx`, `admin-web/src/pages/Bookings.tsx`, `admin-web/src/App.tsx`, new `admin-web/src/lib/names.ts`, new migration (§10.1).

### 5.1 Why a database function, not a client filter

The assignment rules (active roster, 30-minute turnaround, skill) are enforced by `assign_booking_team`. If the picker filters in the browser with its own copy of the rules, the two will drift and an admin will see a technician who then fails on save. So the picker asks the database which technicians would pass, using the same `technician_schedule_conflict()` the assign RPC calls. The browser does not even have the data it would need: `loadConsoleData` never reads `technician_skills` (F7), and `Booking` only carries a date label and a time label, not timestamps.

The function (full SQL in §10.1) takes a booking and returns every technician with `eligible`, `qualified`, `active`, `busy_with` (the conflicting booking reference) and a short `reason`.

### 5.2 Client call

```ts
// admin-web/src/lib/queries.ts
export type EligibleTechnician = {
  id: string;
  name: string;
  phone: string;
  active: boolean;
  qualified: boolean;
  busyWith: string | null;
  eligible: boolean;
  reason: string | null;
};

/** Who may be put on this booking right now, judged by the same rules the assign RPC applies. */
export async function loadEligibleTechnicians(reference: string, strict = false): Promise<EligibleTechnician[]> {
  const bookingId = bookingIds.get(reference);
  if (!bookingId) throw new Error('Reload the booking before assigning it.');
  const { data, error } = await supabase.rpc('eligible_technicians', {
    p_booking: bookingId,
    p_strict: strict,
  });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.technician_id,
    name: row.display_name,
    phone: row.phone ?? '',
    active: row.active,
    qualified: row.qualified,
    busyWith: row.busy_with,
    eligible: row.eligible,
    reason: row.reason,
  }));
}
```

Regenerate `admin-web/src/lib/database.types.ts` after the migration (`supabase gen types typescript`), otherwise `supabase.rpc('eligible_technicians', …)` will not type-check.

### 5.3 Picker in the drawer: eligible only, searchable in place

Behaviour:

- Show only `eligible` technicians. A technician already on this booking is always shown and pinned first, even if they would no longer pass (for example they went off duty), tagged so the admin sees why.
- A search box at the top of the picker filters in place by name, phone or area, with no network call. Selected people stay pinned while searching.
- A quiet line under the list says how many were hidden and why ("3 hidden: 2 missing the required skill, 1 booked on GBX-4F2A10"), with a toggle to reveal them greyed out for diagnosis.
- Loading, empty and error states are explicit, so an RPC failure is not mistaken for "no technicians".

```tsx
// BookingDetailsDialog.tsx
const [options, setOptions] = useState<EligibleTechnician[] | null>(null);
const [loadErr, setLoadErr] = useState<string | null>(null);
const [search, setSearch] = useState('');
const [showHidden, setShowHidden] = useState(false);

useEffect(() => {
  let alive = true;
  setOptions(null); setLoadErr(null);
  loadEligibleTechnicians(booking.id)
    .then((rows) => alive && setOptions(rows))
    .catch((e) => alive && setLoadErr(e instanceof Error ? e.message : 'Could not load technicians.'));
  return () => { alive = false; };
}, [booking.id]);

const selected = useMemo(() => new Set([leadId, ...helperIds].filter(Boolean)), [leadId, helperIds]);

const visible = useMemo(() => {
  const term = search.trim().toLowerCase();
  const matches = (t: EligibleTechnician) =>
    !term || `${t.name} ${t.phone}`.toLowerCase().includes(term);
  return (options ?? [])
    .filter((t) => selected.has(t.id) || t.eligible || showHidden)
    .filter((t) => selected.has(t.id) || matches(t))
    .sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)) || a.name.localeCompare(b.name));
}, [options, search, selected, showHidden]);

const hidden = (options ?? []).filter((t) => !t.eligible && !selected.has(t.id));
```

```tsx
<div className="picker-search">
  <Icon name="search" size={16} />
  <input
    type="search"
    value={search}
    onChange={(e) => setSearch(e.target.value)}
    placeholder="Search technicians by name or phone"
    aria-label="Search technicians"
  />
  {search ? <button type="button" className="text-btn" onClick={() => setSearch('')}>Clear</button> : null}
</div>

{loadErr ? <p className="form-error">{loadErr}</p> : null}
{options === null && !loadErr ? <p className="cell-sub">Checking who is free…</p> : null}
{options && visible.length === 0 ? (
  <p className="cell-sub">
    {search ? `No technician matches “${search}”.` : 'No qualified, free technician for this job window.'}
  </p>
) : null}

{/* existing cleaner-picker markup, mapping `visible` instead of `cleaners` */}

{hidden.length > 0 ? (
  <button type="button" className="text-btn" onClick={() => setShowHidden((v) => !v)}>
    {showHidden ? 'Hide' : 'Show'} {hidden.length} unavailable
  </button>
) : null}
```

Render rows for hidden technicians disabled with `t.reason` as the sub-label. Make the search input `position: sticky; top: 0` inside the picker so it stays visible while the list scrolls (give `.cleaner-picker` a `max-height` and `overflow-y: auto`).

**Optional strict mode** ("not assigned to any job at all", the stricter reading of A2): add a settings toggle or a checkbox in the picker header and pass `strict = true`. The function then also excludes anyone holding any other open booking. Default stays off because a technician with a job next week is still free for a job today.

**Qualification with several services.** A technician qualifies only if they hold *every* required skill on the booking's services. Services with no required skill add no requirement. If you would rather accept "any one of them", change the `not exists` to `exists` in §10.1.

### 5.4 Toasts show names, never IDs

Two sources of IDs: the database error text (F6) and any code path that interpolates `technicianId`. Fix both; the second is a safety net.

```ts
// admin-web/src/lib/names.ts
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Replace any raw id in a server message with the person's name. */
export const withNames = (message: string, nameById: Map<string, string>): string =>
  message.replace(UUID, (id) => nameById.get(id.toLowerCase()) ?? 'that technician');
```

```ts
// App.tsx
const assignBooking = async (bookingId: string, leadId: string, helperIds: string[]) => {
  const nameOf = (id: string) => cleaners.find((c) => c.id === id)?.name ?? 'Technician';
  const nameById = new Map(cleaners.map((c) => [c.id.toLowerCase(), c.name]));
  try {
    await assignBookingTeam(bookingId, leadId, helperIds);
    await refresh();
    const crew = helperIds.length ? ` with ${helperIds.map(nameOf).join(', ')}` : '';
    notify(`${nameOf(leadId)} (lead)${crew} assigned to ${bookingId}.`);
  } catch (error) {
    const raw = error instanceof Error ? error.message : '';
    notify(raw ? `Assignment failed: ${withNames(raw, nameById)}` : 'Assignment failed.');
  }
};
```

Fix the source as well (in the migration, §10.1): the messages that embed `v_member` should look the name up.

```sql
create or replace function public.technician_label(p_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select display_name from public.technician_profiles where user_id = p_id), 'That technician');
$$;

-- in assign_booking_team and assign_technician (re-issue the whole function, changing only these):
raise exception '% is not available for assignment', public.technician_label(v_member);
raise exception '% is not on the active roster', public.technician_label(p_technician);
```

Re-issue the **latest** definition of each function (copy it from the newest migration that defines it, `20261128203000` for `assign_booking_team`, and the turnaround migration `20261128200000` or later for `assign_technician`), changing only those lines, so no other behaviour changes.

### 5.5 Jobs default to "confirmed, not yet assigned"

The sidebar badge already counts exactly this set (`status === 'Confirmed' && !cleanerId`). Make it the default view and keep everything else one click away.

```tsx
// pages/Bookings.tsx
type View = 'needs-technician' | 'all' | BookingStatus;

const VIEWS: { id: View; label: string }[] = [
  { id: 'needs-technician', label: 'Confirmed · needs technician' },
  { id: 'all', label: 'All statuses' },
  { id: 'Pending', label: 'Pending' },
  { id: 'Confirmed', label: 'Confirmed' },
  { id: 'In progress', label: 'In progress' },
  { id: 'Completed', label: 'Completed' },
  { id: 'Cancelled', label: 'Cancelled' },
];

const DEFAULT_VIEW: View = 'needs-technician';
const [view, setView] = useState<View>(DEFAULT_VIEW);

const inView = (b: Booking) =>
  view === 'all' ? true
  : view === 'needs-technician' ? b.status === 'Confirmed' && !b.cleanerId
  : b.status === view;
```

Also change:

- "Clear filters" resets to `DEFAULT_VIEW`, not to "all". Show a "Show all bookings" button in the empty state.
- "Review pending" sets `view` to `'Pending'`.
- Empty state for the default view: "Nothing is waiting for a technician. Nice." with a button to show all.
- The stat strip's "Needs a cleaner" is computed from `filtered`; in the default view it equals the row count, so also compute it from all `bookings` and label it "Unassigned (all dates)".

### 5.6 Sort

Filter parameters you can sort by, all available on `Booking` (two new fields are needed, both already selected in §4.2):

```ts
// types.ts, on Booking
startISO: string;     // bookings.scheduled_start
createdISO: string;   // bookings.created_at
// queries.ts mapping
startISO: row.scheduled_start,
createdISO: row.created_at,
```

```tsx
type SortKey =
  | 'job-date' | 'booked' | 'total' | 'balance'
  | 'customer' | 'service' | 'area' | 'status' | 'payment' | 'crew';

const SORTS: { id: SortKey; label: string }[] = [
  { id: 'job-date', label: 'Job date & time' },
  { id: 'booked',   label: 'Date booked' },
  { id: 'total',    label: 'Total' },
  { id: 'balance',  label: 'Balance due' },
  { id: 'customer', label: 'Customer' },
  { id: 'service',  label: 'Service' },
  { id: 'area',     label: 'Area' },
  { id: 'status',   label: 'Status' },
  { id: 'payment',  label: 'Payment state' },
  { id: 'crew',     label: 'Technicians needed' },
];

const compare: Record<SortKey, (a: Booking, b: Booking) => number> = {
  'job-date': (a, b) => a.startISO.localeCompare(b.startISO),
  booked:     (a, b) => a.createdISO.localeCompare(b.createdISO),
  total:      (a, b) => a.total - b.total,
  balance:    (a, b) => (a.total - a.paid) - (b.total - b.paid),
  customer:   (a, b) => a.customer.localeCompare(b.customer),
  service:    (a, b) => a.service.localeCompare(b.service),
  area:       (a, b) => a.area.localeCompare(b.area),
  status:     (a, b) => a.status.localeCompare(b.status),
  payment:    (a, b) => a.payment.localeCompare(b.payment),
  crew:       (a, b) => (a.techniciansNeeded ?? 1) - (b.techniciansNeeded ?? 1),
};

const [sortKey, setSortKey] = useState<SortKey>('job-date');
const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');   // soonest job first

const sorted = useMemo(() => {
  const dir = sortDir === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => compare[sortKey](a, b) * dir || a.id.localeCompare(b.id));
}, [filtered, sortKey, sortDir]);
```

```tsx
<label className="select-field">
  <span className="sr-only">Sort by</span>
  <select value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}>
    {SORTS.map((s) => <option key={s.id} value={s.id}>Sort: {s.label}</option>)}
  </select>
</label>
<button type="button" className="icon-btn" aria-label={sortDir === 'asc' ? 'Ascending' : 'Descending'}
  onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}>
  <Icon name={sortDir === 'asc' ? 'arrow-up' : 'arrow-down'} size={16} />
</button>
```

If `Icon` has no arrow icons, add them to `Icon.tsx` (lucide `ArrowUp` / `ArrowDown`). Optionally make the table headers clickable too and keep both controls in sync. Render `sorted` instead of `filtered` in the table and in CSV export, so what is exported matches what is on screen.

### 5.7 Fix the hard-coded dates (F8)

```ts
// pages/Bookings.tsx
import { TODAY } from '../data';              // new Date().toLocaleDateString('en-CA')

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00+03:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};
const weekBounds = (iso: string) => {
  const day = (new Date(`${iso}T12:00:00+03:00`).getDay() + 6) % 7;   // Monday = 0
  return [addDays(iso, -day), addDays(iso, 6 - day)] as const;
};

const [weekStart, weekEnd] = weekBounds(TODAY);
const matchesDate =
  dateFilter === 'All dates' ||
  (dateFilter === 'Today'     && booking.dateISO === TODAY) ||
  (dateFilter === 'Tomorrow'  && booking.dateISO === addDays(TODAY, 1)) ||
  (dateFilter === 'This week' && booking.dateISO >= weekStart && booking.dateISO <= weekEnd);
```

Also replace `'2026-11-20'` in the "Completed today" stat and in the CSV filename (`gabfix-bookings-${TODAY}.csv`).

### 5.8 Acceptance checks

- Opening Bookings shows only Confirmed bookings with no technician, soonest first.
- The picker for a plumbing job lists only plumbers; a technician on an overlapping job (or within 30 minutes of one) is absent.
- Typing in the search box narrows the list instantly and does not unselect anyone.
- Provoke a failure (assign someone who just got booked elsewhere): the toast names the technician and the booking, never a UUID.
- Changing the sort key or direction reorders the table and the CSV.
- "Today" works on a day other than 20 Nov 2026.

---

## 6. Booking forms: icon sidebar, one workspace, a preview for every page

**Files:** `admin-web/src/App.tsx`, `components/Sidebar.tsx`, `components/forms/FormWorkspace.tsx`, `StageTabs.tsx` (retired), `Stage1Editor.tsx` (split), `PhonePreview.tsx` (becomes a shell), `StepsRail.tsx`, `Inspector.tsx`, `lib/forms.ts`, `lib/use-form-draft.ts`, `styles/forms.css`, plus new files listed in §6.9. Shared: `client-app/src/lib/stage1-defaults.ts` (new), `client-app/src/lib/booking-stages.ts`, `client-app/src/app/book/[slug]/details.tsx`, `add-ons.tsx`.

### 6.1 Target layout (≥ 1280px, sidebar collapsed to 72px)

```
┌──┬──────────────────────────────────────────────────────────────────────────────────────────┐
│▣ │ Forms toolbar: [Booking form for ▾ Home cleaning]  v3 live          [Reload] [History]  │
│▤ ├──────────────────────────────────────────────────────────────────────────────────────────┤
│▥ │ Home cleaning · v3 live · ● 2 unsaved changes                     [Discard] [Publish]    │
│▦ ├───────────────┬─────────────────────────────────────────────┬────────────────────────────┤
│  │ PAGES         │ EDITOR (fields for the active page)          │ PREVIEW (≈34% width)       │
│  │ 1 Details     │  ┌ Price card ───────┐ ┌ How often ───────┐ │   ┌────────────────────┐   │
│  │  ◉ Pricing    │  │ Heading  [      ] │ │ Heading [       ] │ │   │ ‹ Home cleaning  ✕ │   │
│  │  ○ Extras     │  │ Fixed note [    ] │ │ ▸ One time        │ │   │ ①──②──③──④──⑤──⑥  │   │
│  │ 2 Job scope   │  │ Hourly note [   ] │ │ ▸ Weekly          │ │   │  (screen for the   │   │
│  │  ○ Job size   │  │ Quote note [    ] │ │ ▸ Several/week    │ │   │   ACTIVE page)     │   │
│  │  ○ Condition  │  └───────────────────┘ └──────────────────┘ │   │ [ Back ]  [ Next ] │   │
│  │  + Add step   │  ┌ Materials ────────┐ ┌ Instructions ────┐ │   └────────────────────┘   │
│  │ 3–6 Fixed     │  └───────────────────┘ └──────────────────┘ │   Edit | Customer · Reset   │
│  │ Form settings │                                              │                            │
└──┴───────────────┴──────────────────────────────────────────────┴────────────────────────────┘
```

The three changes that produce this: the sidebar becomes an icon rail (§6.2), the two workspaces become one driven by a single "active page" (§6.3 to §6.5), and the editor fields get real labels with the app's defaults as placeholders (§6.7).

### 6.2 Collapse the sidebar to an icon menu

Collapse automatically on the Booking forms page, with a manual toggle that wins and is remembered.

```tsx
// App.tsx
type SidebarPref = 'auto' | 'expanded' | 'collapsed';
const COLLAPSE_PAGES: PageId[] = ['forms'];

const [sidebarPref, setSidebarPref] = useState<SidebarPref>(() => {
  try { return (localStorage.getItem('gabfix.sidebar') as SidebarPref) || 'auto'; } catch { return 'auto'; }
});
const collapsed = sidebarPref === 'collapsed' || (sidebarPref === 'auto' && COLLAPSE_PAGES.includes(page));
const toggleSidebar = () => {
  const next: SidebarPref = collapsed ? 'expanded' : 'collapsed';
  setSidebarPref(next);
  try { localStorage.setItem('gabfix.sidebar', next); } catch { /* private mode */ }
};

<div className={cx('app', collapsed && 'is-collapsed')}>
  <Sidebar collapsed={collapsed} onToggleCollapsed={toggleSidebar} /* …existing props */ />
```

```tsx
// Sidebar.tsx: two additions
// props: collapsed: boolean; onToggleCollapsed: () => void
<button type="button" className="sidebar-collapse" onClick={onToggleCollapsed}
  aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} aria-expanded={!collapsed}>
  <Icon name={collapsed ? 'chevron-right' : 'chevron-left'} size={16} />
</button>

// on each nav item, so the label survives when the text is hidden
<button … title={item.label} aria-label={item.label}>
```

```css
/* Desktop only: wrap in the same min-width the existing desktop sidebar uses, so the
   mobile slide-over menu is untouched. */
@media (min-width: 1025px) {
  .app { transition: grid-template-columns 180ms ease; }
  .app.is-collapsed { grid-template-columns: 72px minmax(0, 1fr); }

  .app.is-collapsed .sidebar { padding-inline: 10px; align-items: center; }
  .app.is-collapsed :is(.brand-copy, .nav-label, .nav-item > span, .sidebar-user-copy, .sidebar-foot-copy) { display: none; }
  .app.is-collapsed .nav-item { justify-content: center; padding-inline: 0; position: relative; }
  .app.is-collapsed .nav-badge {            /* count becomes a corner pill on the icon */
    position: absolute; top: 2px; right: 6px; min-width: 16px; height: 16px; padding: 0 4px; font-size: 10px;
  }
  .app.is-collapsed .brand-row { justify-content: center; padding: 0; }
}
@media (prefers-reduced-motion: reduce) { .app { transition: none; } }
```

`Icon` needs `chevron-left` / `chevron-right` if absent. The `title` attribute already gives a hover tooltip; keyboard users get `aria-label`.

### 6.3 One workspace, one "active page"

Today `FormWorkspace` keeps `stage`, `detailsPage`, `stepId` and `mode` in separate pieces of state and renders two workspaces. Replace the three navigation states with one:

```ts
// admin-web/src/lib/forms.ts
export type PageRef =
  | { stage: 'details'; page: 'pricing' | 'extras' }
  | { stage: 'scope'; stepId: string };

/** The order a customer walks through the editable pages. Used by the rail, Next/Back and `[` `]`. */
export const orderedPages = (draft: FormSchema): PageRef[] => [
  { stage: 'details', page: 'pricing' },
  ...(draft.booking?.extras?.enabled === false ? [] : [{ stage: 'details', page: 'extras' } as PageRef]),
  ...draft.sections.map((s): PageRef => ({ stage: 'scope', stepId: s.id })),
];

export const samePage = (a: PageRef, b: PageRef) =>
  a.stage === b.stage &&
  (a.stage === 'details' ? a.page === (b as typeof a).page : a.stepId === (b as typeof a).stepId);
```

```tsx
// FormWorkspace.tsx
const [active, setActive] = useState<PageRef>({ stage: 'details', page: 'pricing' });
const pages = useMemo(() => orderedPages(ctl.draft), [ctl.draft]);
const pageIndex = Math.max(pages.findIndex((p) => samePage(p, active)), 0);
const go = (delta: number) => setActive(pages[Math.min(Math.max(pageIndex + delta, 0), pages.length - 1)]);
```

Structure (replaces both `workspace-grid` blocks, the `StageTabs`, and the `stage-footer`):

```tsx
<section className="form-workspace">
  <WorkspaceBar … />            {/* unchanged: title, status, Discard, Publish */}
  <div className="workspace-grid is-unified">
    <PagesRail draft={ctl.draft} active={active} onSelect={setActive} errors={pageErrors} ctl={ctl} />
    <div className="workspace-editor" key={pageKey(active)}>
      {active.stage === 'details' && active.page === 'pricing' && <DetailsPageEditor draft={ctl.draft} patch={ctl.patchBooking} />}
      {active.stage === 'details' && active.page === 'extras'  && <ExtrasPageEditor  draft={ctl.draft} patch={ctl.patchBooking} />}
      {active.stage === 'scope' && <Inspector draft={ctl.draft} stepId={active.stepId} fieldId={fieldId} … />}
    </div>
    <PreviewPane draft={ctl.draft} active={active} pageIndex={pageIndex} total={pages.length} onGo={go} … />
  </div>
</section>
```

Important details:

- All edits write to `ctl` (the single `useFormDraft` draft), which lives in `FormWorkspace` and is not unmounted when the page changes. Switching pages loses nothing.
- Remove the `key={`${baseSchema.id}-${previewEpoch}`}` duplicates; keep one on the preview so **Discard** resets its mock answers.
- Generalise the `[` / `]` shortcut from "steps" to `go(±1)`.
- The existing unsaved-changes `beforeunload` guard and the Discard/Publish logic stay as they are.

### 6.4 The pages rail

Compose the existing `StepsRail` (it already handles add, duplicate, delete, move and the Form settings group) under the Stage 1 pages. This is lower risk than rewriting it.

```tsx
// components/forms/PagesRail.tsx
export function PagesRail({ draft, active, onSelect, errors, ctl }: Props) {
  const extrasOn = draft.booking?.extras?.enabled !== false;
  return (
    <aside className="workspace-rail pages-rail" aria-label="Booking pages">
      <p className="rail-stage"><span>1</span> Details</p>
      <PageButton active={active.stage === 'details' && active.page === 'pricing'} error={errors.pricing}
        onClick={() => onSelect({ stage: 'details', page: 'pricing' })}>Pricing & frequency</PageButton>
      <PageButton active={active.stage === 'details' && active.page === 'extras'} error={errors.extras}
        muted={!extrasOn} onClick={() => onSelect({ stage: 'details', page: 'extras' })}>
        Extras {!extrasOn ? <em>hidden</em> : null}
      </PageButton>

      <p className="rail-stage"><span>2</span> Job scope</p>
      <StepsRail
        draft={draft}
        selectedStepId={active.stage === 'scope' ? active.stepId : null}
        errorsByStep={ctl.errorsByStep}
        onSelect={(stepId) => onSelect({ stage: 'scope', stepId })}
        /* onAdd / onDuplicate / onDelete / onMove / onPatchSettings: pass through as today */
      />

      <p className="rail-stage is-locked"><span>3–6</span> Schedule, Address, Summary, Payment
        <small>Same for every service</small></p>
    </aside>
  );
}
```

Per-page error dots: change `validateBooking` to return `{ page: 'pricing' | 'extras'; message: string }[]` instead of `string[]`, so the dot lands on the right page and the header error chip jumps to it. The Publish button's `title` still shows the first message.

### 6.5 The preview follows the active page

`PhonePreview` today draws only Job scope (F1). Split it into a **shell** (frame, status bar, stepper, bottom bar, Edit/Customer toggle) and **screens** (what is inside).

```tsx
// components/forms/PhoneShell.tsx
export function PhoneShell({ stageIndex, title, pageLabel, footer, children, mode, onMode, onEdit }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const scale = useFitScale(ref, { width: 390, height: 844 });   // see below

  return (
    <div className="phone-wrap" ref={ref}>
      <ModeToggle mode={mode} onMode={onMode} />
      <div className="phone-fit" style={{ width: 390 * scale, height: 844 * scale }}>
        <div className="phone-frame" style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}
             onClick={(e) => onEdit((e.target as HTMLElement).closest<HTMLElement>('[data-edit]')?.dataset.edit)}>
          <div className="phone-status" />
          <header className="phone-top"> … {title} … </header>
          <ol className="phone-stepper">…stageIndex highlighted…</ol>
          <div className="phone-body"><p className="phone-page-label">{pageLabel}</p>{children}</div>
          {footer}
        </div>
      </div>
    </div>
  );
}
```

```ts
// Fit the 390×844 phone into the preview column AND the viewport height, never above 1.15×.
export function useFitScale(ref: RefObject<HTMLElement | null>, size: { width: number; height: number }) {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const measure = () => {
      const byWidth = (el.clientWidth - 24) / size.width;
      const byHeight = (window.innerHeight - 220) / size.height;   // toolbar + bars
      setScale(Math.max(0.55, Math.min(1.15, byWidth, byHeight)));
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, [ref, size.width, size.height]);
  return scale;
}
```

Screens:

| Active page | Screen component | Mirrors | Fed by |
|---|---|---|---|
| Details · Pricing | `DetailsScreen` | `book/[slug]/details.tsx` | `draft.booking.details` + preview-only mock service |
| Details · Extras | `ExtrasScreen` | `book/[slug]/add-ons.tsx` | `draft.booking.extras` |
| Job scope · a step | `ScopeScreen` | `scope.tsx` | the existing `PhonePreview` body (move it as is) |

```tsx
// PreviewPane.tsx
const screen =
  active.stage === 'details' && active.page === 'pricing' ? <DetailsScreen draft={draft} mock={mock} mode={mode} /> :
  active.stage === 'details'                              ? <ExtrasScreen  draft={draft} mode={mode} /> :
                                                            <ScopeScreen   draft={draft} stepId={active.stepId} … />;

<PhoneShell
  stageIndex={active.stage === 'details' ? 0 : 1}
  pageLabel={
    active.stage === 'details' ? (active.page === 'pricing' ? 'Details' : 'Extras')
    : `Job scope · step ${stepNo} of ${draft.sections.length}`
  }
  footer={<PhoneFooter canBack={pageIndex > 0} onBack={() => onGo(-1)}
                       onNext={() => onGo(1)} last={pageIndex === total - 1} />}
  …
>
  {screen}
</PhoneShell>
```

**Details screen needs a mock service.** The price card depends on the service's pricing mode and price, which are not part of the form. Add a small control above the phone: `Preview as: Fixed · Hourly · Quote` with a sample price. It is preview-only state and never saved.

**Use the client's own logic, not a copy.** `frequencyCards()` and `showsExtrasPage()` already live in `client-app/src/lib/booking-stages.ts`. Import them through `@mobile/lib/…` as the scope preview already does for `visibleFields`. `booking-stages.ts` imports `@/config/pricing`, and the admin has no `@` alias, so use the dependency-free module in §6.7 for the shared strings and keep `booking-stages.ts` as a thin wrapper.

**Edit vs Customer mode.** Keep the toggle. In Edit mode, Next/Back never block and elements are click-to-edit. In Customer mode the screen behaves like the app: on Details, Next is disabled while a required field is blank (this also previews the `instructionsRequired` rule from §9.3).

**Click-to-edit.** Give preview elements a `data-edit` key and editor inputs a matching id:

```tsx
// preview
<h3 data-edit="details.heading">{cfg.heading || D.details.heading}</h3>
// editor
<input id="f-details.heading" … />

// PreviewPane onEdit handler
const onEdit = (key?: string) => {
  if (!key) return;
  const [group] = key.split('.');
  if (group === 'details' && !(active.stage === 'details' && active.page === 'pricing')) setActive({ stage: 'details', page: 'pricing' });
  if (group === 'extras'  && !(active.stage === 'details' && active.page === 'extras'))  setActive({ stage: 'details', page: 'extras' });
  requestAnimationFrame(() => {
    const el = document.getElementById(`f-${key}`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    (el as HTMLElement | null)?.focus({ preventScroll: true });
  });
};
```

### 6.6 Wider editor, fields laid out in columns

```css
.workspace-grid.is-unified {
  display: grid;
  grid-template-columns: 248px minmax(0, 1fr) clamp(380px, 34vw, 540px);
  gap: 16px;
  align-items: start;
}
.workspace-editor { min-width: 0; display: grid; gap: 14px; align-content: start; }

/* Cards of related fields flow into as many columns as fit. */
.editor-cards { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); }
.editor-card { display: grid; gap: 10px; padding: 14px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); align-content: start; }
.editor-card > h3 { font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: var(--green-700); }
.editor-card.is-wide { grid-column: 1 / -1; }

.workspace-preview { position: sticky; top: calc(var(--topbar) + 16px); }

@media (max-width: 1279px) {
  .workspace-grid.is-unified { grid-template-columns: 220px minmax(0, 1fr); }
  .workspace-preview { grid-column: 1 / -1; position: static; }
}
```

Group the Details editor into cards: **Price card** (heading, three notes, reassurance), **How often** (show toggle, heading, banner, then the three frequency cards), **Materials**, **Instructions**. Group the Extras editor into **Page** (show toggle, heading, intro, footnote) and one card per extra, in the same auto-fit grid.

### 6.7 Real field titles, defaults as placeholders, blank means default

**The problem (F3, F17).** `Stage1Editor` labels several inputs only through `placeholder` ("Title", "Subtitle", "Name"), the placeholders for headings are guesses, and an input left empty is saved as `''`, which the app then shows as a blank heading because it reads with `??`.

**The rule.**

1. Every input has a visible `<label>`.
2. The **placeholder is the value the customer currently sees** (the app's default).
3. The input **value stays empty** until the admin types an override.
4. A blank is **not saved**; the client falls back to its default.
5. A small "Reset" appears on any overridden field.

**Step 1: one shared, dependency-free defaults module.** It must use relative imports only so both the app and the admin can import it.

```ts
// client-app/src/lib/stage1-defaults.ts
import type { BookingDetailsConfig, FrequencyOptionConfig } from './form-schema';

export const STAGE1_DEFAULTS = {
  details: {
    priceHeadingFixed: 'Fixed price',
    priceHeading: 'How this is priced',
    fixedPriceNote: 'Payable at booking. Crew size and time are planned by Gabfix.',
    hourlyNote: 'You see the hourly rate now. After we review the job we send a fixed quote with the hours and crew. Nothing is due at booking.',
    quoteNote: 'Tell us about the job next. We review it and send a fixed quote. Nothing is due at booking.',
    reassurance: 'Gabfix plans the crew and hours for every job.',
    heading: 'How often?',
    recurringBanner: "We'll aim to keep the same crew each time.",
    materialsLabel: 'Cleaning materials?',
    materialsHint: 'Brings mops, cloths and cleaning products for every cleaner, every hour.',
    instructionsLabel: 'Anything the cleaner should know?',
    instructionsPlaceholder: 'e.g. The gate code is 2468, please start with the kitchen.',
  },
  // Verify these three against add-ons.tsx before shipping; they were not read for this guide.
  extras: { heading: 'Add extras', intro: '', footnote: '' },
} as const;

export const FREQUENCY_DEFAULTS: Record<FrequencyOptionConfig['id'], { title: string; subtitle: string; benefit: string }> = {
  once:           { title: 'One time',              subtitle: 'A single visit, no commitment', benefit: 'Change or cancel up to 24 hours before' },
  weekly:         { title: 'Weekly',                subtitle: 'The same day every week',       benefit: 'We aim to keep the same crew' },
  severalPerWeek: { title: 'Several times a week',  subtitle: 'Two or three visits a week',    benefit: 'We aim to keep the same crew' },
};

/** Remote copy wins per field; blank strings count as "not set". Shared by app and preview. */
export const pick = (override: string | undefined, fallback: string): string =>
  override && override.trim() ? override : fallback;
```

Move the card list and merge from `booking-stages.ts` into this module, passing the discount percentages in, so the admin preview can call it too:

```ts
export function frequencyCards(
  config: BookingDetailsConfig | undefined,
  percentFor: (id: FrequencyOptionConfig['id']) => number,
) { /* same body as today, using FREQUENCY_DEFAULTS and percentFor(id) */ }

// booking-stages.ts keeps its old signature so existing tests and callers do not change:
export const frequencyCards = (config?: BookingDetailsConfig, base = FREQUENCY_CARDS) => … // wraps the shared one with pricing.frequencyDiscounts
```

**Step 2: the client reads defaults from the same place** and uses `pick()` instead of `??` (fixes F17 on the client side even for already-published forms that contain `''`):

```tsx
// details.tsx
import { STAGE1_DEFAULTS as D, pick } from '@/lib/stage1-defaults';
<Text>{pick(detailsConfig?.heading, D.details.heading)}</Text>
<Text>{pick(detailsConfig?.reassurance, D.details.reassurance)}</Text>
```

**Step 3: stop saving blanks.**

```ts
// lib/forms.ts
const clean = <T extends Record<string, unknown>>(obj: T | undefined): T | undefined => {
  if (!obj) return obj;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string' && v.trim() === '') continue;      // blank => default
    out[k] = v;
  }
  return out as T;
};

export function normalizeBooking(schema: FormSchema): FormSchema {
  const b = schema.booking;
  if (!b) return schema;
  return {
    ...schema,
    booking: {
      ...b,
      details: b.details && {
        ...clean(b.details),
        frequencyOptions: b.details.frequencyOptions?.map((o) => clean(o)!).filter((o) => Object.keys(o).length > 1 || o.enabled === false),
      },
      extras: b.extras && { ...clean(b.extras), items: b.extras.items },
    },
  };
}
// FormsPage.publish(): await publishForm(selected, normalizeBooking(next), user.id);
```

`countChanges` and the "dirty" check should compare normalised drafts, so clearing a field back to blank is not reported as a change when it was already default.

**Step 4: the editor components.**

```tsx
// components/forms/DefaultableField.tsx
export function DefaultableField({ id, label, hint, value, placeholder, onChange, multiline = false, maxLength }: {
  id: string; label: string; hint?: string; value: string; placeholder: string;
  onChange: (next: string) => void; multiline?: boolean; maxLength?: number;
}) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <div className="defaultable">
        {multiline
          ? <textarea id={id} className="textarea" rows={3} value={value} placeholder={placeholder} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
          : <input   id={id} className="text-input"        value={value} placeholder={placeholder} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />}
        {value
          ? <button type="button" className="text-btn" aria-label={`Reset ${label} to default`} onClick={() => onChange('')}>Reset</button>
          : <span className="field-default-tag">Default</span>}
      </div>
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}
```

Use it for every defaultable Stage 1 string:

```tsx
<DefaultableField id="f-details.priceHeading" label="Price card heading"
  value={d.priceHeading ?? ''} placeholder={D.details.priceHeading}
  hint="Shown above the price. Fixed-price services show “Fixed price” by default."
  onChange={(v) => patch({ details: { priceHeading: v } })} />

<DefaultableField id="f-details.fixedPriceNote" label="Fixed-price note" multiline
  value={d.fixedPriceNote ?? ''} placeholder={D.details.fixedPriceNote}
  onChange={(v) => patch({ details: { fixedPriceNote: v } })} />

{/* …hourlyNote, quoteNote, reassurance, heading, recurringBanner, materialsLabel, materialsHint,
      instructionsLabel, instructionsPlaceholder: same pattern */}

{FREQ.map(({ id }) => {
  const o = d.frequencyOptions?.find((x) => x.id === id) ?? { id };
  const def = FREQUENCY_DEFAULTS[id];
  return (
    <fieldset key={id} className="editor-card freq-card">
      <legend>{def.title}</legend>
      <Toggle checked={o.enabled !== false} onChange={(v) => setFreq(id, { enabled: v })} label={`Offer “${def.title}”`} />
      <DefaultableField id={`f-details.freq.${id}.title`}    label="Title"        value={o.title ?? ''}    placeholder={def.title}    onChange={(v) => setFreq(id, { title: v })} />
      <DefaultableField id={`f-details.freq.${id}.subtitle`} label="Subtitle"     value={o.subtitle ?? ''} placeholder={def.subtitle} onChange={(v) => setFreq(id, { subtitle: v })} />
      <DefaultableField id={`f-details.freq.${id}.benefit`}  label="Benefit line" value={o.benefit ?? ''}  placeholder={def.benefit}  onChange={(v) => setFreq(id, { benefit: v })} />
      <DefaultableField id={`f-details.freq.${id}.badge`}    label="Badge wording" value={o.badge ?? ''}
        placeholder={percentLabel(id) /* e.g. “10% off” from the rate card */}
        hint="The percentage itself comes from the Rate card." onChange={(v) => setFreq(id, { badge: v })} />
    </fieldset>
  );
})}
```

Extras items are content, not defaults, so they get labels and example placeholders, not a "Default" tag:

| Field | Label | Placeholder |
|---|---|---|
| name | Extra name | `e.g. Inside the oven` |
| description | Short description | `One line customers read before adding it` |
| minutes | Added minutes | `30` |
| price | Price (UGX) | `0` |
| icon | Icon | (select) |

`newExtra()` currently prefills `name: 'New extra'` and `minutes: 30`. Change it to a blank name and blank minutes/price and make `validateBooking` flag a blank name, so a new extra cannot be published with a placeholder-looking name.

The same treatment applies to Job scope field editing in `Inspector.tsx`: label every control. Where a field has a default (e.g. `placeholder`, `helper`), show it greyed.

### 6.8 Keyboard and accessibility

- Rail buttons use `aria-current="page"` on the active page.
- `[` and `]` move between pages when focus is not in an input.
- Errors in the rail carry an `aria-label` ("Extras, 2 problems"), not colour alone.
- Preview click-to-edit is a pointer convenience only; every field remains reachable by keyboard in the editor.

### 6.9 Files

| Action | File |
|---|---|
| New | `components/forms/PagesRail.tsx`, `PhoneShell.tsx`, `PreviewPane.tsx`, `DetailsScreen.tsx`, `ExtrasScreen.tsx`, `ScopeScreen.tsx`, `DefaultableField.tsx`, `DetailsPageEditor.tsx`, `ExtrasPageEditor.tsx` |
| New | `client-app/src/lib/stage1-defaults.ts` |
| Changed | `FormWorkspace.tsx` (single grid, `active` state), `lib/forms.ts` (`PageRef`, `orderedPages`, `normalizeBooking`, page-tagged errors), `Sidebar.tsx`, `App.tsx`, `forms.css`, `StepsRail.tsx` (only if its props need loosening), `booking-stages.ts`, `details.tsx`, `add-ons.tsx` |
| Moved | the scope body of `PhonePreview.tsx` into `ScopeScreen.tsx` |
| Changed | `pages/Forms.tsx` (service-only selector, §6.11) |
| Removed | `StageTabs.tsx`, `Stage1Editor.tsx` (after its two halves become the page editors), the second `workspace-grid` and `stage-footer` in `FormWorkspace.tsx` |

### 6.10 Acceptance checks

- On Booking forms the sidebar is 72px with icons; the toggle expands it and remembers the choice; other pages are unaffected.
- There is exactly one phone and one editor on the screen at any time.
- Selecting Details · Pricing, Details · Extras, or any Job scope step changes the phone to that page, with the stepper on the right stage.
- Typing in any editor field updates the phone immediately; clicking a heading in the phone focuses its field.
- Every input has a visible label; a blank input shows the live default in grey; Reset appears only on overridden fields.
- After publishing with blanks, the stored schema contains no `''` strings, and the app shows its defaults.
- Next in the phone walks Pricing → Extras → each Job scope step, skipping Extras when it is turned off.
- The preview column is about 34% of the viewport at 1440px and the phone scales to fit without scrolling.

### 6.11 "Booking form for" selector: services only, categories as titles

**File:** `admin-web/src/pages/Forms.tsx` (the `<select id="form-owner">` and `serviceGroups`).

**Request.** Remove the separate category list from the selector. Show the services grouped under their category names, where a category name is only a heading and cannot be selected. Only services are selectable.

**Interpretation.** The request text ends mid-sentence ("the selectable elements should be just the … categories separating the services"). This guide reads it as: *services are selectable; categories are non-selectable headings*. A native `<optgroup label>` is exactly that: a bold, unclickable heading. If you meant the opposite (categories selectable, services hidden), say so; it is a smaller change.

#### Today

```tsx
<select id="form-owner" …>
  <optgroup label="All services">…default owner…</optgroup>
  <optgroup label="Categories">…every category as an option…</optgroup>      {/* remove */}
  {serviceGroups.map(([group, services]) => (
    <optgroup key={group} label={`Services · ${group}`}>…</optgroup>          {/* retitle */}
  ))}
</select>
```

#### After

```tsx
// Forms.tsx

// 1. Group services by category in the catalogue's own category order, not in service iteration order
//    (today the Map is filled while looping services, so group order depends on whichever service comes first).
const serviceGroups = useMemo(() => {
  const services = catalogue?.services ?? [];
  const byCategory = new Map<string, FormOwner[]>();
  for (const service of services) {
    const key = service.categoryId ?? '__none';
    byCategory.set(key, [...(byCategory.get(key) ?? []), service]);
  }
  const ordered = (catalogue?.categories ?? [])
    .filter((category) => byCategory.has(category.id))                 // skip categories with no services
    .map((category) => ({ id: category.id, title: category.name, services: byCategory.get(category.id)! }));
  const loose = byCategory.get('__none');
  return loose ? [...ordered, { id: '__none', title: 'Uncategorised', services: loose }] : ordered;
}, [catalogue]);

// 2. Open on the first service instead of the first category.
setSelectedKey((current) =>
  current ?? (next.services[0] ? ownerKey(next.services[0]) : next.defaultOwner ? ownerKey(next.defaultOwner) : null));

// 3. The select: no "Categories" group, headings are the category names.
<select id="form-owner" className="text-input" value={selectedKey ?? ''} onChange={(e) => setSelectedKey(e.target.value)}>
  {!catalogue && !selected ? <option value="">Loading…</option> : null}
  {catalogue?.defaultOwner ? (
    <optgroup label="All services">
      <option value={ownerKey(catalogue.defaultOwner)}>{catalogue.defaultOwner.name}</option>
    </optgroup>
  ) : null}
  {serviceGroups.map((group) => (
    <optgroup key={group.id} label={group.title}>
      {group.services.map((service) => (
        <option key={ownerKey(service)} value={ownerKey(service)}>
          {service.name}{service.active ? '' : ' (hidden)'}
        </option>
      ))}
    </optgroup>
  ))}
</select>
```

Also update the empty-state copy: `title="Pick a service"`, `detail="Choose a service above to edit the questions customers answer when booking."`.

Keep the "All services" (default form) entry unless you tell me to remove it too; it was not part of the request.

#### What this takes away, and how to keep it manageable

Forms can be owned at three levels: a global default, a category, or a service. Services inherit from their category, then from the default. With categories no longer selectable:

- **Category-level forms can no longer be created or edited from this page.** Existing ones keep working for the services that inherit from them, and the "Inherits v…" chip still shows. To change a shared form, an admin must now edit each service, or use the "All services" default.
- Saving on a service that currently inherits creates that service's **own** form (`publishForm(selected, …)` with a service owner). From then on it no longer follows later changes to its category's form. Show this once, before the first publish on an inheriting service:

```tsx
{source === 'inherited' ? (
  <p className="field-hint">
    This service uses the {inherited?.isDefault ? 'default' : `${selected?.categoryName ?? 'category'}`} form.
    Publishing creates its own copy, which will no longer follow changes to the shared form.
  </p>
) : null}
```

- If you want shared category forms to stay editable, the lowest-cost alternative is a category row that is selectable but visually distinct, which is the thing this request removes. Raise it if category-wide edits matter to your team.

`FormWorkspace`, `blankSchema`, `versionsFor` and `effectiveDefinition` still handle the `category` kind; nothing downstream needs to change, so the category code paths can stay for when this is revisited.

#### Acceptance checks

- The dropdown shows an optional "All services" group, then one heading per category (in category display order), each containing only its services.
- Clicking or arrow-keying onto a category heading does nothing; it cannot be chosen.
- Categories with no services do not appear; services without a category appear under "Uncategorised".
- On first load the first service is selected.
- Hidden (inactive) services are still selectable and marked "(hidden)".

---

## 7. Client app: a failed payment returns to stage 6 of the same booking

**Files:** `client-app/src/app/book/[slug]/review.tsx`, `client-app/src/app/payment/[id].tsx`, `client-app/src/lib/pricing.ts` (draft type), `client-app/src/store/booking.ts`, `client-app/src/store/bookings.ts`.

### 7.1 Root cause

`review.tsx` opens the payment screen like this:

```ts
router.push({ pathname: '/payment/[id]', params: { …, kind: 'balance' } });
```

The payment screen derives its behaviour from `kind`:

```ts
const isBalance = params.kind === 'balance';
const holdsBooking = !isTip && !isBalance && !isDeposit && !isAccount;   // false for checkout
const isBalancePayment = isBalance || isAccount || isDeposit;              // true for checkout
```

So a **first checkout payment is treated as a balance payment on an existing booking**. Consequences, all visible in the file:

1. `anotherMethod()` takes the `isBalancePayment` branch and replaces to `/profile/payments?reopen=1…`. This is the redirect you reported.
2. `holdsBooking` is false, so `markPaymentFailed(bookingId)` never runs and the 30-minute hold and auto-cancel never start.
3. The failure text says "your balance is unchanged" instead of "booking … is held for 30 minutes".
4. By the same reading, a **successful** first payment also reaches the `isBalance` branch and replaces to `/profile/payments` with a "balance-paid" banner instead of `/book/[slug]/confirmed`. Check this on a device before and after; if it is true, this change fixes it too.

> `kind: 'balance'` may have been chosen deliberately so the ledger records a full upfront payment as a balance (`recordBookingPayment` uses `isBalance ? 'balance' : 'deposit'`). So keep `kind` as it is for the ledger and add a separate field that says where the payment started.

### 7.2 Add an origin to the route

```ts
// review.tsx, in the router.push params
origin: 'checkout',
kind: 'balance',        // unchanged: keeps the ledger behaviour
```

```ts
// payment/[id].tsx
const fromCheckout = params.origin === 'checkout';

// A checkout payment holds the booking exactly like the old "new booking" path.
const holdsBooking = fromCheckout || (!isTip && !isBalance && !isDeposit && !isAccount);

// Only genuine later payments from Profile → Payments use the balance drawer flow.
const isBalancePayment = !fromCheckout && (isBalance || isAccount || isDeposit);
```

Every place that used `isBalancePayment` or `isDeposit && !fromPayments` for copy and routing now follows `fromCheckout` first.

**Failure routing.**

```ts
const anotherMethod = () => {
  if (fromCheckout) {
    // Back to stage 6 for THIS booking. `replace` so Back does not return to the dead payment screen.
    router.replace({
      pathname: '/book/[slug]/review',
      params: { slug, resume: bookingId, failed: '1' },
    } as never);
    return;
  }
  /* existing deposit / balance / account branches unchanged */
};
```

**Success routing** (checkout): the existing final branch already goes to `/book/[slug]/confirmed`. Make sure the `isBalance || isAccount || fromPayments` check does not catch it: `fromPayments` is the `params.from === 'payments'` flag (a different thing from `fromCheckout`), so write the condition as `if (!fromCheckout && (isBalance || isAccount || fromPayments))`.

**Copy.**

```tsx
{isTip ? '…tip text…'
 : fromCheckout
   ? `No money left your account. Booking ${bookingId} is held for 30 minutes, then cancelled automatically.`
 : isBalancePayment ? '…balance text…' : '…'}
```

The "Use another method" button label for checkout reads **"Back to payment options"**. The top bar title reads **"Payment"**, not "Pay balance".

### 7.3 Make "return to stage 6" safe: remember the pending booking

When the customer is back on review, pressing Pay must **not create a second booking** (F12). `createBooking` clears its idempotency key after success, so the draft has to remember what it already created.

```ts
// client-app/src/lib/pricing.ts
export type PendingBooking = {
  id: string;            // booking reference, e.g. GBX-4F2A10
  total: number;
  due: number;
  createdAtISO: string;
  /** Hash of everything the server booking was built from. A change means it is stale. */
  fingerprint: string;
};

export type BookingDraft = { /* …existing */ pendingBooking?: PendingBooking };
```

```ts
// client-app/src/lib/draft-fingerprint.ts
/** Cheap, stable hash of the parts of a draft that become the server booking. */
export function draftFingerprint(d: BookingDraft): string {
  const body = JSON.stringify({
    s: d.serviceSlug, det: d.details, a: [...d.addOns].sort(), sch: d.schedule, loc: d.location,
    ans: d.scope?.answers, f: d.scope?.formDefinitionId, promo: d.promoCode,
    media: (d.media?.items ?? []).map((m) => m.id).sort(),
  });
  let h = 5381;
  for (let i = 0; i < body.length; i += 1) h = ((h << 5) + h + body.charCodeAt(i)) | 0;
  return String(h >>> 0);
}
```

```ts
// store/booking.ts
export function setPendingBooking(pending: PendingBooking | undefined): void {
  if (!state.draft) return;
  setDraft({ ...state.draft, pendingBooking: pending });
}
```

```tsx
// review.tsx submit()
const current = getBookingDraft()!;
const pending = current.pendingBooking;
const fresh = pending && pending.fingerprint === draftFingerprint(current);

let bookingId: string; let settledTotal: number; let settledPromo: number; let uploads;
if (fresh) {
  // Same booking, new payment attempt.
  bookingId = pending!.id; settledTotal = pending!.total; settledPromo = 0;
} else {
  // First time, or the customer changed something after the failure: the old hold is obsolete.
  const result = await createBooking(scoped, isQuote ? 0 : total);
  bookingId = result.bookingId;
  settledTotal = Number(result.priceBreakdown?.total ?? 0);
  settledPromo = Number(result.priceBreakdown?.promoDiscount ?? 0);
  rememberUploadTargets(bookingId, result.uploads);
  setPendingBooking({
    id: bookingId, total: settledTotal, due: plan === 'full_now' ? settledTotal : 0,
    createdAtISO: new Date().toISOString(), fingerprint: draftFingerprint(getBookingDraft()!),
  });
}
```

If the fingerprint changed, an older held booking may still exist on the server. Release it with the app's existing cancel call (search `lib/api/bookings.ts` for the cancel function) before creating the new one; if none fits, the 30-minute auto-cancel sweep releases it, and the customer is told so. Clear `pendingBooking` in `resetDraft()` and on the `confirmed` screen (the draft is reset there already).

Alternative if the API's idempotency store keeps keys for at least 30 minutes: derive `attemptKey(draft)` from the fingerprint and stop clearing it on success. Then the server itself returns the same booking for the same draft. Confirm the TTL in `backend/supabase/functions/api/index.ts` first. The client-side `pendingBooking` above works either way.

### 7.4 What the customer sees on return

```tsx
// review.tsx
const params = useLocalSearchParams<{ slug?: string; resume?: string; failed?: string }>();
const pending = draft?.pendingBooking;
const heldUntil = pending ? Date.parse(pending.createdAtISO) + PAYMENT_HOLD_MS : 0;

{params.failed === '1' && pending ? (
  <Banner tone="warning">
    Payment didn’t go through. Booking {pending.id} is held until {timeLabel(heldUntil)}.
    Choose a payment method and try again.
  </Banner>
) : null}
```

- Pre-select the payment method the customer used last (`draft.payment` is already stored).
- The Pay button reads "Pay UGX … and confirm" as before.
- If the hold has expired (`Date.now() > heldUntil` or the booking was auto-cancelled), clear `pendingBooking`; Pay then creates a new booking.
- Hardware Back from review keeps working through `useDraftExit` (stage 6 → stage 5), so editing earlier stages is still possible; a changed fingerprint is handled above.

### 7.5 Acceptance checks

- Decline a MoMo prompt on a new booking: "Use another method" lands on stage 6 of that booking, not on Payments.
- Pressing Pay again does not create a second booking (check the bookings table or the desk list).
- The failed screen says the booking is held for 30 minutes, and `paymentFailedAtISO` is set (auto-cancel works).
- A successful first payment lands on the confirmation screen.
- Balance and deposit payments started from Profile → Payments still return to Payments.
- Editing an earlier stage after a failure and paying creates a fresh booking and releases the old hold.

---

## 8. Client app: the `ExpoCrypto` crash around taking a photo

**Files:** `client-app/src/lib/pkce.ts`, `google-auth.ts`, `hooks/use-google-sign-in.ts`, `app/auth/google-callback.tsx`, `lib/native-module.ts`, `lib/media.ts`, `app/_layout.tsx`.

### 8.1 What the screenshots show

Both screenshots are the same uncaught error: `Cannot find native module 'ExpoCrypto'`. The stack is:

```
requireNativeModule → ExpoCrypto.js → Crypto.js → src/lib/pkce.ts:1 → src/lib/google-auth.ts:8 → src/hooks/use-google-sign-in.ts:5
```

It is thrown while the bundle is being **evaluated**, not when a button is pressed. `pkce.ts` starts with `import * as Crypto from 'expo-crypto'`. Expo Router loads route files up front, and `login.tsx`, `sign-up.tsx` and `auth/google-callback.tsx` import the Google code, so a runtime without the native module fails before any screen draws.

`native-module.ts` was written for exactly this ("a missing module disables the feature instead of crashing the app") and `id.ts`, `device.ts` and `use-place-search.ts` already use it. `pkce.ts` is the one that bypasses it.

Why taking a photo triggers it is an **inference**: on Android the camera app can cause the app process to be killed and recreated, which re-evaluates the bundle and hits the import. Whatever the trigger, the import is the bug. Two underlying environment questions to settle on your phone, because they decide whether Google sign-in can work in that build at all:

- Is the installed **Expo Go** the version for this project's SDK (`expo ~58`)? Expo Go only ships one SDK's native modules. `npx expo install --check` lists mismatches.
- Google sign-in redirects through a deep link and several features (push notifications on Android) do not work in Expo Go. For those, use a development build: `npx expo run:android` or an EAS dev build.

### 8.2 Fix 1: no module-scope native import in PKCE

```ts
// client-app/src/lib/pkce.ts
import { getCrypto } from '@/lib/native-module';

export class GoogleUnavailableError extends Error {
  constructor() { super('Google sign-in needs a newer build of the app.'); this.name = 'GoogleUnavailableError'; }
}

const base64Url = (value: string) => value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** True when this build can do PKCE. The UI uses it to hide the Google button instead of crashing. */
export const canUseGoogle = (): boolean => getCrypto() !== null;

export function createCodeVerifier(): string {
  const crypto = getCrypto();
  if (!crypto) throw new GoogleUnavailableError();
  const bytes = crypto.getRandomBytes(48);
  return base64Url(btoa(String.fromCharCode(...bytes)));
}

export async function createCodeChallenge(verifier: string): Promise<string> {
  const crypto = getCrypto();
  if (!crypto) throw new GoogleUnavailableError();
  const digest = await crypto.digestStringAsync(crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: crypto.CryptoEncoding.BASE64,
  });
  return base64Url(digest);
}
```

Do **not** fall back to `Math.random()` for the verifier. PKCE protects the sign-in code, and a predictable verifier removes that protection. If native crypto is missing, Google sign-in is switched off, and email and phone sign-in keep working.

### 8.3 Fix 2: keep the Google graph off the startup path

```ts
// hooks/use-google-sign-in.ts
const signIn = async (): Promise<void> => {
  if (loading) return;
  setLoading(true);
  try {
    const { signInWithGoogle } = await import('@/lib/google-auth');   // evaluated on tap, not at boot
    const result = await signInWithGoogle();
    /* …unchanged… */
  } catch (error) {
    if (error instanceof Error && error.name === 'GoogleUnavailableError') {
      showMessage('Google sign-in unavailable', 'This version of the app cannot use Google sign-in yet. Use your email or phone instead.');
      return;
    }
    /* …existing message handling… */
  } finally { setLoading(false); }
};

export const googleAvailable = () => require('@/lib/pkce').canUseGoogle();   // for hiding the button
```

```tsx
// app/auth/google-callback.tsx: replace the top-level import
const { finishGoogleSignIn } = await import('@/lib/google-auth');   // inside the effect
```

In `login.tsx` and `sign-up.tsx`, render the "Continue with Google" button only when `googleAvailable()` is true. Also remove `WebBrowser.maybeCompleteAuthSession()` from module scope in `google-auth.ts`'s top level by calling it inside `signInWithGoogle` (web-only; no effect on native).

### 8.4 Fix 3: do not lose the photo if Android recreates the app

When the camera opens, Android may destroy the app's activity. The picked photo is then delivered after restart, and the code must ask for it. `media.ts` never does.

```ts
// media.ts: split ingestion out of pickJobMedia so both paths share it
export async function ingestPickerAssets(
  assets: ImagePicker.ImagePickerAsset[],
  opts: Pick<MediaPickOptions, 'remaining' | 'videosRemaining' | 'existingAssetIds' | 'onProgress'>,
): Promise<{ items: BookingMediaItem[]; errors: string[] }> {
  /* the existing "for (let index = 0; index < assets.length; …)" loop, unchanged */
}

// Android only: a result the system delivered after killing the app mid-capture.
export async function recoverPendingCameraResult(): Promise<ImagePicker.ImagePickerAsset[]> {
  if (Platform.OS !== 'android') return [];
  try {
    const pending = await ImagePicker.getPendingResultAsync();
    if (pending && 'assets' in pending && !pending.canceled && pending.assets?.length) return pending.assets;
  } catch { /* nothing pending */ }
  return [];
}
```

Call it once, after the booking draft has hydrated, from the screen that owns media (Job scope):

```tsx
// scope.tsx
useEffect(() => {
  if (!active) return;
  void recoverPendingCameraResult().then(async (assets) => {
    if (assets.length === 0) return;
    const { items, errors } = await ingestPickerAssets(assets, {
      remaining: jobMedia.maxItems - mediaItems.length,
      videosRemaining: jobMedia.maxVideos - mediaItems.filter((m) => m.kind === 'video').length,
      existingAssetIds: mediaItems.flatMap((m) => (m.assetId ? [m.assetId] : [])),
    });
    if (items.length) addMedia(items);
  });
  // once per mount
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [!!active]);
```

The booking draft is persisted to storage on every change, so after a restart the customer's answers are still there and the recovered photo is attached to them.

### 8.5 Fix 4: a crash should not be a red screen

Export an Expo Router error boundary from the root layout so an unexpected error shows a recoverable screen with a Retry button instead of the developer overlay (production) or a dead app.

```tsx
// app/_layout.tsx
export { ErrorBoundary } from 'expo-router';   // or a branded component with a "Try again" button calling `retry`
```

### 8.6 Tests and checks

- Unit: with `getCrypto` mocked to return `null`, `createCodeVerifier()` throws `GoogleUnavailableError`, and `canUseGoogle()` is false.
- Unit: importing `pkce.ts` with `expo-crypto` mocked to throw does not throw (the import is now lazy through the accessor).
- Manual (Expo Go without the module): the app opens; the login screen shows no Google button; booking and taking a photo work.
- Manual (dev build): Google sign-in works; kill the app while the camera is open (Android developer option "Don't keep activities") and confirm the photo appears on return.

---

## 9. Client app: resuming a draft after the service was updated

**Files:** `client-app/src/app/(tabs)/home.tsx`, `book/[slug]/details.tsx`, `add-ons.tsx`, `scope.tsx`, `review.tsx`, `store/booking.ts`, `lib/booking-scope.ts`, `lib/form-schema.ts`, new `lib/draft-reconcile.ts`, new `lib/stage1-validation.ts`, `backend/supabase/functions/api/index.ts`.

### 9.1 What happens today

- Home's "Continue your booking" card pushes `/book/[slug]/details`, the first stage, which is already what you want.
- But the draft is replayed as saved. Only the Job scope screen refreshes the form, using a cache that is trusted for up to an hour, and it overwrites `formDefinitionId` and `schemaVersion` **without dropping answers** that no longer fit (F15).
- Removed or deactivated extras stay in `draft.addOns`.
- `draft.pricing` (the pricing-mode snapshot) is never refreshed.
- The Stage 1 "Next" button cannot be disabled (F16), and `instructionsRequired` is never read by the app.
- The server catches a stale form only at the very end, in `review.tsx`, by silently merging and retrying.

`lastStep` / `lastStepRoute()` is stored but never used for routing (F18). Since resume always starts at the first page, leave it unused and delete `lastStepRoute` to avoid someone wiring it up later.

### 9.2 Reconcile the draft with the live service

One pure function, easy to test, applied when a draft is resumed:

```ts
// client-app/src/lib/draft-reconcile.ts
import { mergeAnswers, validateAnswers, type FormSchema, type FormValue } from '@/lib/form-schema';
import { schemaForScope } from '@/lib/booking-scope';
import type { BookingDraft, ServicePricing } from '@/lib/pricing';

export type LiveService = {
  definition: { id: string; version: number; schema: FormSchema };
  pricing?: ServicePricing;
  priceLabel?: string;
};

export type Reconciled = { draft: BookingDraft; changed: boolean; notes: string[] };

/** Drop answers whose choice no longer exists, so a removed option cannot satisfy a required question. */
function pruneRemovedOptions(schema: FormSchema, answers: Record<string, FormValue>) {
  const out = { ...answers };
  for (const field of schema.sections.flatMap((s) => s.fields)) {
    if (!('options' in field) || !field.options) continue;
    const ids = new Set(field.options.map((o) => o.id));
    const v = out[field.id];
    if (Array.isArray(v)) out[field.id] = v.filter((x) => ids.has(String(x))) as FormValue;
    else if (typeof v === 'string' && v && !ids.has(v)) delete out[field.id];
  }
  return out;
}

export function reconcileDraft(draft: BookingDraft, live: LiveService): Reconciled {
  const notes: string[] = [];
  const scope = draft.scope;
  const sameForm =
    scope?.formDefinitionId === live.definition.id && scope?.schemaVersion === live.definition.version;

  let next: BookingDraft = draft;

  if (scope && !sameForm) {
    const before = Object.keys(scope.answers ?? {}).length;
    const merged = pruneRemovedOptions(
      live.definition.schema,
      mergeAnswers(schemaForScope(scope), scope.answers ?? {}, live.definition.schema),
    );
    const dropped = before - Object.keys(merged).length;
    const unanswered = Object.keys(
      validateAnswers(live.definition.schema, merged, draft.media?.items.length ?? 0),
    ).length;
    if (dropped > 0) notes.push(`${dropped} earlier answer${dropped === 1 ? '' : 's'} no longer apply.`);
    if (unanswered > 0) notes.push(`${unanswered} question${unanswered === 1 ? '' : 's'} still need an answer.`);

    next = {
      ...next,
      scope: {
        ...scope,
        answers: merged,
        schemaId: live.definition.schema.id,
        schemaVersion: live.definition.version,
        formDefinitionId: live.definition.id,
      },
    };
  }

  // Extras the owner removed or switched off.
  const liveExtras = new Set(
    (live.definition.schema.booking?.extras?.items ?? []).filter((i) => i.active !== false).map((i) => i.id),
  );
  const keptAddOns = next.addOns.filter((id) => liveExtras.has(id));
  if (keptAddOns.length !== next.addOns.length) {
    notes.push(`${next.addOns.length - keptAddOns.length} extra no longer offered, removed from your booking.`);
    next = { ...next, addOns: keptAddOns };
  }

  // Frequency the owner switched off.
  const opt = live.definition.schema.booking?.details?.frequencyOptions?.find((o) => o.id === next.details.frequency);
  if (opt?.enabled === false) {
    next = { ...next, details: { ...next.details, frequency: 'once' } };
    notes.push('The visit frequency you chose is no longer offered; we set it to one time.');
  }

  // Price or pricing mode changed.
  if (live.pricing && JSON.stringify(live.pricing) !== JSON.stringify(next.pricing)) {
    next = { ...next, pricing: live.pricing };
    notes.push(live.priceLabel ? `The price is now ${live.priceLabel}.` : 'The price for this service changed.');
  }

  const changed = next !== draft;
  return { draft: changed ? { ...next, pendingBooking: undefined } : draft, changed, notes };
}
```

> Check that `draft.addOns` really holds the extras' `id` values (it is written by `toggleAddOn(id)` from the add-ons screen); if it stores something else, map accordingly. `pendingBooking` is cleared when anything changed because the held booking no longer matches (see §7.3).

Applied from the entry screen, using the fetch it already makes with `force: true`:

```tsx
// details.tsx
const [notes, setNotes] = useState<string[]>([]);

useEffect(() => {
  if (!slug) return;
  let cancelled = false;
  void loadFormDefinition(slug, { force: true }).then((definition) => {
    if (cancelled || !definition) return;
    registerFormSchema(definition.schema);
    setDetailsConfig(definition.schema.booking?.details);
    /* …existing extras config handling… */

    const current = getBookingDraft();
    if (current?.serviceSlug === slug) {
      const result = reconcileDraft(current, {
        definition,
        pricing: servicePricing(service),
        priceLabel: service ? servicePriceLabel(service) : undefined,
      });
      if (result.changed) { replaceDraft(result.draft); setNotes(result.notes); }
    }
  });
  return () => { cancelled = true; };
}, [slug, service]);
```

`replaceDraft` is a new export of `store/booking.ts` that calls the private `setDraft`. The reconcile is **idempotent**: once the draft carries the live form id and version and the live pricing, the next call returns `changed: false`, so visiting Details again (for example with Back from a later stage) does nothing.

Notice shown on Details when `notes.length > 0`:

```tsx
<Card tone="info">
  <Text style={styles.label}>This service was updated while you were away</Text>
  {notes.map((n) => <Text key={n} style={styles.body}>• {n}</Text>)}
  <Button label="Got it" variant="ghost" onPress={() => setNotes([])} />
</Card>
```

If the fetch fails (offline), `loadFormDefinition` returns the cached definition; the reconcile then runs against the cache and the server's `form_version_stale` check in `review.tsx` remains as the safety net.

### 9.3 Required fields block Next on Stage 1 (greyed button)

Stage 2 already computes errors (`validateAnswers`). Stage 1 has no validation at all, so add it in a shared module that the dashboard preview can also use.

**Important:** the admin toggle "Instructions required" shows as **on** whenever the value is unset (`d.instructionsRequired !== false`), but the app has never enforced it. If the app now treats "unset" as required, every existing service suddenly forces instructions. So the app enforces only an **explicit `true`**, and the admin toggle must show on only when the value is `true`.

```ts
// client-app/src/lib/stage1-validation.ts   (relative imports only; shared with the admin)
import type { BookingDetailsConfig } from './form-schema';

export type DetailsInput = { instructions?: string };

export function validateDetails(
  details: DetailsInput,
  config: BookingDetailsConfig | undefined,
): Record<'instructions', string> | Record<string, never> {
  const errors: Record<string, string> = {};
  const shown = config?.showInstructions !== false;
  if (shown && config?.instructionsRequired === true && !(details.instructions ?? '').trim()) {
    errors.instructions = 'Tell us what the cleaner should know to continue.';
  }
  return errors;
}
```

```tsx
// details.tsx
const errors = validateDetails(details, detailsConfig);
const blocked = Object.keys(errors).length > 0;
const [touched, setTouched] = useState(false);

const onNext = () => {
  if (blocked) { setTouched(true); return; }
  /* existing navigation */
};

<SummaryBar … disabled={blocked} onPress={onNext} />

{(touched || notes.length > 0) && errors.instructions ? (
  <Text style={styles.error} accessibilityLiveRegion="polite">{errors.instructions}</Text>
) : null}
```

Admin side (`DetailsPageEditor`): `checked={d.instructionsRequired === true}`. Tell the team that existing services will now show this toggle off, which is what the app has been doing all along.

For Stage 2, confirm `scope.tsx` passes `disabled` to its `SummaryBar`. From the code read for this guide, the block shows `actionLabel` and `onPress` for it but I did not see a `disabled` prop. It should be:

```tsx
<SummaryBar … disabled={Object.keys(stepErrors).length > 0 || (isLastStep && missingSlot)} />
```

`SummaryBar` already accepts `disabled`; check that `Button` renders the grey state for it.

**Defence in depth.** In `review.tsx`, before creating or paying, re-run both validations; if any fail, `router.replace('/book/[slug]/details')` with the notice, rather than relying on the server. In the existing `form_version_stale` retry, after merging, run `validateAnswers`; if it reports errors, route to the scope step instead of retrying blindly.

### 9.4 Server: enforce what the app enforces

Where `POST /bookings` builds `detailsSnapshot`, reject a missing required instruction. This protects against old app versions and any other client.

```ts
const detailsCfg = serverForm.schema?.booking?.details;
if (detailsCfg?.showInstructions !== false && detailsCfg?.instructionsRequired === true
    && !String(details?.instructions ?? '').trim()) {
  await cleanup();
  return fail(c, 400, 'details_required', 'Tell us what the cleaner should know before booking.');
}
```

The client's `rejectionFor(cause)` should map `details_required` to a message and navigate back to Details.

### 9.5 Tests

`client-app/src/lib/__tests__/draft-reconcile.test.ts` (pure, no renderer):

- Same form id and version, same price → `changed: false`, same object returned.
- A new required question → answers kept, `validateAnswers` reports it, note mentions "still need an answer".
- A field removed or its type changed → that answer dropped.
- A choice option removed → that value removed (a required question becomes unanswered again).
- An extra removed → `addOns` pruned and noted.
- A frequency switched off → falls back to one time.
- Price changed → `pricing` replaced and noted; `pendingBooking` cleared.
- Running `reconcileDraft` twice gives `changed: false` the second time.

`stage1-validation.test.ts`: unset and `false` do not require; `true` requires a trimmed non-empty value; `showInstructions: false` never requires.

### 9.6 Acceptance checks

- Start a booking, leave the app, add a required question and a required "instructions" setting in the dashboard, then resume from Home.
- The app opens on Details (stage 1, first page), shows what changed, and **Next is grey** until instructions are filled.
- On Job scope the new question is present and Next is grey until it is answered.
- Removed extras and options are gone; a price change is shown.
- Answers to unchanged questions are still there.
- A draft with no changes resumes silently, with no notice.

---

## 10. Database migrations

Follow the existing naming (`YYYYMMDDHHMMSS_name.sql`) and put these after the latest one (`20261206094000_snapshot_per_service.sql`). Run `supabase db reset` locally, then regenerate `admin-web/src/lib/database.types.ts`.

### 10.1 `20261207100000_eligible_technicians.sql`

Everything the technician picker needs, built on the objects that already exist: `technician_profiles`, `technician_skills`, `services.required_skill_id`, `booking_items`, `job_assignments` and `technician_schedule_conflict()` (which already applies the 30-minute turnaround).

```sql
-- A technician's name for use in error text, never their id.
create or replace function public.technician_label(p_id uuid)
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select tp.display_name from public.technician_profiles tp where tp.user_id = p_id),
    'That technician'
  );
$$;

-- Who may be put on a booking, and why not for everyone else.
create or replace function public.eligible_technicians(
  p_booking uuid,
  p_strict boolean default false      -- true: also exclude anyone holding ANY other open job
)
returns table (
  technician_id uuid,
  display_name  text,
  phone         text,
  active        boolean,
  qualified     boolean,
  busy_with     text,                  -- reference of the overlapping booking, if any
  eligible      boolean,
  reason        text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking  public.bookings;
  v_required uuid[];
begin
  if not public.has_capability('assign_jobs') then
    raise exception 'not allowed to assign technicians' using errcode = '42501';
  end if;

  select * into v_booking from public.bookings where id = p_booking;
  if v_booking.id is null then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;

  -- Skills required by every service on the booking (services with none add nothing).
  select coalesce(array_agg(distinct s.required_skill_id) filter (where s.required_skill_id is not null), '{}')
    into v_required
  from public.booking_items bi
  join public.services s on s.id = bi.service_id
  where bi.booking_id = p_booking;

  return query
  select
    tp.user_id,
    tp.display_name,
    p.phone,
    (tp.active and p.status = 'active')                                        as active,
    (cardinality(v_required) = 0 or not exists (                               -- holds EVERY required skill
        select 1 from unnest(v_required) r(skill_id)
        where not exists (
          select 1 from public.technician_skills ts
          where ts.technician_id = tp.user_id and ts.skill_id = r.skill_id)
    ))                                                                         as qualified,
    c.conflict_reference                                                       as busy_with,
    ( tp.active and p.status = 'active'
      and (cardinality(v_required) = 0 or not exists (
            select 1 from unnest(v_required) r(skill_id)
            where not exists (
              select 1 from public.technician_skills ts
              where ts.technician_id = tp.user_id and ts.skill_id = r.skill_id)))
      and c.conflict_reference is null
      and (not p_strict or o.other_open is null)
    )                                                                          as eligible,
    case
      when not (tp.active and p.status = 'active') then 'Off the active roster'
      when cardinality(v_required) > 0 and exists (
             select 1 from unnest(v_required) r(skill_id)
             where not exists (
               select 1 from public.technician_skills ts
               where ts.technician_id = tp.user_id and ts.skill_id = r.skill_id))
                                                  then 'Missing a required skill'
      when c.conflict_reference is not null       then 'Booked on ' || c.conflict_reference
      when p_strict and o.other_open is not null  then 'Has another open job'
      else null
    end                                                                        as reason
  from public.technician_profiles tp
  join public.profiles p on p.id = tp.user_id
  left join lateral public.technician_schedule_conflict(
    tp.user_id, v_booking.scheduled_start, v_booking.scheduled_end, p_booking
  ) c on true
  left join lateral (
    select ja.id as other_open
    from public.job_assignments ja
    join public.bookings bk on bk.id = ja.booking_id
    where ja.technician_id = tp.user_id
      and ja.status <> 'removed'
      and bk.id <> p_booking
      and bk.status not in ('completed', 'cancelled')
    limit 1
  ) o on true
  order by tp.display_name;
end;
$$;

revoke all on function public.technician_label(uuid) from public;
revoke all on function public.eligible_technicians(uuid, boolean) from public;
grant execute on function public.technician_label(uuid) to authenticated;
grant execute on function public.eligible_technicians(uuid, boolean) to authenticated;
```

Then, in the same migration, **re-issue** `assign_booking_team` (latest: `20261128203000`) and `assign_technician` (latest: the turnaround migration `20261128200000` or any later one that redefines it) with only the error text changed:

```sql
raise exception '% is not on the active roster', public.technician_label(p_technician);
raise exception '% is not available for assignment', public.technician_label(v_member);
raise exception '% is already booked on %', public.technician_label(v_member), v_conflict.conflict_reference;
```

Copy each function body verbatim from its newest definition; do not retype it. Check `booking_status` has the values `completed` and `cancelled` (the conflict function already compares against `'cancelled'`).

Notes:

- The skill requirement is also worth enforcing **inside the assign RPCs**, not only in the picker, so a stale browser tab or another client cannot assign an unqualified technician. Add the same `qualified` test there and raise `'% is not qualified for this service'` with `technician_label`. The picker alone only hides people; it does not protect.
- `technician_availability` (a table of availability windows) is read by no RPC today, so neither assignment nor this function honours it. If those windows are meant to block assignment, add a `not exists` against it as a follow-up; confirm the intended meaning first.
- `skills.max_daily_hours` exists but nothing enforces it either. Out of scope here.

### 10.2 `20261207100100_start_support_chat.sql`

RLS already lets the desk insert conversations and messages (`is_desk()`), so two client inserts would work, but `customer_id` is `unique`, so a race with the customer opening their own chat would fail. A single function makes it atomic and applies the "active chat" rule on the server.

```sql
create or replace function public.start_support_chat(
  p_customer uuid,
  p_message  text,
  p_category public.support_category default 'other',
  p_subject  text default null
)
returns table (conversation_id uuid, reference text, created boolean, sent boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := public.my_profile_id();
  v_body  text := btrim(coalesce(p_message, ''));
  v_conv  public.support_conversations;
  v_new   boolean := false;
  v_has   boolean;
begin
  if not public.is_desk() then
    raise exception 'only the support desk can start a chat' using errcode = '42501';
  end if;
  if v_body = '' then
    raise exception 'write the first message before starting the chat' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_customer) then
    raise exception 'customer not found' using errcode = 'P0002';
  end if;

  insert into public.support_conversations (customer_id, category, subject)
  values (p_customer, p_category, nullif(btrim(coalesce(p_subject, '')), ''))
  on conflict (customer_id) do nothing
  returning * into v_conv;

  v_new := v_conv.id is not null;

  if not v_new then
    select * into v_conv from public.support_conversations
    where customer_id = p_customer for update;

    select exists (select 1 from public.support_messages where conversation_id = v_conv.id) into v_has;

    -- Already an active chat: do not send, tell the caller so it can open that chat instead.
    if v_has and v_conv.status <> 'resolved' then
      return query select v_conv.id, v_conv.reference, false, false;
      return;
    end if;

    -- Resolved or empty: reuse the single row for this customer.
    update public.support_conversations
       set status = 'open',
           category = p_category,
           subject = coalesce(nullif(btrim(coalesce(p_subject, '')), ''), subject)
     where id = v_conv.id;
  end if;

  insert into public.support_messages (conversation_id, sender_id, body)
  values (v_conv.id, v_actor, v_body);
  -- The existing support-message trigger sets last_message_at and moves the status to
  -- 'waiting_on_customer' for a desk message; nothing more to do here.

  return query select v_conv.id, v_conv.reference, v_new, true;
end;
$$;

revoke all on function public.start_support_chat(uuid, text, public.support_category, text) from public;
grant execute on function public.start_support_chat(uuid, text, public.support_category, text) to authenticated;
```

Check the trigger around line 463 of `20261124120000_phase2_core.sql` before relying on that comment: it is the one that picks `waiting_on_customer` when the sender is desk.

### 10.3 Optional: indexes the new reads use

```sql
-- Drawer / PDF read one booking's snapshots; the admin currently reads all of them.
create index if not exists booking_form_snapshots_booking_idx
  on public.booking_form_snapshots (booking_id);

-- eligible_technicians: busy lookup by technician.
create index if not exists job_assignments_technician_active_idx
  on public.job_assignments (technician_id, booking_id) where status <> 'removed';
```

Check `\d` first; the earlier migrations may already create equivalents.

---

## 11. Dashboard: "Start chat" on the Customer modal

**Files:** `admin-web/src/pages/Customers.tsx`, `admin-web/src/lib/support.ts`, `admin-web/src/pages/Support.tsx`, `admin-web/src/App.tsx`, migration §10.2.

### 11.1 What exists

- The customer modal has a **Send follow-up** button that only calls `notify('Follow-up message queued…')` (F9). Nothing is sent.
- The support inbox is one conversation per customer (`customer_id` unique). The client app opens that row on first use.
- `loadSupportQueue` hides conversations the customer never wrote in, so a chat that staff start would **not appear** in Support (F10). That must be changed or the feature will look broken.

### 11.2 When the button shows

| Customer's chat | Button |
|---|---|
| No conversation, or one with no messages | **Start chat** |
| A conversation that was resolved | **Start chat** (reopens the same thread; the API reuses the single row) |
| Active: not resolved, at least one message | **Open chat** (jumps to it). Drop this if you want nothing shown when a chat exists. |

### 11.3 Data

```ts
// admin-web/src/lib/support.ts
export type CustomerChat = { id: string; status: SupportStatus; hasMessages: boolean } | null;

export async function loadCustomerChat(customerId: string): Promise<CustomerChat> {
  const { data, error } = await supabase
    .from('support_conversations')
    .select('id, status, support_messages(count)')
    .eq('customer_id', customerId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const count = (data.support_messages as unknown as { count: number }[] | null)?.[0]?.count ?? 0;
  return { id: data.id, status: data.status as SupportStatus, hasMessages: count > 0 };
}

export const isActiveChat = (chat: CustomerChat) =>
  Boolean(chat && chat.hasMessages && chat.status !== 'resolved');

export async function startSupportChat(input: {
  customerId: string; message: string; category?: SupportCategory; subject?: string;
}): Promise<{ conversationId: string; reference: string; created: boolean; sent: boolean }> {
  const { data, error } = await supabase.rpc('start_support_chat', {
    p_customer: input.customerId,
    p_message: input.message,
    p_category: input.category ?? 'other',
    p_subject: input.subject ?? null,
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return { conversationId: row.conversation_id, reference: row.reference, created: row.created, sent: row.sent };
}
```

### 11.4 The modal

```tsx
// Customers.tsx, inside the customer modal
const [chat, setChat] = useState<CustomerChat | undefined>(undefined);   // undefined = still loading
const [composing, setComposing] = useState(false);
const [draft, setDraft] = useState('');
const [category, setCategory] = useState<SupportCategory>('other');
const [starting, setStarting] = useState(false);
const [startError, setStartError] = useState<string | null>(null);

useEffect(() => {
  if (!customer) return;
  let alive = true;
  setChat(undefined); setComposing(false); setDraft(''); setStartError(null);
  loadCustomerChat(customer.id).then((c) => alive && setChat(c)).catch(() => alive && setChat(null));
  return () => { alive = false; };
}, [customer?.id]);

const start = async () => {
  if (!customer || !draft.trim() || starting) return;
  setStarting(true); setStartError(null);
  try {
    const result = await startSupportChat({ customerId: customer.id, message: draft.trim(), category });
    if (!result.sent) {                       // someone else started one a moment ago
      notify(`${customer.name} already has an active chat.`);
    } else {
      notify(`Chat started with ${customer.name}.`);
    }
    onOpenChat(result.conversationId);        // App switches to Support with this thread open
  } catch (error) {
    setStartError(error instanceof Error ? error.message : 'Could not start the chat.');
  } finally { setStarting(false); }
};
```

```tsx
// next to the existing Send follow-up button
<Button icon="message" onClick={() => notify('…existing follow-up…')}>Send follow-up</Button>

{chat === undefined ? <Button disabled>Checking chat…</Button>
 : isActiveChat(chat) ? <Button icon="message" onClick={() => onOpenChat(chat!.id)}>Open chat</Button>
 : <Button icon="message" variant="primary" onClick={() => setComposing(true)}>Start chat</Button>}

{composing ? (
  <div className="start-chat">
    <Field label="First message" hint={`Sent to ${customer.name} in the app’s Help chat.`}>
      <textarea className="textarea" rows={4} autoFocus value={draft} maxLength={1000}
        placeholder={`Hi ${firstName(customer.name)}, this is Gabfix support. …`}
        onChange={(e) => setDraft(e.target.value)} />
    </Field>
    <Field label="Topic">
      <select className="text-input" value={category} onChange={(e) => setCategory(e.target.value as SupportCategory)}>
        <option value="other">General</option><option value="booking">Booking</option>
        <option value="payment">Payment</option><option value="service">Service</option>
        <option value="account">Account</option>
      </select>
    </Field>
    {startError ? <p className="form-error">{startError}</p> : null}
    <div className="modal-actions">
      <Button onClick={() => setComposing(false)}>Cancel</Button>
      <Button variant="primary" disabled={!draft.trim() || starting} onClick={() => void start()}>
        {starting ? 'Sending…' : 'Send and open chat'}
      </Button>
    </div>
  </div>
) : null}
```

Use the same `Button`, `Field` and class names already used in `Customers.tsx`; the snippet shows structure only. Show nothing for customers who have no `auth_user_id` (walk-ins created by staff); they cannot sign in to read a chat, so disable the button with the hint "This customer has no app account."

### 11.5 Jump to the thread in Support

```tsx
// App.tsx
const [supportFocus, setSupportFocus] = useState<string | null>(null);
const openChat = (conversationId: string) => { setSupportFocus(conversationId); setPage('support'); };

<CustomersPage … onOpenChat={openChat} />
<SupportPage … focusConversationId={supportFocus} onFocusHandled={() => setSupportFocus(null)} />
```

```tsx
// Support.tsx
useEffect(() => {
  if (!focusConversationId) return;
  void refresh().then(() => setSelectedId(focusConversationId));   // wait for the queue so the thread exists
  onFocusHandled();
}, [focusConversationId]);
```

### 11.6 Make staff-started chats appear in the inbox

In `loadSupportQueue`, the code collects the set of conversations in which the customer has written. Change that rule to "has any message":

```ts
// before: answered = conversations with ≥1 message whose sender is the customer
// after:  keep a conversation when it has any message at all
const visible = conversations.filter((c) => messageCountByConversation.get(c.id));
```

Keep the "needs reply" counter based on `status = 'open'` (customer last spoke), not on visibility. A desk-started chat is `waiting_on_customer`, so it will not inflate the reply queue.

### 11.7 The customer's side

The customer opens Help → chat in the app and sees the staff message. Two follow-ups worth doing, neither blocks this feature:

- **A push notification.** Booking status changes already trigger pushes through `20261127170000_booking_status_push.sql`. There is no equivalent for `support_messages`, so a staff-started chat is silent until the customer opens Help. Mirror that migration for inserts where the sender is desk.
- **An unread dot.** `last_read_by_customer_at` vs `last_message_at` already exists; show a dot on the Help entry when the latter is newer.

### 11.8 Acceptance checks

- A customer who never contacted support shows **Start chat**; sending creates the conversation, and the Support page opens on it.
- That thread appears in the Support list even though the customer has not replied.
- A customer with an open thread shows **Open chat** and no Start button.
- A customer whose thread is resolved shows **Start chat**; sending reopens the same thread (no duplicate row).
- Two staff pressing Start at once end with one thread and one first message (the second gets "already has an active chat").
- A staff role without `is_desk()` (for example a technician) gets a permission error.

---

## 12. Test plan and rollout

### 12.1 Automated

| Area | Test | Where |
|---|---|---|
| Payment routing | `origin: 'checkout'` failure replaces to review with the booking id; a balance payment from Payments still returns to Payments | `client-app/src/app/payment/__tests__` (or extract `failureRoute()` as a pure function and test that) |
| Duplicate booking | Second Pay with an unchanged fingerprint skips `createBooking`; a changed fingerprint creates a new booking and clears `pendingBooking` | `store/__tests__` |
| Reconcile | the cases listed in §9.5 | `lib/__tests__/draft-reconcile.test.ts` |
| Stage 1 validation | `instructionsRequired` rules | `lib/__tests__/stage1-validation.test.ts` |
| PKCE | with native crypto missing, `createCodeVerifier` throws `GoogleUnavailableError`; module import does not throw | `lib/__tests__/pkce.test.ts` |
| Defaults | `pick('', fallback)` and `pick('  ', fallback)` return the fallback | `lib/__tests__/stage1-defaults.test.ts` |
| Admin snapshot | `buildScopeGroups` returns unanswered visible questions, skips hidden conditional ones, prefixes multi-service groups | `admin-web/src/lib/snapshot.test.ts` |
| Admin forms | `normalizeBooking` drops blank strings and keeps `false`/`0`; `orderedPages` skips Extras when disabled | `admin-web/src/lib/forms.test.ts` |
| SQL | `eligible_technicians`: unqualified, off-roster, overlapping (including the 30-minute gap) and strict mode; `start_support_chat`: new, existing-active, resolved, non-desk | `backend/tests` (pgTAP or the existing harness) |

### 12.2 Manual device checks (client)

1. Expo Go without `ExpoCrypto`: app boots; no Google button; photo capture works.
2. Dev build: Google sign-in works; camera + "Don't keep activities" recovers the photo.
3. Fail a payment on a new booking → stage 6, same booking, 30-minute notice; pay again → one booking only.
4. Resume an old draft after editing the service in the dashboard → Details first, notice shown, Next greyed until the new required field is filled.

### 12.3 Rollout order and safety

1. **Client crash and payment fixes** ship first (they are bug fixes and need no dashboard change). Old builds keep working because the payment screen change is additive (`origin`).
2. **Migrations next**, additive only (new functions, optional indexes). The re-issued assign functions change error text only; run the existing assignment tests.
3. **Dashboard bookings and customers** after the migrations. The picker depends on `eligible_technicians`, so deploy the SQL first or the drawer will show an error state (by design).
4. **Resume reconciliation and Stage 1 validation** after the dashboard toggle change (`instructionsRequired === true`), and tell admins the toggle now reads off for services where it was unset.
5. **Forms workspace** last. It is the largest UI change and independent of everything else. Feature-flag it for one release (`localStorage.gabfix.forms = 'legacy'` keeps the old page) so you can compare.

---

## 13. Optimisation plan from the current state of the code

Each item names the evidence in the repository, the change, and the cost. Items marked **measure first** rest on structure I could read but not on runtime numbers, since nothing was run. Do the baseline in §13.1 before and after each change so the effect is a number, not a guess.

### 13.1 Baseline (30 minutes, do this first)

| What | How | Target to aim for |
|---|---|---|
| Console first load | Chrome DevTools → Network, hard reload on Bookings, note total transferred and `Finish` time | Under 1.5 MB and 2 s on office Wi-Fi |
| Refresh after an action | Performance tab around "Assign technician" | Under 500 ms to UI updated |
| Drawer open | `performance.mark` on click → first paint of Job details | Under 300 ms |
| Table sizes | `select relname, pg_size_pretty(pg_total_relation_size(oid)) from pg_class where relname in ('booking_form_snapshots','booking_media','payments','bookings','job_assignments','support_messages');` | Know which table dominates |
| Bundle | `cd admin-web && npx vite build` and read the chunk sizes; `npx vite-bundle-visualizer` | Main chunk under 500 kB gzip |
| Client startup | Cold start on the lowest-end Android you support, time to the login screen | Under 3 s |

### 13.2 Admin dashboard

| # | Finding (evidence) | Change | Effort / risk |
|---|---|---|---|
| **A1** | `loadConsoleData` makes **17 table reads** (`bookings`, `booking_items`, `booking_media`, `booking_form_snapshots`, `payments`, `payment_intents`, `profiles`, `job_assignments`, `technician_profiles`, `addresses`, `inspections`, `cash_disputes`, `cash_handovers`, `promo_codes`, `rate_card`, `operations_settings`). The only `.limit()` in the file is a `limit(1)` elsewhere, so everything is loaded for all time. | Load **open work plus a recent window** up front (not completed or cancelled, or the last 60 days). Fetch older rows on demand with pagination. Move page-specific tables (`promo_codes`, `rate_card`, `cash_*`, `inspections`) behind the page that uses them. | M / low. **Measure first** to confirm the payload. |
| **A2** | Every realtime change triggers a full reload (`live.ts` debounces 1.2 s then calls `refresh`), and about ten action handlers in `App.tsx` also `await refresh()`. | Two steps. (1) Patch state from the realtime payload (`payload.new` / `payload.old`) for `bookings` and `job_assignments`, the busiest tables. (2) After an action, refetch only that booking (`loadBooking(id)`) and merge it. Keep a full refresh on reconnect and every few minutes as a safety net. | M / medium (stale-state bugs if merging is wrong; cover with tests) |
| **A3** | Line 213 of `queries.ts` calls `createSignedUrls(…, 60 * 60)` for **every media row on every refresh**. | Sign lazily when a drawer opens, for that booking's paths only, and cache by path for about 50 minutes. | S / low |
| **A4** | `booking_form_snapshots` is read for all bookings, and each row carries the entire frozen schema in `questions` (the heaviest column by structure). | Drop it from `loadConsoleData`; load one booking's snapshots when its drawer opens (`.eq('booking_id', id)`), which §4 already needs. **Measure first** with the size query. | S / low |
| **A5** | One bundle: only `PrivacyPolicy` is `lazy()` in `main.tsx`. `Catalogue.tsx` (1,393 lines), `Quotes.tsx` (760), `Costs.tsx` (642) and the forms workspace ship to everyone. | `React.lazy` every page in `App.tsx` with a `<Suspense>` fallback; `jspdf` is already lazy in §4.6. Pages the signed-in role cannot see are never downloaded. | S / low |
| **A6** | CSS: `styles.css` 4,703 lines, `theme.css` 3,029, `forms.css` 1,247. Rules are duplicated across files (for example `.booking-detail-grid` is defined in more than one). | Consolidate by feature, delete dead rules (run a coverage pass in DevTools → Coverage across the main pages), and keep tokens in one place. Do it as part of §3 and §6, which rewrite those blocks anyway. | M / low-medium (visual regressions; review each page) |
| **A7** | Lookups inside the bookings mapping use `find`/`filter` (seven in `queries.ts`). | Build `Map`s keyed by booking id once and read from them, which is linear. **Measure first**; with a few hundred bookings this may not show. | S / low |
| **A8** | `Catalogue.tsx` at 1,393 lines mixes list, category editor, service editor, image upload and drafts. | While doing §3, extract `ServiceEditor`, `CategoryEditor`, `useCatalogueEditor` and the defaults module. Smaller files also make the lazy chunk smaller. | M / low |
| **A9** | `Field` wraps its children in a `<label>`; list editors and segmented controls inside it make a label click focus the first control and confuse screen readers. | Add `as="div"` and `htmlFor` support to `Field` (used in §3.4 and §6.7). | S / low |
| **A10** | Hard-coded `2026-11-20` / `2026-11-21` in `Bookings.tsx` and a stats strip. | §5.7. | S / low |
| **A11** | Three stray backups: `backend/tests/api-contract.test.mjs.bak`, `client-app/src/lib/__tests__/pricing.test.ts.bak`, `client-app/src/lib/receipt-export.ts.bak`. | Delete (they are in git history) and add `*.bak` to `.gitignore`. | XS / none |

### 13.3 Client app

| # | Finding (evidence) | Change | Effort / risk |
|---|---|---|---|
| **C1** | `store/booking.ts` calls `writeAccountCache(STORAGE_KEY, draft)` on every draft change, with no debounce (`persist`, lines around 38 and 123). The draft holds answers, media items and schedule, so typing in an instructions box serialises and writes the whole draft per keystroke. | Debounce writes (about 400 ms) and flush immediately on `AppState` → `background`/`inactive`, on navigation, and before `createBooking`. Keep the synchronous write for explicit milestones (stage change). | S / medium: a missed flush loses input, so test with the camera-restart case from §8.4 |
| **C2** | `review.tsx` is 1,305 lines and `store/bookings.ts` 665, holding payment plan, promo, submit, upload and failure handling together. §7 changes the most sensitive part of it. | Before touching it, extract pure helpers: `useBookingSubmit` (create or reuse booking, uploads), `usePaymentPlan`, `failureRoute()`. Then test them (§12.1). | M / medium |
| **C3** | Form definitions are cached for up to an hour (`loadFormDefinition` TTL), so a service edited minutes ago can be missed. §9 forces a fetch on Details. | Replace the blind refetch with a **cheap version probe**: `select id, version from form_definitions … limit 1` and fetch the full schema only when it differs from the cached one. Saves bandwidth on every Details visit and keeps freshness. | S / low |
| **C4** | Native modules imported at module scope break startup (the `ExpoCrypto` crash). `native-module.ts` exists, but `pkce.ts` bypassed it. | After §8, run `grep -rn "from 'expo-" client-app/src \| grep -v native-module` and list every route-reachable module that imports a native package at the top. Move each behind the accessor or a dynamic `import()` where the feature is optional. | S / low |
| **C5** | No root error boundary. | `export { ErrorBoundary } from 'expo-router'` in `app/_layout.tsx` (or a branded one); add crash reporting if you do not have it. | XS / none |
| **C6** | `lastStepRoute()` and `lastStep` are dead code. | Delete as part of §9. | XS / none |
| **C7** | 31 test files across the repo, none for the flows changed here. | Add the tests in §12.1; add a CI step running `tsc --noEmit` and the tests for both apps if there is none. | M / none |

### 13.4 Backend and database

| # | Finding | Change | Effort / risk |
|---|---|---|---|
| **B1** | A second `POST /bookings` for the same draft creates a second booking because the attempt key is cleared after success (F12). | The client-side `pendingBooking` in §7.3 is the fix. For defence, make the server reject a new pending booking for the same customer, service and start time within a few minutes, or honour the idempotency key for 30 minutes. | S / low |
| **B2** | The new reads and the eligibility function scan `job_assignments` and `booking_form_snapshots` by booking and technician. | §10.3 indexes (check existing ones first). | XS / low |
| **B3** | Each booking snapshot copies the complete form schema into `questions`. | **Only if the size query shows it dominates:** store `form_definition_id` and read the immutable version row instead of copying. Verify versions are never edited in place (restore should create a new version). Until then keep the copy; it is what guarantees history is frozen. | M / high: do last, if at all |
| **B4** | Assignment rules live in RPCs, and the picker would otherwise duplicate them. | §5.1 and §10.1: one source of truth, plus skill enforcement inside the assign RPC. | M / low |

### 13.5 Suggested order

1. **Days 1 to 2 (quick wins, no user-visible risk):** A3, A4, A5, A10, A11, C5, C6, B2, and the baseline in §13.1.
2. **Week 1 (with the features):** C1, C3, C4, A9, plus A8 and A6 while the catalogue and forms screens are rewritten.
3. **Week 2:** A1, A2 (the largest dashboard payoff), C2, C7, B1.
4. **Only if measurements justify it:** A7, B3.

---

## 14. Open questions and things to confirm

These were not decidable from the code alone. Each has a default already used in this guide.

| # | Question | Default used | Where it matters |
|---|---|---|---|
| Q1 | Which Expo Go (or dev build) is on the test phone, and is it the build for SDK `~58`? | Assume a mismatch or an Expo Go without `ExpoCrypto`; the fix works either way. | §8 |
| Q2 | Does the ledger need `kind: 'balance'` for a first full payment at checkout? | Yes: keep `kind`, add `origin`. | §7.2 |
| Q3 | Do category-level forms still need editing from the dashboard? | They become unreachable from the selector. | §6.11 |
| Q4 | Multi-service bookings: must a technician hold **all** required skills, or any? | All. | §5.3, §10.1 |
| Q5 | "Not already assigned to a job": overlapping window, or any open job? | Overlapping; strict mode is a flag. | §5.3 |
| Q6 | Where are the promo code and the "pay now / after service" choice stored for finished bookings? | Not added to the drawer until confirmed. | §4.4 |
| Q7 | What is the real client fallback for the service area chip? | Left as a placeholder to verify. | §3.5 |
| Q8 | Are `draft.addOns` ids the extras' `id`s? | Assumed yes. | §9.2 |
| Q9 | Should `technician_availability` windows block assignment? | Not enforced today; left alone. | §10.1 |
| Q10 | Should staff-started chats send a push to the customer? | Recommended, not included. | §11.7 |
| Q11 | Should "Send follow-up" keep its current (non-sending) behaviour? | Left as is; Start chat is the first button that reaches the customer. Consider routing it through `start_support_chat` with a template. | §11 |

---

## Appendix A: files touched, by feature

| Feature | Admin web | Client app | Backend |
|---|---|---|---|
| Wide service modal (§3) | `ui.tsx`, `Catalogue.tsx`, `forms.css`, new `lib/catalogue-defaults.ts`, `ServicePreview.tsx` | | |
| Drawer, all stages, PDF (§4) | `queries.ts`, `snapshot.ts`, `types.ts`, `BookingDetailsDialog.tsx`, new `lib/booking-pdf.ts`, CSS | | optional index |
| Technicians, toasts, jobs default, sort (§5) | `queries.ts`, `BookingDetailsDialog.tsx`, `Bookings.tsx`, `App.tsx`, new `lib/names.ts`, `types.ts` | | `eligible_technicians`, `technician_label`, assign RPCs |
| Forms workspace (§6) | `App.tsx`, `Sidebar.tsx`, `FormWorkspace.tsx`, `PhonePreview.tsx` → shell + screens, `Stage1Editor.tsx` → two editors, `StepsRail.tsx`, `lib/forms.ts`, `Forms.tsx`, `forms.css`, new `PagesRail`, `PhoneShell`, `PreviewPane`, `DetailsScreen`, `ExtrasScreen`, `ScopeScreen`, `DefaultableField` | new `lib/stage1-defaults.ts`; `booking-stages.ts`, `details.tsx`, `add-ons.tsx` use it | |
| Payment failure to stage 6 (§7) | | `review.tsx`, `payment/[id].tsx`, `lib/pricing.ts`, `store/booking.ts`, new `lib/draft-fingerprint.ts` | optional duplicate guard |
| ExpoCrypto and photo recovery (§8) | | `pkce.ts`, `google-auth.ts`, `use-google-sign-in.ts`, `auth/google-callback.tsx`, `login.tsx`, `sign-up.tsx`, `media.ts`, `scope.tsx`, `_layout.tsx` | |
| Resume reconciliation (§9) | `DetailsPageEditor` toggle reads `=== true` | new `lib/draft-reconcile.ts`, `lib/stage1-validation.ts`; `details.tsx`, `scope.tsx`, `review.tsx`, `store/booking.ts` | `index.ts` (`details_required`) |
| Customer Start chat (§11) | `Customers.tsx`, `support.ts`, `Support.tsx`, `App.tsx` | | `start_support_chat` (+ optional push trigger) |
