# booking.md — Editable service summary, two-stage booking form, dynamic booking drawer

Reviewed against `gabfix-eco-main` (client-app, admin-web, backend/supabase). File paths below are relative to the repo root. Snippets are written against the current code and are meant to be applied in the order in section 11.

---

## 0. Goals

1. The **service summary page** (the page with *Book now* / *Get a quote*) is fully editable from the dashboard. **Pricing**, **Popular extras** and **Questions** are removed.
2. Bulleted fields are edited as bullets in the dashboard, not as newline text.
3. The booking form editor works in **two stages**: Stage 1 *Details* (two pages) and Stage 2 *Job scope*. Stages 3–6 are the same for every service.
4. A new category, and any service created inside it, works end to end with no manual backend work.
5. Every field can be switched between required and optional, and the change is enforced consistently in the app and on the server.
6. After a booking, the **booking drawer** shows exactly what the customer entered: new fields appear, deleted fields stop appearing for new bookings, and old bookings still show what they were answered against.

Assumption to confirm: "second page of Stage 1" is the **Add extras** page, and its card is the structure used for extras.

---

## 1. What the code does today

| Area | File | Current behaviour |
|---|---|---|
| Service summary screen | `client-app/src/app/service/[slug].tsx` | Hero, intro, What's included / Not included, **Pricing**, **Popular extras**, **Questions**, `SummaryBar` |
| Summary copy | `client-app/src/config/service-content.ts` | Bundled copy for about 20 services. API payload is merged over it by `normalizeServiceContent` |
| Summary copy API | `backend/.../api/index.ts` ~L1167–1210 | `GET /services/:slug` returns `description → intro`, `includes`, `excludes`, `faqs` |
| Summary editor | `admin-web/src/pages/Catalogue.tsx` ~L1108–1140 | `includes` / `excludes` are newline textareas; `faqs` is `Question \| Answer` lines |
| Stage 1 page 1 | `client-app/src/app/book/[slug]/details.tsx` | Price card, frequency cards (**hardcoded**), materials, instructions |
| Stage 1 page 2 | `client-app/src/app/book/[slug]/add-ons.tsx` + `components/booking/add-on-card.tsx` | Extras from `schema.booking.extras`; **falls back to a hardcoded cleaning list** |
| Stage 2 | `client-app/src/app/book/[slug]/scope.tsx` + `dynamic-form.tsx` | Renders `schema.sections` |
| Form editor | `admin-web/src/components/forms/*`, `pages/Forms.tsx`, `lib/forms.ts` | Steps rail, phone preview, inspector. Stage 1 is a block **below** the grid in `FormWorkspace.tsx` |
| Form storage | `service_form_definitions` | Versioned. One current row per service or per category. Service wins, then category |
| Booking create | `backend/.../api/index.ts` ~L2040–2170 | Validates `scope.answers`, then writes `booking_form_snapshots(questions, answers)` |
| Drawer | `admin-web/src/lib/queries.ts` ~L253–300, `components/BookingDetailsDialog.tsx` | Builds "facts" from the snapshot's `sections` only |

### Gaps found (each one is fixed in this document)

| # | Gap | Where | Effect |
|---|---|---|---|
| G1 | Extras fall back to hardcoded oven/fridge/laundry/balcony | `add-ons.tsx` `remoteExtras ?? addOns` | Facade Finishing shows cleaning extras (your screenshot) |
| G2 | Custom extras always use the sparkle icon | `add-ons.tsx` | No icon control |
| G3 | Extras editor has no "included / not included" fields | `FormWorkspace.tsx` | "What's included" opens empty |
| G4 | Frequency copy hardcoded | `details.tsx` `frequencyOptions` | Cannot be edited |
| G5 | **`details` and `addOns` are never saved by `POST /bookings`** | `index.ts` ~L2255 returns `materials: 0, addOns: 0, frequencyDiscount: 0` | Frequency, materials, instructions and chosen extras do not exist on the booking, so the drawer cannot show them |
| G6 | Server ignores `showIf` when checking `required` | `formAnswerError` in `index.ts` | A required field that the customer correctly never saw rejects the booking |
| G7 | New category has no form | `loadFormCatalogue` / `blankSchema` | `GET /services/:slug/form` returns `definition: null`, so the app uses a bundled seed |
| G8 | Drawer only reads Stage 2 sections | `queries.ts` | Stage 1 info never shows |
| G9 | Drawer drops answers whose field is not in the snapshot questions, and skips `media-slot` | `queries.ts` | Rare, but silent data loss |
| G10 | Only the first service of a multi-item booking gets a snapshot | `index.ts` `primaryService` | Other services' answers are lost |
| G11 | Definition cache is 24 h | `client-app/src/lib/api/forms.ts` | Stage 1 copy and extras changes can take a day to reach phones |
| G12 | Extras intro says "adds 30 minutes" for every extra | `add-ons.tsx` | Wrong when an extra has other minutes |
| G13 | Summary title falls back to the slug | `service/[slug].tsx` (`service?.name ?? content.slug`) | "facade-finishing" in your screenshot |
| G14 | Clearing included/excluded in the dashboard shows bundled copy instead | `normalizeServiceContent` | Editors cannot empty a list |

---

## 2. Service summary page

### 2.1 Layout

```
┌──────────────────────────────┐
│ ←                       share│  hero image
│ [icon]                       │
│ Service name                 │  S1, S2, S3
├──────────────────────────────┤
│ Intro line                   │  S4
│                              │
│ What's included              │
│  ✓ item (bulleted)           │  S5
│  ─────────                   │
│  Not included                │
│  ✕ item (bulleted)           │  S6
│                              │
│ [optional] Good to know      │  S7
│ [optional] How it works 1-2-3│  S8
│ [optional] Before we arrive  │  S9
│ [optional] chips: duration · area │ S10, S11
│ [optional] guarantee line    │  S12
├──────────────────────────────┤
│ caption          [Book now]  │  footer, derived from pricing mode
└──────────────────────────────┘
```

### 2.2 Field labels (dashboard)

| ID | Dashboard label | Shown as | Input | Column | Required |
|---|---|---|---|---|---|
| S1 | Service name | Hero title | Text | `services.name` (exists) | Yes |
| S2 | Hero image | Hero background | Image upload | `services.image_path` (exists) | No, falls back to default |
| S3 | Hero icon | Icon tile | Icon picker | `services.hero_icon` **new** | No |
| S4 | Intro line | Subtitle | Long text, 240 max | `services.description` (exists) | Yes |
| S5 | What's included | ✓ bullets | **Bullet list**, 8 max | `services.includes text[]` (exists) | No |
| S6 | Not included | ✕ bullets | **Bullet list**, 8 max | `services.excludes text[]` (exists) | No |
| S7 | Good to know | ℹ bullets | Bullet list, 6 max | `services.highlights text[]` **new** | No |
| S8 | How it works | Numbered 1–3 | 3 short texts | `services.how_it_works jsonb` **new** | No |
| S9 | Before we arrive | ☐ bullets | Bullet list, 6 max | `services.prep text[]` **new** | No |
| S10 | Typical duration | Chip | Short text | `services.duration_label` **new** | No |
| S11 | Service area | Chip | Short text | `services.area_label` **new** | No |
| S12 | Guarantee line | Banner | Short text, 120 max | `services.guarantee` **new** | No |
| S13 | Footer caption | Footer left text | Short text | `services.cta_caption` **new** | No, derived by default |
| S14 | Button label | Footer button | Short text | `services.cta_label` **new** | No, derived by default |

Optional sections render only when they have content. `faqs` stays in the table so nothing is lost, but it is no longer shown on this page or edited in Catalogue.

### 2.3 Migration

`backend/supabase/migrations/20261206090000_service_summary_fields.sql`

```sql
alter table public.services
  add column if not exists hero_icon text,
  add column if not exists highlights text[],
  add column if not exists how_it_works jsonb,
  add column if not exists prep text[],
  add column if not exists duration_label text,
  add column if not exists area_label text,
  add column if not exists guarantee text,
  add column if not exists cta_caption text,
  add column if not exists cta_label text;

comment on column public.services.highlights is 'Good to know, one bullet per item';
comment on column public.services.how_it_works is 'Array of up to 3 {title, body} steps';
comment on column public.services.prep is 'Before we arrive, one bullet per item';
```

### 2.4 API (`backend/supabase/functions/api/index.ts`, `GET /services/:slug`)

Add the new columns to the `select` (~L1167) and to the returned `content`:

```ts
.select('id, category_id, name, description, slug, image_path, pricing_type, price, duration_minutes, popular_rank, tag, active, includes, excludes, faqs, hero_icon, highlights, how_it_works, prep, duration_label, area_label, guarantee, cta_caption, cta_label')
```

```ts
content: {
  slug: service.slug,
  intro: service.description ?? '',
  name: service.name,                       // fixes G13: the app no longer needs the slug
  heroIcon: service.hero_icon ?? undefined,
  includes: service.includes ?? undefined,
  excludes: service.excludes ?? undefined,
  highlights: service.highlights ?? undefined,
  howItWorks: Array.isArray(service.how_it_works) ? service.how_it_works : undefined,
  prep: service.prep ?? undefined,
  durationLabel: service.duration_label ?? undefined,
  areaLabel: service.area_label ?? undefined,
  guarantee: service.guarantee ?? undefined,
  ctaCaption: service.cta_caption ?? undefined,
  ctaLabel: service.cta_label ?? undefined,
  // heroImage / cardImage / rating / reviewCount unchanged
}
```

