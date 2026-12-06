import type { BookingExtraConfig, FormSchema, FrequencyOptionConfig } from '@mobile/lib/form-schema';
import { EXTRA_ICON_NAMES } from '@mobile/config/extra-icons';
import { Field, Toggle } from '../ui';
import { BulletListEditor } from './BulletListEditor';
import { nextId } from '../../lib/form-fields';

const FREQ: { id: FrequencyOptionConfig['id']; fallback: string }[] = [
  { id: 'once', fallback: 'One time' },
  { id: 'weekly', fallback: 'Weekly' },
  { id: 'severalPerWeek', fallback: 'Several times a week' },
];

export function newExtra(items: BookingExtraConfig[]): BookingExtraConfig {
  return {
    id: nextId(new Set(items.map((i) => i.id)), 'extra'),
    name: 'New extra',
    description: '',
    minutes: 30,
    price: 0,
    icon: 'sparkles',
    active: true,
    included: [],
    notIncluded: [],
  };
}

export function Stage1Editor({ draft, page, onPage, patchBooking, errors }: {
  draft: FormSchema;
  page: 'pricing' | 'extras';
  onPage: (page: 'pricing' | 'extras') => void;
  patchBooking: (patch: {
    details?: Partial<NonNullable<FormSchema['booking']>['details']>;
    extras?: Partial<NonNullable<FormSchema['booking']>['extras']>;
  }) => void;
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

          <Field label="Show materials section">
            <Toggle checked={d.showMaterials !== false} onChange={(v) => patchBooking({ details: { showMaterials: v } })} label="Show materials" />
          </Field>
          <Field label="Materials label"><input className="text-input" value={d.materialsLabel ?? ''} onChange={(e) => patchBooking({ details: { materialsLabel: e.target.value } })} /></Field>
          <Field label="Materials hint"><input className="text-input" value={d.materialsHint ?? ''} onChange={(e) => patchBooking({ details: { materialsHint: e.target.value } })} /></Field>

          <Field label="Show instructions section">
            <Toggle checked={d.showInstructions !== false} onChange={(v) => patchBooking({ details: { showInstructions: v } })} label="Show instructions" />
          </Field>
          <Field label="Instructions label"><input className="text-input" value={d.instructionsLabel ?? ''} onChange={(e) => patchBooking({ details: { instructionsLabel: e.target.value } })} /></Field>
          <Field label="Instructions placeholder"><input className="text-input" value={d.instructionsPlaceholder ?? ''} onChange={(e) => patchBooking({ details: { instructionsPlaceholder: e.target.value } })} /></Field>
          <Field label="Instructions required">
            <Toggle checked={d.instructionsRequired !== false} onChange={(v) => patchBooking({ details: { instructionsRequired: v } })} label="Customer must answer" />
          </Field>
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