### 2.5 Client types and merge (`client-app/src/config/service-content.ts`)

```ts
export type HowItWorksStep = { title: string; body: string };

export type ServiceContent = {
  slug: string;
  name?: string;
  heroImage?: string;
  cardImage?: string;
  heroIcon?: string;
  intro: string;
  includes: string[];
  excludes: string[];
  highlights: string[];
  howItWorks: HowItWorksStep[];
  prep: string[];
  durationLabel?: string;
  areaLabel?: string;
  guarantee?: string;
  ctaCaption?: string;
  ctaLabel?: string;
  faqs: FaqItem[];           // kept for other screens, not rendered on the summary page
  rating: number;
  reviewCount: number;
};
```

`genericServiceContent` adds `highlights: [], howItWorks: [], prep: []`.

Fix G14 so an editor can intentionally empty a list. The API sends `null` for "never set" and `[]` for "set to empty":

```ts
const listOr = (remote: unknown, fallback: string[]) =>
  Array.isArray(remote) ? asStringList(remote) : fallback;   // [] is respected

return {
  // ...
  includes: listOr(remote?.includes, fallback.includes),
  excludes: listOr(remote?.excludes, fallback.excludes),
  highlights: listOr(remote?.highlights, fallback.highlights),
  prep: listOr(remote?.prep, fallback.prep),
  howItWorks: Array.isArray(remote?.howItWorks)
    ? remote.howItWorks.flatMap((s) => (s?.title ? [{ title: String(s.title), body: String(s.body ?? '') }] : []))
    : fallback.howItWorks,
  name: asText(remote?.name) || fallback.name,
  heroIcon: asText(remote?.heroIcon) || fallback.heroIcon,
  durationLabel: asText(remote?.durationLabel) || fallback.durationLabel,
  areaLabel: asText(remote?.areaLabel) || fallback.areaLabel,
  guarantee: asText(remote?.guarantee) || fallback.guarantee,
  ctaCaption: asText(remote?.ctaCaption) || fallback.ctaCaption,
  ctaLabel: asText(remote?.ctaLabel) || fallback.ctaLabel,
};
```

On the server side, store `null` (not `[]`) when the editor has never touched a list, and `[]` when it has been cleared on purpose. In `admin-web/src/lib/catalogue.ts` the current `input.includes.length ? input.includes : null` (L229–231) turns an intentional clear into `null`. Change it to pass the array through.

### 2.6 Client screen (`client-app/src/app/service/[slug].tsx`)

**Delete:** the `priceRows` constant, the `hourlyRate` / `pricing` / `addOns` / `ugx` / `servicePriceLabel` imports that become unused, `openFaq` state, the `ChevronDown` / `ChevronUp` imports, and the three `<View style={styles.section}>` blocks titled Pricing, Popular extras and Questions. Delete the matching styles (`priceHeader`, `priceRow`, `priceRowZebra`, `priceLabel`, `priceValue`, `priceNote`, `addOns`, `addOnCard`, `addOnIcon`, `addOnTitle`, `addOnMeta`, `faqHeader`, `faqQuestion`, `faqAnswer`).

**Title (G13):**

```tsx
<Text style={styles.heroTitle} maxFontSizeMultiplier={1.2}>
  {service?.name ?? content.name ?? content.slug}
</Text>
```

**Icon (S3)** using a shared registry (see 4.4):

```tsx
const HeroIcon = serviceIcon(content.heroIcon);
// ...
<View style={styles.heroIcon}>
  <HeroIcon size={30} color={colors.surface} strokeWidth={2} />
</View>
```

**Replace the body** after the intro with a small reusable list component, so each bulleted field is one line:

```tsx
type Glyph = 'check' | 'cross' | 'info' | 'box';

function BulletList({ items, glyph }: { items: string[]; glyph: Glyph }) {
  if (items.length === 0) return null;
  return (
    <View style={styles.checkGrid}>
      {items.map((item, index) => (
        <View key={`${index}-${item}`} style={styles.checkItem}>
          {glyph === 'check' ? <Check size={18} color={colors.success} strokeWidth={2.5} /> : null}
          {glyph === 'cross' ? <X size={18} color={colors.textMuted} strokeWidth={2} /> : null}
          {glyph === 'info' ? <Info size={18} color={colors.green700} strokeWidth={2} /> : null}
          {glyph === 'box' ? <Square size={18} color={colors.textMuted} strokeWidth={2} /> : null}
          <Text
            style={[styles.checkText, glyph === 'cross' && styles.excludedText]}
            maxFontSizeMultiplier={1.3}>
            {item}
          </Text>
        </View>
      ))}
    </View>
  );
}
```

Keys use index plus text so duplicate bullets cannot crash the list.

```tsx
<View style={styles.sheet}>
  <Text style={styles.intro} maxFontSizeMultiplier={1.3}>{content.intro}</Text>

  {content.durationLabel || content.areaLabel ? (
    <View style={styles.chips}>
      {content.durationLabel ? <Chip label={content.durationLabel} /> : null}
      {content.areaLabel ? <Chip label={content.areaLabel} /> : null}
    </View>
  ) : null}

  {content.includes.length || content.excludes.length ? (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>What&apos;s included</Text>
      <View style={styles.card}>
        <BulletList items={content.includes} glyph="check" />
        {content.includes.length && content.excludes.length ? <View style={styles.divider} /> : null}
        {content.excludes.length ? (
          <>
            <Text style={styles.subheading}>Not included</Text>
            <BulletList items={content.excludes} glyph="cross" />
          </>
        ) : null}
      </View>
    </View>
  ) : null}

  {content.highlights.length ? (
    <Section title="Good to know"><BulletList items={content.highlights} glyph="info" /></Section>
  ) : null}

  {content.howItWorks.length ? (
    <Section title="How it works">
      {content.howItWorks.map((step, i) => (
        <View key={i} style={styles.stepRow}>
          <Text style={styles.stepNumber}>{i + 1}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.stepTitle}>{step.title}</Text>
            {step.body ? <Text style={styles.stepBody}>{step.body}</Text> : null}
          </View>
        </View>
      ))}
    </Section>
  ) : null}

  {content.prep.length ? (
    <Section title="Before we arrive"><BulletList items={content.prep} glyph="box" /></Section>
  ) : null}

  {content.guarantee ? (
    <View style={styles.banner}><Text style={styles.bannerText}>{content.guarantee}</Text></View>
  ) : null}
</View>
```

`Section` is a three-line wrapper: `<View style={styles.section}><Text style={styles.sectionTitle}>{title}</Text><View style={styles.card}>{children}</View></View>`.

**Footer:**

```tsx
<SummaryBar
  caption={content.ctaCaption ?? (isQuote ? 'Quoted after your photos' : isFixed ? 'Fixed price' : 'From, per hour')}
  total={isFixed ? service?.fixedPrice ?? fromHourly : fromHourly}
  valueLabel={isQuote ? 'Custom quote' : undefined}
  actionLabel={content.ctaLabel ?? (isQuote ? 'Get a quote' : 'Book now')}
  onPress={book}
/>
```

The price itself is never typed into the dashboard. It comes from the service's pricing mode and the rate card.

### 2.7 Dashboard: bullet list editor

New file `admin-web/src/components/forms/BulletListEditor.tsx`:

```tsx
import { useRef } from 'react';
import { Icon } from '../Icon';

type Glyph = 'check' | 'cross' | 'info' | 'box';

/** One input per bullet. Enter adds a row, Backspace on an empty row removes it. */
export function BulletListEditor({
  value,
  onChange,
  glyph,
  max = 8,
  maxLength = 120,
  placeholder = 'Add an item',
  label,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  glyph: Glyph;
  max?: number;
  maxLength?: number;
  placeholder?: string;
  label: string;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const set = (index: number, text: string) =>
    onChange(value.map((item, i) => (i === index ? text : item)));
  const insertAfter = (index: number) => {
    if (value.length >= max) return;
    const next = [...value.slice(0, index + 1), '', ...value.slice(index + 1)];
    onChange(next);
    requestAnimationFrame(() => refs.current[index + 1]?.focus());
  };
  const remove = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
    requestAnimationFrame(() => refs.current[Math.max(index - 1, 0)]?.focus());
  };
  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    [next[index], next[target]] = [next[target]!, next[index]!];
    onChange(next);
  };

  return (
    <div className="bullet-editor" role="group" aria-label={label}>
      {value.map((item, index) => (
        <div className="bullet-row" key={index}>
          <span className={`bullet-glyph is-${glyph}`} aria-hidden="true">
            <Icon name={glyph === 'cross' ? 'close' : 'check'} size={13} />
          </span>
          <input
            ref={(node) => { refs.current[index] = node; }}
            className="text-input"
            value={item}
            maxLength={maxLength}
            placeholder={placeholder}
            onChange={(event) => set(index, event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); insertAfter(index); }
              if (event.key === 'Backspace' && item === '') { event.preventDefault(); remove(index); }
            }}
          />
          <button type="button" className="icon-btn" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
            <Icon name="arrowUp" size={13} />
          </button>
          <button type="button" className="icon-btn" aria-label="Move down" disabled={index === value.length - 1} onClick={() => move(index, 1)}>
            <Icon name="arrowDown" size={13} />
          </button>
          <button type="button" className="icon-btn" aria-label="Remove" onClick={() => remove(index)}>
            <Icon name="close" size={13} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn--secondary"
        disabled={value.length >= max}
        onClick={() => { onChange([...value, '']); requestAnimationFrame(() => refs.current[value.length]?.focus()); }}
      >
        Add item · {value.length}/{max}
      </button>
    </div>
  );
}
```

CSS in `admin-web/src/styles/forms.css`:

```css
.bullet-editor { display: grid; gap: 8px; }
.bullet-row { display: grid; grid-template-columns: 22px 1fr auto auto auto; gap: 6px; align-items: center; }
.bullet-glyph { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; }
.bullet-glyph.is-check { background: var(--green-50); color: var(--green-700); }
.bullet-glyph.is-cross { background: var(--surface-muted); color: var(--text-muted); }
.bullet-glyph.is-info,
.bullet-glyph.is-box   { background: var(--surface-muted); color: var(--text-muted); }
```

### 2.8 Dashboard: Catalogue editor (`admin-web/src/pages/Catalogue.tsx`)

Draft type and defaults (L70–105, L135–137):

```ts
type ServiceDraft = {
  // ...
  includes: string[];
  excludes: string[];
  highlights: string[];
  prep: string[];
  howItWorks: { title: string; body: string }[];
  heroIcon: string;
  durationLabel: string;
  areaLabel: string;
  guarantee: string;
  ctaCaption: string;
  ctaLabel: string;
  // faqs removed from the form
};
```

```ts
includes: service.includes,
excludes: service.excludes,
highlights: service.highlights ?? [],
prep: service.prep ?? [],
```

Replace the textarea fields (L1108–1140) with:

```tsx
<Field label="What's included" hint="Shown with a ✓ on the service page">
  <BulletListEditor
    label="What's included"
    glyph="check"
    value={editor.draft.includes}
    onChange={(includes) => setEditor({ ...editor, draft: { ...editor.draft, includes } })}
  />
</Field>
<Field label="Not included" hint="Shown with a ✕ on the service page">
  <BulletListEditor
    label="Not included"
    glyph="cross"
    value={editor.draft.excludes}
    onChange={(excludes) => setEditor({ ...editor, draft: { ...editor.draft, excludes } })}
  />
</Field>
```

Save (around L368): trim and drop blanks, but keep an intentionally empty list as `[]`:

```ts
const clean = (list: string[]) => list.map((item) => item.trim()).filter(Boolean);
// ...
includes: clean(draft.includes),
excludes: clean(draft.excludes),
```

Remove the `Questions` field and the `draftFaqs` helper. Leave `faqs` untouched in the table.

Also add a small live preview card next to the editor that renders S1–S12 exactly as the app does, reusing the phone-frame styles from `PhonePreview`.

---

## 3. Booking form editor: two-stage layout

### 3.1 Layout

```
Booking form for [ Fumigation ▾ ]   v3 live        [Discard] [Publish new version]

 ① Details ───────────── ② Job scope ─ ③ ④ ⑤ ⑥ (same for every service)
   ● 2 pages                 ○ 3 steps
   [Page 1 Details] [Page 2 Extras]

┌ Fields ─────────────────┬ Phone preview ──────┬ Inspector ──────┐
│ (stage-specific editor) │ follows the active  │ selected item   │
│                         │ stage and page      │ settings        │
└─────────────────────────┴─────────────────────┴─────────────────┘
                         [ Next: Job scope → ]
```

Rules:

- One draft, one **Publish**. Both stages live in the same `FormSchema`, so one publish writes one version and the snapshot always matches.
- The stage bar shows an error count per stage. Publish is disabled while any stage has errors, and clicking the error chip jumps to the first one.
- Stages ③–⑥ show greyed with the tooltip "Same for every service".
- The `[` and `]` keys still move between Job scope steps. `1` and `2` switch stage when no input has focus.

### 3.2 `FormWorkspace.tsx` structure

Add stage state and render one of two bodies. The existing grid becomes the Stage 2 body, unchanged. The block currently below the grid (L196 onward, "Step 1 booking page") moves into a new `Stage1Editor`.

```tsx
type Stage = 'details' | 'scope';
type DetailsPage = 'pricing' | 'extras';

const [stage, setStage] = useState<Stage>('details');
const [detailsPage, setDetailsPage] = useState<DetailsPage>('pricing');

const stage1Errors = useMemo(() => validateBooking(ctl.draft), [ctl.draft]);
const scopeErrors = ctl.errors;                         // existing validateSchema output
const total = stage1Errors.length + scopeErrors.length;
```

```tsx
<StageTabs
  stage={stage}
  onStage={setStage}
  stage1Errors={stage1Errors.length}
  stage2Errors={scopeErrors.length}
/>

{stage === 'details' ? (
  <div className="workspace-grid is-stage1">
    <Stage1Editor
      draft={ctl.draft}
      page={detailsPage}
      onPage={setDetailsPage}
      patchBooking={ctl.patchBooking}
      errors={stage1Errors}
    />
    <PhonePreview
      key={`${baseSchema.id}-${previewEpoch}`}
      stage="details"
      detailsPage={detailsPage}
      draft={ctl.draft}
      /* existing props */
    />
  </div>
) : (
  /* existing StepsRail + PhonePreview + Inspector grid, unchanged */
)}

<div className="stage-footer">
  {stage === 'details' ? (
    <Button variant="primary" onClick={() => setStage('scope')}>Next: Job scope →</Button>
  ) : (
    <Button onClick={() => setStage('details')}>← Back to Details</Button>
  )}
</div>
```

`publishedVersion`, `Discard` and `Publish` are unchanged. `Publish` is disabled when `total > 0`.

### 3.3 `StageTabs.tsx` (new)

```tsx
import { cx } from '../../lib/format';
import { Icon } from '../Icon';

const LOCKED = ['Schedule', 'Address', 'Summary', 'Payment'];

export function StageTabs({
  stage, onStage, stage1Errors, stage2Errors,
}: {
  stage: 'details' | 'scope';
  onStage: (next: 'details' | 'scope') => void;
  stage1Errors: number;
  stage2Errors: number;
}) {
  const tab = (id: 'details' | 'scope', n: number, label: string, errors: number) => (
    <button
      type="button"
      role="tab"
      aria-selected={stage === id}
      className={cx('stage-tab', stage === id && 'is-active', errors > 0 && 'has-error')}
      onClick={() => onStage(id)}
    >
      <span className="stage-num">{n}</span>
      <strong>{label}</strong>
      {errors > 0 ? <Icon name="alert" size={13} /> : <Icon name="check" size={13} />}
    </button>
  );
  return (
    <nav className="stage-tabs" role="tablist" aria-label="Booking stages">
      {tab('details', 1, 'Details', stage1Errors)}
      <span className="stage-line" aria-hidden="true" />
      {tab('scope', 2, 'Job scope', stage2Errors)}
      {LOCKED.map((label, i) => (
        <span key={label} className="stage-tab is-locked" title="Same for every service">
          <span className="stage-num">{i + 3}</span>
          {label}
        </span>
      ))}
    </nav>
  );
}
```

### 3.4 `useFormDraft` helper (`admin-web/src/lib/use-form-draft.ts`)

The current Stage 1 block repeats a four-level spread on every keystroke. Replace it with one helper:

```ts
const patchBooking = useCallback(
  (patch: {
    details?: Partial<NonNullable<BookingConfig['details']>>;
    extras?: Partial<NonNullable<BookingConfig['extras']>>;
  }) =>
    setDraft((current) => ({
      ...current,
      booking: {
        ...current.booking,
        details: patch.details ? { ...current.booking?.details, ...patch.details } : current.booking?.details,
        extras: patch.extras ? { ...current.booking?.extras, ...patch.extras } : current.booking?.extras,
      },
    })),
  [],
);
// add patchBooking to the returned object
```

---

## 4. Stage 1 — Details

### 4.1 Page 1: Details (field labels)

| ID | Dashboard label | Shown as | Input | Key in `schema.booking.details` |
|---|---|---|---|---|
| D1 | Price card heading | "How this is priced" | Text | `priceHeading` (new) |
| D2a | Fixed-price note | Note under fixed price | Long text | `fixedPriceNote` (exists) |
| D2b | Hourly note | Note under hourly rate | Long text | `hourlyNote` (exists) |
| D2c | Quote note | Note under custom quote | Long text | `quoteNote` (exists) |
| D3 | Reassurance line | "Gabfix plans the crew…" | Short text | `reassurance` (new) |
| D4 | Frequency heading | "How often?" | Text | `heading` (exists) |
| D4a | Show frequency | on/off | Toggle | `showFrequency` (exists) |
| D5 | Frequency options (3) | Cards | Per option: **on/off, title, subtitle, benefit, badge text** | `frequencyOptions` (new) |
| D6 | Recurring banner | Green banner when weekly/several | Short text | `recurringBanner` (new) |
| D7 | Materials | on/off, label, hint | Toggle, text, text | `showMaterials`, `materialsLabel`, `materialsHint` (exist) |
| D8 | Instructions | on/off, label, placeholder | Toggle, text, text | `showInstructions`, `instructionsLabel`, `instructionsPlaceholder` (exist) |

The discount percentage is **not** typed here. It already has one source of truth, `pricing.frequencyDiscounts` (rate card in Settings). The badge text defaults to `"{pct}% off"` computed from that value, so the badge and the price cannot disagree. D5's "badge text" is an optional override for wording only.

### 4.2 Types (`client-app/src/lib/form-schema.ts`)

```ts
export type FrequencyId = 'once' | 'weekly' | 'severalPerWeek';

export type FrequencyOptionConfig = {
  id: FrequencyId;
  enabled?: boolean;        // default true
  title?: string;
  subtitle?: string;
  benefit?: string;
  badge?: string;           // wording override; the percentage comes from the rate card
};

export type BookingDetailsConfig = {
  heading?: string;
  priceHeading?: string;
  reassurance?: string;
  recurringBanner?: string;
  fixedPriceNote?: string;
  hourlyNote?: string;
  quoteNote?: string;
  showFrequency?: boolean;
  frequencyOptions?: FrequencyOptionConfig[];
  showMaterials?: boolean;
  showInstructions?: boolean;
  instructionsLabel?: string;
  instructionsPlaceholder?: string;
  materialsLabel?: string;
  materialsHint?: string;
};
```

All keys are optional, so existing saved versions and older app builds keep working.

### 4.3 Client (`client-app/src/app/book/[slug]/details.tsx`)

Keep the current array as `defaultFrequencyOptions`, then merge:

```ts
const frequencyCards = defaultFrequencyOptions
  .filter((base) => detailsConfig?.frequencyOptions?.find((o) => o.id === base.value)?.enabled !== false)
  .map((base) => {
    const o = detailsConfig?.frequencyOptions?.find((x) => x.id === base.value);
    const pct = Math.round((pricing.frequencyDiscounts[base.value] ?? 0) * 100);
    return {
      ...base,
      title: o?.title || base.title,
      subtitle: o?.subtitle || base.subtitle,
      benefit: o?.benefit || base.benefit,
      discount: o?.badge || (pct > 0 ? `${pct}% off` : undefined),
    };
  });
```

Make sure the selected frequency is still valid if the editor disables it: if `details.frequency` is not in `frequencyCards`, call `patchDetails({ frequency: frequencyCards[0].value })` in an effect. Always keep at least one option enabled (see validation in 4.6).

Then use `detailsConfig?.priceHeading ?? 'How this is priced'`, `detailsConfig?.reassurance ?? 'Gabfix plans the crew and hours for every job.'` and `detailsConfig?.recurringBanner ?? "We'll aim to keep the same crew each time."` in place of the literals.

### 4.4 Page 2: Add extras (field labels)

Page level (`schema.booking.extras`):

| ID | Dashboard label | Shown as | Input | Key |
|---|---|---|---|---|
| E0 | Show the extras page | Page on/off | Toggle | `enabled` (new, default on when `items` exist) |
| E1 | Page heading | "Add extras" | Text | `heading` (exists) |
| E2 | Intro line | Under the heading | Text | `intro` (exists) |
| E3 | Footnote | "You can add or remove extras later…" | Text | `footnote` (new) |

Per extra (card), in `items[]`:

| ID | Dashboard label | Shown as | Input | Key |
|---|---|---|---|---|
| X1 | Icon | Tile icon | Icon picker | `icon` (new) |
| X2 | Name | Card title | Text, 40 max | `name` |
| X3 | Short description | Line under the title | Text, 90 max | `description` |
| X4 | Added minutes | "+30 min" | Number | `minutes` |
| X5 | Price (UGX) | "+UGX 8,000" | Number | `price` |
| X6 | What's included | Sheet bullets ✓ | **Bullet list** | `included` |
| X7 | Not included | Sheet bullets ✕ | **Bullet list** | `notIncluded` |
| X8 | Active | Hide without deleting | Toggle | `active` (new, default true) |

The card's meta line `+{X4} min · +UGX {X5}` is built, never typed.

### 4.5 Types and icon registry

```ts
export type ExtraIconName =
  | 'sparkles' | 'flame' | 'refrigerator' | 'shirt' | 'sun' | 'paintbrush'
  | 'hammer' | 'wrench' | 'droplets' | 'leaf' | 'bug' | 'zap' | 'sofa' | 'trash' | 'ruler' | 'shield';

export type BookingExtraConfig = {
  id: string;
  name: string;
  description: string;
  minutes: number;
  price: number;
  icon?: ExtraIconName;
  active?: boolean;
  included?: string[];
  notIncluded?: string[];
};

export type BookingExtrasConfig = {
  enabled?: boolean;
  heading?: string;
  intro?: string;
  footnote?: string;
  items?: BookingExtraConfig[];
};
```

Names are lucide icon names, so the dashboard and app share one list. Create `client-app/src/config/extra-icons.ts` and re-export the name list to admin through the `@mobile` alias:

```ts
import {
  Bug, Droplets, Flame, Hammer, Leaf, Paintbrush, Refrigerator, Ruler, Shield,
  Shirt, Sofa, Sparkles, Sun, Trash2, Wrench, Zap, type LucideIcon,
} from 'lucide-react-native';
import type { ExtraIconName } from '@/lib/form-schema';

export const EXTRA_ICONS: Record<ExtraIconName, LucideIcon> = {
  sparkles: Sparkles, flame: Flame, refrigerator: Refrigerator, shirt: Shirt, sun: Sun,
  paintbrush: Paintbrush, hammer: Hammer, wrench: Wrench, droplets: Droplets, leaf: Leaf,
  bug: Bug, zap: Zap, sofa: Sofa, trash: Trash2, ruler: Ruler, shield: Shield,
};

export const EXTRA_ICON_NAMES = Object.keys(EXTRA_ICONS) as ExtraIconName[];
export const extraIcon = (name?: string): LucideIcon =>
  EXTRA_ICONS[name as ExtraIconName] ?? Sparkles;
// serviceIcon() for S3 can reuse the same map.
export const serviceIcon = extraIcon;
```

### 4.6 Client: `add-ons.tsx` (fixes G1, G2, G12)

Remove the hardcoded fallback and skip the page when a service has no active extras. `remoteExtras` gets a loaded flag so the screen does not flash.

```ts
const [extrasReady, setExtrasReady] = useState(false);
const [extrasFootnote, setExtrasFootnote] = useState<string | null>(null);

useEffect(() => {
  if (!slug) return;
  let cancelled = false;
  void loadFormDefinition(slug).then((definition) => {
    if (cancelled) return;
    const cfg = definition?.schema?.booking?.extras;
    const items = (cfg?.items ?? []).filter((item) => item.active !== false);
    if (cfg?.enabled !== false && items.length > 0) {
      registerCustomExtras(items);
      setRemoteExtras(
        items.map((item) => ({
          id: item.id as AddOnId,
          name: item.name,
          description: item.description,
          icon: extraIcon(item.icon),                 // G2
          included: item.included ?? [],
          notIncluded: item.notIncluded ?? [],
        })) as unknown as AddOnDefinition[],
      );
    } else {
      setRemoteExtras([]);
    }
    if (cfg?.heading) setExtrasHeading(cfg.heading);
    if (cfg?.intro) setExtrasIntro(cfg.intro);
    setExtrasFootnote(cfg?.footnote ?? null);
    setExtrasReady(true);
  });
  return () => { cancelled = true; };
}, [slug]);

// No extras configured: this page is never shown (fixes G1).
useEffect(() => {
  if (extrasReady && (remoteExtras?.length ?? 0) === 0) {
    router.replace({ pathname: '/book/[slug]/scope', params: { slug } });
  }
}, [extrasReady, remoteExtras, slug]);

const displayed = remoteExtras ?? [];
```

Intro default (G12): if no intro is set, do not print a fixed 30 minutes:

```tsx
{extrasIntro ?? 'Optional. Each extra shows the time and price it adds.'}
```

Add the footnote under the cards:

```tsx
{extrasFootnote ? <Text style={styles.caption}>{extrasFootnote}</Text> : null}
```

When the API is not configured (`!hasApiBaseUrl`), `loadFormDefinition` returns `null`, `remoteExtras` becomes `[]` and the page is skipped. For local demo, keep the old `addOns` list only when `__DEV__ && !hasApiBaseUrl`.

### 4.7 Client: routing from Details (`details.tsx`, `onNext`)

Today non-fixed services skip extras (comment "H10"). Your screenshots show extras on an hourly service, so decide by configuration, not by pricing mode:

```ts
const [hasExtras, setHasExtras] = useState(false);
// inside the existing loadFormDefinition().then(...)
const extras = definition?.schema?.booking?.extras;
setHasExtras(
  extras?.enabled !== false && (extras?.items ?? []).some((item) => item.active !== false),
);

const onNext = () => {
  router.push({
    pathname: hasExtras ? '/book/[slug]/add-ons' : '/book/[slug]/scope',
    params: { slug },
  });
};
```

For quote and hourly services the extras are recorded and shown to the desk, but they do not change the customer's total (the desk prices the job). `price()` in `client-app/src/lib/pricing.ts` already adds extras to the preview, so for those modes show the line in the summary bar as "extras noted" rather than adding to a total. Decide this per mode in `SummaryBar` copy.

### 4.8 Dashboard: `Stage1Editor.tsx` (new)

```tsx
import { useMemo } from 'react';
import type { BookingExtraConfig, FormSchema, FrequencyOptionConfig } from '@mobile/lib/form-schema';
import { EXTRA_ICON_NAMES } from '@mobile/config/extra-icons';
import { Field, Toggle } from '../ui';
import { BulletListEditor } from './BulletListEditor';

const FREQ: { id: FrequencyOptionConfig['id']; fallback: string }[] = [
  { id: 'once', fallback: 'One time' },
  { id: 'weekly', fallback: 'Weekly' },
  { id: 'severalPerWeek', fallback: 'Several times a week' },
];

export function Stage1Editor({ draft, page, onPage, patchBooking, errors }: {
  draft: FormSchema;
  page: 'pricing' | 'extras';
  onPage: (page: 'pricing' | 'extras') => void;
  patchBooking: (patch: Parameters<ReturnType<typeof useFormDraftType>['patchBooking']>[0]) => void;
  errors: string[];
}) {
  const d = draft.booking?.details ?? {};
  const x = draft.booking?.extras ?? {};
  const items = x.items ?? [];

  const setItem = (index: number, patch: Partial<BookingExtraConfig>) =>
    patchBooking({ extras: { items: items.map((it, i) => (i === index ? { ...it, ...patch } : it)) } });

  const setFreq = (id: FrequencyOptionConfig['id'], patch: Partial<FrequencyOptionConfig>) => {
    const list = FREQ.map(({ id: fid }) => d.frequencyOptions?.find((o) => o.id === fid) ?? { id: fid });
    patchBooking({ details: { frequencyOptions: list.map((o) => (o.id === id ? { ...o, ...patch } : o)) } });
  };

  return (
    <aside className="workspace-rail stage1-editor" aria-label="Stage 1 editor">
      <div className="subtabs" role="tablist">
        <button role="tab" aria-selected={page === 'pricing'} onClick={() => onPage('pricing')}>Page 1 · Details</button>
        <button role="tab" aria-selected={page === 'extras'} onClick={() => onPage('extras')}>Page 2 · Extras</button>
      </div>

      {page === 'pricing' ? (
        <>
          <Field label="Price card heading"><input className="text-input" value={d.priceHeading ?? ''} placeholder="How this is priced" onChange={(e) => patchBooking({ details: { priceHeading: e.target.value } })} /></Field>
          <Field label="Fixed-price note"><textarea className="textarea" rows={2} value={d.fixedPriceNote ?? ''} onChange={(e) => patchBooking({ details: { fixedPriceNote: e.target.value } })} /></Field>
          <Field label="Hourly note"><textarea className="textarea" rows={2} value={d.hourlyNote ?? ''} onChange={(e) => patchBooking({ details: { hourlyNote: e.target.value } })} /></Field>
          <Field label="Quote note"><textarea className="textarea" rows={2} value={d.quoteNote ?? ''} onChange={(e) => patchBooking({ details: { quoteNote: e.target.value } })} /></Field>
          <Field label="Reassurance line"><input className="text-input" value={d.reassurance ?? ''} onChange={(e) => patchBooking({ details: { reassurance: e.target.value } })} /></Field>

          <h3>How often</h3>
          <Field label="Show this section"><Toggle checked={d.showFrequency !== false} onChange={(v) => patchBooking({ details: { showFrequency: v } })} label="Show frequency" /></Field>
          <Field label="Heading"><input className="text-input" value={d.heading ?? ''} placeholder="How often?" onChange={(e) => patchBooking({ details: { heading: e.target.value } })} /></Field>
          {FREQ.map(({ id, fallback }) => {
            const o = d.frequencyOptions?.find((opt) => opt.id === id) ?? { id };
            return (
              <fieldset key={id} className="freq-card">
                <legend>{fallback}</legend>
                <Toggle checked={o.enabled !== false} onChange={(v) => setFreq(id, { enabled: v })} label={`Offer ${fallback}`} />
                <input className="text-input" placeholder="Title" value={o.title ?? ''} onChange={(e) => setFreq(id, { title: e.target.value })} />
                <input className="text-input" placeholder="Subtitle" value={o.subtitle ?? ''} onChange={(e) => setFreq(id, { subtitle: e.target.value })} />
                <input className="text-input" placeholder="Benefit line" value={o.benefit ?? ''} onChange={(e) => setFreq(id, { benefit: e.target.value })} />
                <input className="text-input" placeholder="Badge wording (percentage comes from Rate card)" value={o.badge ?? ''} onChange={(e) => setFreq(id, { badge: e.target.value })} />
              </fieldset>
            );
          })}
          <Field label="Recurring banner"><input className="text-input" value={d.recurringBanner ?? ''} onChange={(e) => patchBooking({ details: { recurringBanner: e.target.value } })} /></Field>

          {/* Materials (D7) and Instructions (D8): toggle + label + hint / placeholder, same pattern */}
        </>
      ) : (
        <>
          <Field label="Show the extras page"><Toggle checked={x.enabled !== false} onChange={(v) => patchBooking({ extras: { enabled: v } })} label="Show extras" /></Field>
          <Field label="Page heading"><input className="text-input" value={x.heading ?? ''} placeholder="Add extras" onChange={(e) => patchBooking({ extras: { heading: e.target.value } })} /></Field>
          <Field label="Intro line"><input className="text-input" value={x.intro ?? ''} onChange={(e) => patchBooking({ extras: { intro: e.target.value } })} /></Field>
          <Field label="Footnote"><input className="text-input" value={x.footnote ?? ''} onChange={(e) => patchBooking({ extras: { footnote: e.target.value } })} /></Field>

          {items.map((item, index) => (
            <fieldset key={item.id} className={`extra-card${item.active === false ? ' is-off' : ''}`}>
              <legend>{item.name || 'New extra'}</legend>
              <select className="text-input" value={item.icon ?? 'sparkles'} onChange={(e) => setItem(index, { icon: e.target.value as BookingExtraConfig['icon'] })}>
                {EXTRA_ICON_NAMES.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
              <input className="text-input" placeholder="Name" maxLength={40} value={item.name} onChange={(e) => setItem(index, { name: e.target.value })} />
              <input className="text-input" placeholder="Short description" maxLength={90} value={item.description} onChange={(e) => setItem(index, { description: e.target.value })} />
              <div className="two-col">
                <input className="text-input" type="number" min={0} step={5} placeholder="Added minutes" value={item.minutes} onChange={(e) => setItem(index, { minutes: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                <input className="text-input" type="number" min={0} step={500} placeholder="Price (UGX)" value={item.price} onChange={(e) => setItem(index, { price: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
              </div>
              <Field label="What's included"><BulletListEditor label="What's included" glyph="check" value={item.included ?? []} onChange={(included) => setItem(index, { included })} /></Field>
              <Field label="Not included"><BulletListEditor label="Not included" glyph="cross" value={item.notIncluded ?? []} onChange={(notIncluded) => setItem(index, { notIncluded })} /></Field>
              <div className="extra-actions">
                <Toggle checked={item.active !== false} onChange={(v) => setItem(index, { active: v })} label="Active" />
                <button type="button" className="btn btn--ghost" onClick={() => patchBooking({ extras: { items: items.filter((_, i) => i !== index) } })}>Remove</button>
              </div>
            </fieldset>
          ))}
          <button
            type="button"
            className="btn btn--secondary"
            disabled={items.length >= 12}
            onClick={() => patchBooking({ extras: { items: [...items, newExtra(items)] } })}
          >
            Add extra · {items.length}/12
          </button>
        </>
      )}

      {errors.length > 0 ? <ul className="stage-errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul> : null}
    </aside>
  );
}
```

`newExtra` uses `nextId` from `lib/form-fields.ts` instead of `Date.now()`, so ids stay readable and stable:

```ts
export const newExtra = (items: BookingExtraConfig[]): BookingExtraConfig => ({
  id: nextId(new Set(items.map((i) => i.id)), 'extra'),
  name: 'New extra',
  description: '',
  minutes: 30,
  price: 0,
  icon: 'sparkles',
  active: true,
  included: [],
  notIncluded: [],
});
```

The extra `id` is the key stored on bookings. It is never reused or edited after publish; only the displayed name changes. This is what keeps old bookings readable.

### 4.9 Stage 1 validation (`admin-web/src/lib/form-fields.ts`)

```ts
export function validateBooking(schema: FormSchema): string[] {
  const errors: string[] = [];
  const d = schema.booking?.details;
  const x = schema.booking?.extras;

  if (d?.showFrequency !== false) {
    const enabled = (d?.frequencyOptions ?? []).filter((o) => o.enabled === false).length;
    if (enabled >= 3) errors.push('Offer at least one frequency, or hide the frequency section.');
  }

  const seen = new Set<string>();
  for (const [index, item] of (x?.items ?? []).entries()) {
    const where = `Extra ${index + 1}`;
    if (!item.id) errors.push(`${where} has no id.`);
    if (seen.has(item.id)) errors.push(`${where} repeats the id "${item.id}".`);
    seen.add(item.id);
    if (!item.name.trim()) errors.push(`${where} needs a name.`);
    if (!Number.isInteger(item.minutes) || item.minutes < 0) errors.push(`${item.name || where}: minutes must be a whole number, 0 or more.`);
    if (!Number.isFinite(item.price) || item.price < 0) errors.push(`${item.name || where}: price must be 0 or more.`);
    if ((item.included ?? []).some((s) => !s.trim()) || (item.notIncluded ?? []).some((s) => !s.trim())) {
      errors.push(`${item.name || where}: remove empty bullets.`);
    }
  }
  if ((x?.items ?? []).length > 12) errors.push('Offer at most 12 extras.');
  return errors;
}
```

Empty bullets are an error in the form editor and silently dropped on save in Catalogue. Pick one rule per screen and keep it.

### 4.10 `PhonePreview.tsx`

Today `stageIndex === 1` is hardcoded active and the rest say "not editable here" (L173–185). Make it follow the prop:

```tsx
const activeStage = props.stage === 'details' ? 0 : 1;
// in the stepper
stageIndex === activeStage && 'is-active',
stageIndex < activeStage && 'is-done',
title={stageIndex <= 1 ? stage : `${stage}: same for every service`}
```

Add two small preview bodies that render from `draft.booking` with the same styles as the app: `DetailsPreview` (price card, frequency cards, materials, instructions) and `ExtrasPreview` (heading, intro, `ExtraCardPreview` per active item with icon, meta line, and a "What's included" link that opens a sheet preview). Selecting an item in the preview scrolls the matching fieldset in `Stage1Editor` into view.

---

## 5. Stage 2 — Job scope

No layout change. The existing Steps rail, phone preview and inspector stay as they are. Two fixes:

1. **Required toggle** (Inspector L249–252) already exists. See section 7 for how it is enforced.
2. The `PhonePreview` stepper now shows Stage 2 active when this stage is open (section 4.10).

Optional improvement: a "Copy this step to another service" action on the Steps rail using `cloneSection` from `lib/forms.ts`, so one category form can be reused quickly.

---

## 6. New categories and services

### 6.1 Goal

Creating a category, or a service inside a new category, must produce a bookable service with a working Stage 1 and Stage 2, with no manual database work.

### 6.2 Resolution order

Current order is service form, then category form, then **nothing**. The app then falls back to a bundled seed (`client-app/src/config/form-schemas.ts`), which the dashboard cannot see or edit. Add a third, editable level, the **global default form**:

```
service form  →  category form  →  global default form  →  (never null)
```

### 6.3 Migration

`backend/supabase/migrations/20261206091000_form_defaults.sql`

```sql
-- 1. Allow one global default definition (no service, no category).
alter table public.service_form_definitions
  add column if not exists is_default boolean not null default false;

alter table public.service_form_definitions
  drop constraint if exists service_form_owner;
alter table public.service_form_definitions
  add constraint service_form_owner
  check (num_nonnulls(service_id, category_id) = 1 or (is_default and num_nonnulls(service_id, category_id) = 0));

create unique index if not exists service_form_current_default
  on public.service_form_definitions (is_default)
  where is_current and is_default;

-- 2. Seed the default once, from the app's generic schema.
insert into public.service_form_definitions (is_default, version, is_current, schema)
select true, 1, true, jsonb_build_object(
  'id', 'default', 'version', 1,
  'heading', 'Tell us about the job',
  'mediaRequired', false,
  'mediaHint', 'Photos help us quote accurately.',
  'sections', jsonb_build_array(jsonb_build_object(
    'id', 'details', 'title', 'Job details',
    'fields', jsonb_build_array(
      jsonb_build_object('id','description','type','textarea','label','Describe the job','required',false),
      jsonb_build_object('id','size','type','select','label','Rough size','required',true,
        'options', jsonb_build_array(
          jsonb_build_object('id','small','label','Small'),
          jsonb_build_object('id','medium','label','Medium'),
          jsonb_build_object('id','large','label','Large'),
          jsonb_build_object('id','not_sure','label','Not sure','flagsQuote',true))),
      jsonb_build_object('id','urgency','type','select','label','How urgent?','required',false,
        'options', jsonb_build_array(
          jsonb_build_object('id','flexible','label','Flexible'),
          jsonb_build_object('id','this_week','label','This week'),
          jsonb_build_object('id','urgent','label','Urgent')))))),
  'booking', jsonb_build_object('details', jsonb_build_object(), 'extras', jsonb_build_object('enabled', false, 'items', jsonb_build_array()))
)
where not exists (select 1 from public.service_form_definitions where is_default and is_current);

-- 3. A new category copies the default (or its parent category's form) automatically.
create or replace function public.seed_category_form() returns trigger
language plpgsql security definer set search_path = public as $$
declare source_schema jsonb;
begin
  select schema into source_schema
  from public.service_form_definitions
  where is_current
    and (category_id = new.parent_id or is_default)
  order by (category_id is not null) desc, version desc
  limit 1;

  if source_schema is not null then
    insert into public.service_form_definitions (category_id, version, is_current, schema)
    values (new.id, 1, true, jsonb_set(jsonb_set(source_schema, '{id}', to_jsonb(new.slug)), '{version}', '1'));
  end if;
  return new;
end $$;

drop trigger if exists categories_seed_form on public.categories;
create trigger categories_seed_form
  after insert on public.categories
  for each row execute function public.seed_category_form();

-- 4. Backfill categories that have no form today.
insert into public.service_form_definitions (category_id, version, is_current, schema)
select c.id, 1, true, jsonb_set(d.schema, '{id}', to_jsonb(c.slug))
from public.categories c
cross join lateral (
  select schema from public.service_form_definitions where is_default and is_current limit 1
) d
where not exists (
  select 1 from public.service_form_definitions f where f.category_id = c.id and f.is_current
);
```

The `unique ... where is_current and ...` indexes for service and category already exist (`20261123120000_portal_core.sql` L122–127), so the new default gets the same protection.

### 6.4 API: resolve with the default

`effectiveFormDefinition` (`index.ts` ~L1107) and the booking path (~L2040) both need the third level. Extract one function and use it in both places:

```ts
async function currentDefinitions(serviceIds: string[], categoryIds: string[]) {
  const [byService, byCategory, fallback] = await Promise.all([
    serviceIds.length
      ? admin.from('service_form_definitions').select('id, service_id, category_id, version, schema, is_current')
          .eq('is_current', true).in('service_id', serviceIds)
      : Promise.resolve({ data: [], error: null }),
    categoryIds.length
      ? admin.from('service_form_definitions').select('id, service_id, category_id, version, schema, is_current')
          .eq('is_current', true).in('category_id', categoryIds)
      : Promise.resolve({ data: [], error: null }),
    admin.from('service_form_definitions').select('id, service_id, category_id, version, schema, is_current')
      .eq('is_current', true).eq('is_default', true).maybeSingle(),
  ]);
  const failure = byService.error ?? byCategory.error ?? fallback.error;
  if (failure) throw new HTTPException(500, { message: failure.message, cause: 'forms_read' });
  return {
    service: new Map((byService.data ?? []).map((f) => [f.service_id, f as FormDefinition])),
    category: new Map((byCategory.data ?? []).map((f) => [f.category_id, f as FormDefinition])),
    fallback: (fallback.data ?? null) as FormDefinition | null,
  };
}

const pick = (defs: Awaited<ReturnType<typeof currentDefinitions>>, s: BookableService) =>
  defs.service.get(s.id) ?? defs.category.get(s.category_id) ?? defs.fallback;
```

Booking creation then uses `pick(defs, entry.service)` for every item. Update the version-negotiation check (`applies`) to accept the default row too:

```ts
const applies =
  definition &&
  definition.is_current === true &&
  (serviceIds.includes(definition.service_id ?? '') ||
   categoryIds.includes(definition.category_id ?? '') ||
   definition.is_default === true);
```

### 6.5 Dashboard

- `lib/forms.ts`: `loadFormCatalogue` returns the default definition as a third owner kind, `'default'`. `FormOwnerKind` becomes `'default' | 'category' | 'service'`. `publishForm` writes `is_default = true` with both owner ids null when `owner.kind === 'default'`.
- `Forms.tsx`: add "All services (default)" at the top of the owner select.
- `effectiveDefinition` falls through to the default so the page shows "Inherits default v1" instead of "No form yet".
- **Creating a service in a new category:** the category already has its seeded form, so the service inherits it immediately. The Catalogue "New service" dialog gets a checkbox: "Give this service its own booking form (copy of its category's)". Ticking it calls `publishForm({kind:'service', id}, categorySchema, user.id)` right after the insert, so editors can start customising straight away.
- **Creating a category:** the Catalogue "New category" dialog gets a "Start from" select (Default form, or any existing category). The trigger above uses the parent category; for a copy from a sibling, call `publishForm` from the dialog after insert.
- Deleting a category or service cascades to its definitions (`on delete cascade`), and old bookings keep their snapshot, so history is safe.

### 6.6 Client fallback

Keep `config/form-schemas.ts` as the offline and no-API fallback only. When the API is configured, a `null` definition should never occur; if it does, log it and use `defaultSchema`.

---

## 7. Required and optional fields, end to end

### 7.1 Flow

1. Editor flips **Customer must answer** in the Inspector.
2. **Publish** writes a new version. The old row is retired, the new row becomes current.
3. App: `loadFormDefinition` serves the cached copy for up to 24 h.
4. Customer submits. The request carries `form.definitionId`.
5. Server checks that id is still current. If not, `409 form_version_stale`. The app clears its cache and re-fetches (`forgetFormDefinition`), so the customer sees the new questions and re-confirms.
6. If it is current, the server validates the answers against that definition.

Result: a change to required/optional is enforced within one booking attempt even if a phone has a stale cache.

### 7.2 Fix G6: server must honour `showIf`

`formAnswerError` (`index.ts` ~L205) treats every field as visible. The app only requires visible fields (`visibleFields` in `form-schema.ts`). Add the same rule server-side.

```ts
type ShowIf = { fieldId: string; op: 'eq'|'neq'|'in'|'gt'|'lt'|'truthy'; value?: unknown };
type FormFieldDef = {
  // existing keys...
  showIf?: ShowIf;
};

const answerOf = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as { value?: unknown }).value : v);

function conditionHolds(rule: ShowIf, answers: Record<string, unknown>): boolean {
  const actual = answerOf(answers[rule.fieldId]);
  switch (rule.op) {
    case 'truthy': return !isBlank(actual) && actual !== false;
    case 'eq':     return String(actual) === String(rule.value);
    case 'neq':    return String(actual) !== String(rule.value);
    case 'in':     return Array.isArray(rule.value) && rule.value.map(String).includes(String(actual));
    case 'gt':     return Number(actual) > Number(rule.value);
    case 'lt':     return Number(actual) < Number(rule.value);
  }
}

function formAnswerError(form: FormDefinition, answers: Record<string, unknown>): string | null {
  const fields = formFields(form);
  const allowed = new Set(fields.map((f) => f.id).filter(Boolean));
  const unknown = Object.keys(answers).find((key) => !allowed.has(key));
  if (unknown) return `Unknown form field: ${unknown}.`;

  // Visibility is evaluated in schema order, like the client.
  const visible = fields.filter((f) => !f.showIf || conditionHolds(f.showIf, answers));

  for (const field of visible) {
    // ...existing required / type checks, unchanged
  }
  return null;
}
```

Answers for a field that is hidden are accepted but ignored; strip them before the snapshot is written so the drawer never shows an answer the customer could not see:

```ts
const visibleIds = new Set(visible.map((f) => f.id));
const cleanAnswers = Object.fromEntries(Object.entries(answers).filter(([k]) => visibleIds.has(k)));
```

### 7.3 Editing rules the dashboard enforces

- A field that other fields depend on (`dependentsOf` in `lib/forms.ts`) cannot be deleted, and cannot be made hidden-by-default, until the dependents are changed. The Inspector already lists dependents; make the Delete button respect it.
- Making a field **required** when it has a `showIf` is allowed. It is only required while visible.
- Make a field **required** with no `media-slot` support: `media-slot` fields are checked by `mediaRequired` plus `maxMedia`, not by `required`. Show the toggle as "Photos required" for that type so editors are not misled.
- Changing the **id** of a published field is blocked. Ids are the join key between answers and questions.
- Deleting a field shows: "Existing bookings keep their answer. New bookings will not ask this."

### 7.4 Stage 1 required switches

Stage 1 inputs are structural, not free fields:

| Item | Can editor change required? |
|---|---|
| Frequency | Always has a value (defaults to One time). Not required-toggleable |
| Materials | Always has a value (defaults to No) |
| Instructions | Add `instructionsRequired?: boolean` to `BookingDetailsConfig`. Default false. App blocks Next when true and empty. Server checks the same on `POST /bookings` |
| Extras | Optional by nature. Add `extras.minimum?: number` only if a service ever needs "pick at least one" |

---

## 8. Booking drawer: show exactly what was entered

### 8.1 Principle

A booking never reads the live form. It reads its own **snapshot**, frozen at booking time. Therefore:

- A field **added** after a booking appears only on bookings made after the publish.
- A field **deleted** stops appearing on new bookings, and still appears on old bookings with the label it had.
- A field **renamed** shows the old label on old bookings.
- A required/optional change never affects how an old booking is displayed.

The snapshot table already stores `questions` (the whole schema as asked) and `answers`. What is missing is Stage 1 (G5) and one defensive pass over answers (G9).

### 8.2 Persist Stage 1 (fixes G5)

`backend/supabase/migrations/20261206092000_snapshot_stage1.sql`

```sql
alter table public.booking_form_snapshots
  add column if not exists details jsonb not null default '{}'::jsonb,
  add column if not exists extras  jsonb not null default '[]'::jsonb;

comment on column public.booking_form_snapshots.details is
  'Stage 1 answers as entered: frequency, materials, instructions, cleaners, hours';
comment on column public.booking_form_snapshots.extras is
  'Extras chosen, frozen with name, icon, minutes, price and bullets at booking time';

-- One snapshot per booked service, so multi-item bookings keep every answer (G10).
alter table public.booking_form_snapshots
  add column if not exists service_id uuid references public.services (id);
alter table public.booking_form_snapshots
  drop constraint if exists booking_form_snapshots_booking_id_key;
create unique index if not exists booking_form_snapshots_booking_service
  on public.booking_form_snapshots (booking_id, coalesce(service_id, '00000000-0000-0000-0000-000000000000'));
```

In `POST /bookings` (`index.ts` ~L2142), build the Stage 1 payload from the **server's** definition, never from the client's labels:

```ts
type ExtraCfg = { id: string; name: string; description?: string; icon?: string; minutes: number; price: number; active?: boolean; included?: string[]; notIncluded?: string[] };

const stage1Details = (body.details ?? {}) as Record<string, unknown>;
const pickedIds = Array.isArray(body.addOns) ? (body.addOns as unknown[]).filter((v): v is string => typeof v === 'string') : [];

const schemaExtras = ((serverForm?.schema as { booking?: { extras?: { items?: ExtraCfg[] } } } | null)?.booking?.extras?.items ?? [])
  .filter((item) => item.active !== false);
const known = new Map(schemaExtras.map((item) => [item.id, item]));

const unknownExtra = pickedIds.find((id) => !known.has(id));
if (unknownExtra) return fail(c, 400, 'invalid_extra', `That extra is no longer offered: ${unknownExtra}.`);

const extrasSnapshot = pickedIds.map((id) => {
  const e = known.get(id)!;
  return { id: e.id, name: e.name, description: e.description ?? '', icon: e.icon ?? 'sparkles',
           minutes: e.minutes, price: e.price, included: e.included ?? [], notIncluded: e.notIncluded ?? [] };
});

const detailsSnapshot = {
  frequency: ['once', 'weekly', 'severalPerWeek'].includes(String(stage1Details.frequency)) ? stage1Details.frequency : 'once',
  materials: stage1Details.materials === true,
  instructions: typeof stage1Details.instructions === 'string' ? stage1Details.instructions.trim().slice(0, 300) : '',
  cleaners: Number.isFinite(Number(stage1Details.cleaners)) ? Number(stage1Details.cleaners) : 1,
  hours: Number.isFinite(Number(stage1Details.hours)) ? Number(stage1Details.hours) : null,
};

await admin.from('booking_form_snapshots').insert({
  booking_id: booking.id,
  service_id: entry.service.id,
  form_definition_id: serverForm.id,
  form_version: serverForm.version,
  questions: serverForm.schema ?? {},
  answers: cleanAnswers,
  details: detailsSnapshot,
  extras: extrasSnapshot,
});
```

Loop this insert over every `resolved` entry so each service gets its own snapshot (G10). Extras are frozen with their name, minutes and price, so deleting or renaming an extra later cannot change an old booking.

Extras pricing: the server currently returns `addOns: 0` in `priceBreakdown` and prices only `service.price × quantity`. Fixed-price bookings must include extras server-side, otherwise the app total and the stored `total_price` disagree. Add after the item totals:

```ts
const extrasTotal = extrasSnapshot.reduce((sum, e) => sum + e.price, 0);
const extrasMinutes = extrasSnapshot.reduce((sum, e) => sum + e.minutes, 0);
// total += extrasTotal;  minutes += extrasMinutes;  priceBreakdown.addOns = extrasTotal;
```

Hourly and quote bookings keep `total_price = 0` until the desk prices them, but the extras are still saved and visible to the desk in the drawer.

### 8.3 Drawer data model (`admin-web/src/types.ts`)

Replace the flat `facts` with grouped, ordered sections:

```ts
export type BookingScopeFact = { label: string; value: string; removed?: boolean };

export type BookingScopeGroup = {
  id: string;
  title: string;                 // "Details", "Extras", or the step title as asked
  facts: BookingScopeFact[];
};

// in Booking
scope?: {
  summary: string;
  groups?: BookingScopeGroup[];  // new
  facts?: BookingScopeFact[];    // kept for one release so nothing else breaks
  formVersion?: number;
};
```

### 8.4 Building the groups (`admin-web/src/lib/queries.ts`, replaces L253–300)

```ts
const FREQUENCY_LABEL: Record<string, string> = {
  once: 'One time', weekly: 'Weekly', severalPerWeek: 'Several times a week',
};

const humanise = (id: string) => id.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

const buildGroups = (snapshot: SnapshotRow): BookingScopeGroup[] => {
  const questions = (snapshot.questions ?? {}) as SnapshotQuestions;
  const answers = (snapshot.answers ?? {}) as Record<string, unknown>;
  const groups: BookingScopeGroup[] = [];

  // Stage 1 · Details, from the frozen details
  const d = (snapshot.details ?? {}) as Record<string, unknown>;
  const detailFacts: BookingScopeFact[] = [];
  if (d.frequency) detailFacts.push({ label: 'How often', value: FREQUENCY_LABEL[String(d.frequency)] ?? String(d.frequency) });
  if (d.cleaners) detailFacts.push({ label: 'Crew', value: `${d.cleaners} ${Number(d.cleaners) === 1 ? 'person' : 'people'}` });
  if (d.hours) detailFacts.push({ label: 'Booked length', value: `${d.hours} h` });
  if (typeof d.materials === 'boolean') detailFacts.push({ label: 'Materials supplied by Gabfix', value: d.materials ? 'Yes' : 'No' });
  if (typeof d.instructions === 'string' && d.instructions) detailFacts.push({ label: 'Instructions', value: d.instructions });
  if (detailFacts.length) groups.push({ id: 'details', title: 'Details', facts: detailFacts });

  // Stage 1 · Extras, from the frozen extras
  const extras = Array.isArray(snapshot.extras) ? (snapshot.extras as { name: string; minutes: number; price: number }[]) : [];
  if (extras.length) {
    groups.push({
      id: 'extras',
      title: 'Extras',
      facts: extras.map((e) => ({ label: e.name, value: `+${e.minutes} min · ${ugx(e.price)}` })),
    });
  }

  // Stage 2 · Job scope, every question as asked, in order
  const known = new Set<string>();
  for (const section of questions.sections ?? []) {
    const facts: BookingScopeFact[] = [];
    for (const field of section.fields ?? []) {
      if (!field.id) continue;
      known.add(field.id);
      if (field.type === 'media-slot') continue;            // photos are shown in the media panel
      const value = answerText(field, answers[field.id]);
      if (value) facts.push({ label: field.label ?? humanise(field.id), value });
    }
    if (facts.length) groups.push({ id: section.id ?? section.title ?? 'scope', title: section.title || 'Job scope', facts });
  }

  // Safety net (G9): an answer whose question is missing from the snapshot still shows
  const orphans: BookingScopeFact[] = [];
  for (const [id, raw] of Object.entries(answers)) {
    if (known.has(id)) continue;
    const value = answerText({ id }, raw);
    if (value) orphans.push({ label: humanise(id), value });
  }
  if (orphans.length) groups.push({ id: 'other', title: 'Other answers', facts: orphans });

  return groups;
};
```

`answerText` stays as it is today, with two additions:

```ts
// unit-aware counters and numbers
if (typeof answer === 'number') return field.unit ? `${answer} ${field.unit}` : String(answer);
// multiselect: show labels even for option ids that were later removed from the form
// (already handled: falls back to String(value))
```

Map the result per booking and per service:

```ts
const groupsByBooking = new Map<string, BookingScopeGroup[]>();
for (const snapshot of snapshots) {
  const groups = buildGroups(snapshot);
  if (groups.length === 0) continue;
  const prefix = snapshots.filter((s) => s.booking_id === snapshot.booking_id).length > 1
    ? `${serviceNameById.get(snapshot.service_id) ?? 'Service'} · `
    : '';
  const list = groupsByBooking.get(snapshot.booking_id) ?? [];
  list.push(...groups.map((g) => ({ ...g, title: prefix + g.title })));
  groupsByBooking.set(snapshot.booking_id, list);
}
```

Select the new columns in the existing query (L144):

```ts
supabase.from('booking_form_snapshots').select('booking_id, service_id, form_version, questions, answers, details, extras'),
```

### 8.5 Drawer rendering (`admin-web/src/components/BookingDetailsDialog.tsx`, replaces L178–192)

```tsx
{booking.scope?.groups?.length ? (
  <div className="detail-section">
    <strong className="detail-section-title">
      Booking details
      {booking.scope.formVersion ? <small className="cell-sub"> · form v{booking.scope.formVersion}</small> : null}
    </strong>
    {booking.scope.groups.map((group) => (
      <div key={group.id} className="detail-group">
        <span className="detail-group-title">{group.title}</span>
        <dl className="detail-facts">
          {group.facts.map((fact, index) => (
            <div key={`${fact.label}-${index}`} className="detail-fact">
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    ))}
  </div>
) : booking.scope ? (
  /* legacy: existing summary + facts block, unchanged, for old bookings with no groups */
) : null}
```

Keys include the index, so two fields with the same label cannot collide (the current `key={fact.label}` can).

Order on screen: Details, Extras, then each Job scope step in the order the customer saw it. Photos stay in the existing Media panel below.

### 8.6 Behaviour matrix

| Event after a booking | Old booking in drawer | New booking in drawer |
|---|---|---|
| Field added to Job scope | Not shown (never asked) | Shown |
| Field deleted | Still shown with its original label and answer | Not shown |
| Field renamed | Old label | New label |
| Option removed from a select | Old option label shown | Option no longer offered |
| Required ↔ optional | No change | Blank optional answers are hidden |
| Extra added | Not shown | Shown if chosen |
| Extra deleted or renamed | Frozen name, minutes, price | Not offered |
| Frequency wording changed | Shows the frequency value, not the card wording | Same |
| Hidden by `showIf` | Not shown (stripped on save) | Not shown |

### 8.7 Other places that should read the same groups

- `Quotes.tsx` and `Approvals.tsx` (desk pricing a request): show the same `groups` above the price form.
- Technician app job card and the customer's own booking page: reuse `buildGroups` from a shared module, so what the technician sees matches the drawer. Move `buildGroups` and `answerText` to `admin-web/src/lib/snapshot.ts` now to avoid copies.
- Receipts (`client-app/src/lib/receipt.ts`): use frozen `extras` for line items.

---

## 9. Frontend/Backend contract summary

| Concern | Source of truth | Saved where |
|---|---|---|
| Summary page copy | `services` row | Dashboard → Catalogue |
| Stage 1 copy, frequency cards, extras | `schema.booking` of the current definition | Dashboard → Booking forms |
| Stage 2 questions | `schema.sections` | Dashboard → Booking forms |
| Frequency discount % | Rate card (`pricing.frequencyDiscounts`) | Dashboard → Settings |
| What the customer chose | `booking_form_snapshots.details / extras / answers` | Written by `POST /bookings` |
| What the drawer shows | The snapshot of that booking only | Read-only |

---

## 10. Tests to add

**Backend** (`backend/tests/api-contract.test.mjs`)

1. Create a category, then a service in it. `GET /services/:slug/form` returns the seeded category form, not `null`.
2. Delete a category's form row: the same call returns the global default.
3. Required field hidden by `showIf`: booking succeeds without it.
4. Required field visible and blank: `400 invalid_form_answers`.
5. Publish a new version, then book with the old `definitionId`: `409 form_version_stale`.
6. Book with an extra id that is inactive or deleted: `400 invalid_extra`.
7. Booking snapshot contains `details`, `extras` and `answers`, and `answers` has no hidden fields.
8. Two-service booking creates two snapshots.

**Admin** (`admin-web/tests/admin-smoke.spec.ts`)

1. Stage tabs: switching shows the right editor and phone preview; Publish is disabled while Stage 1 has an error.
2. Bullet editor: Enter adds a row, Backspace on empty removes it, saved value has no blanks.
3. Drawer: create a booking, publish a form that adds one field and removes one, open both bookings, check the matrix in 8.6.

**Client** (`client-app/src/lib/__tests__`)

1. `normalizeServiceContent` keeps `[]` as empty and falls back on `undefined`.
2. `details.tsx` frequency merge: disabled option hidden, badge from rate card.
3. `add-ons.tsx` redirects to scope when no active extras.

---

## 11. Order of work

1. Migrations `20261206090000`, `20261206091000`, `20261206092000`.
2. Backend: `showIf` fix, `currentDefinitions`, snapshot writes, extras pricing, `GET /services/:slug` fields.
3. Shared types in `form-schema.ts`, `extra-icons.ts`, `service-content.ts`.
4. Client screens: summary page, `details.tsx`, `add-ons.tsx`.
5. Dashboard: `BulletListEditor`, Catalogue editor, `useFormDraft.patchBooking`, `StageTabs`, `Stage1Editor`, `FormWorkspace`, `PhonePreview`.
6. Dashboard: `lib/snapshot.ts`, `queries.ts`, `BookingDetailsDialog.tsx`.
7. Tests in section 10.
8. Run `npm run typecheck` in `admin-web` and `client-app`, then the backend contract suite.

Rollout notes:

- All new schema keys are optional, so published forms and older app builds keep working.
- Bookings made before migration `092000` have no `details` or `extras`. The drawer simply omits those two groups for them.
- The 24 h client cache (G11): lower `CACHE_TTL_MS` in `client-app/src/lib/api/forms.ts` to 1 hour, and refresh the definition on every booking start. The server's `form_version_stale` check is the safety net either way.

---

## 12. Open questions

1. Is "second page of Stage 1" the Add extras page?
2. For hourly and quote services, should chosen extras change the total the customer sees, or only be recorded for the desk to price?
3. Should the frequency discount percentage ever be editable per service, or stay on the global rate card?
4. Should FAQs be removed from the database later, or moved to the Help centre?
5. Do technicians need to see Stage 1 info (frequency, materials, instructions) on their job card? The shared `buildGroups` makes this one line.
