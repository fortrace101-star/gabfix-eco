import type { BookingExtraConfig, FormSchema } from '@mobile/lib/form-schema';
import { EXTRA_ICON_NAMES } from '@mobile/config/extra-icon-names';
import { STAGE1_DEFAULTS as D } from '@mobile/lib/stage1-defaults';

import { Field, Toggle } from '../ui';
import { BulletListEditor } from './BulletListEditor';
import { nextId } from '../../lib/form-fields';

type BookingPatch = {
  details?: Partial<NonNullable<FormSchema['booking']>['details']>;
  extras?: Partial<NonNullable<FormSchema['booking']>['extras']>;
};

/** A new extra starts blank: `validateBooking` refuses to publish it without a name. */
export function newExtra(items: BookingExtraConfig[]): BookingExtraConfig {
  return {
    id: nextId(new Set(items.map((item) => item.id)), 'extra'),
    name: '',
    description: '',
    minutes: 0,
    price: 0,
    icon: 'sparkles',
    active: true,
    included: [],
    notIncluded: [],
  };
}

/** Stage 1 · Extras: the page copy and one card per extra. */
export function ExtrasPageEditor({
  draft,
  patchBooking,
  errors,
}: {
  draft: FormSchema;
  patchBooking: (patch: BookingPatch) => void;
  errors: string[];
}) {
  const x = draft.booking?.extras ?? {};
  const items = x.items ?? [];

  const setItem = (index: number, patch: Partial<BookingExtraConfig>) =>
    patchBooking({ extras: { items: items.map((item, i) => (i === index ? { ...item, ...patch } : item)) } });

  return (
    <div className="editor-cards">
      <section className="editor-card is-wide">
        <h3>Page</h3>
        <Field label="Show the extras page">
          <Toggle
            checked={x.enabled !== false}
            onChange={(value) => patchBooking({ extras: { enabled: value } })}
            label="Show extras"
          />
        </Field>
        <div className="editor-cards">
          <Field label="Page heading">
            <input
              id="f-extras.heading"
              className="text-input"
              value={x.heading ?? ''}
              placeholder={D.extras.heading}
              onChange={(event) => patchBooking({ extras: { heading: event.target.value } })}
            />
          </Field>
          <Field label="Intro line">
            <input
              id="f-extras.intro"
              className="text-input"
              value={x.intro ?? ''}
              placeholder={D.extras.intro}
              onChange={(event) => patchBooking({ extras: { intro: event.target.value } })}
            />
          </Field>
          <Field label="Footnote">
            <input
              id="f-extras.footnote"
              className="text-input"
              value={x.footnote ?? ''}
              placeholder="Shown under the list"
              onChange={(event) => patchBooking({ extras: { footnote: event.target.value } })}
            />
          </Field>
        </div>
      </section>

      {items.map((item, index) => (
        <fieldset key={item.id} className={`editor-card extra-card${item.active === false ? ' is-off' : ''}`}>
          <legend>{item.name || `Extra ${index + 1}`}</legend>
          <Field label="Extra name">
            <input
              id={`f-extras.item.${index}.name`}
              className="text-input"
              placeholder="e.g. Inside the oven"
              maxLength={40}
              value={item.name}
              onChange={(event) => setItem(index, { name: event.target.value })}
            />
          </Field>
          <Field label="Short description">
            <input
              className="text-input"
              placeholder="One line customers read before adding it"
              maxLength={90}
              value={item.description}
              onChange={(event) => setItem(index, { description: event.target.value })}
            />
          </Field>
          <Field label="Icon">
            <select
              className="text-input"
              value={item.icon ?? 'sparkles'}
              onChange={(event) => setItem(index, { icon: event.target.value as BookingExtraConfig['icon'] })}
            >
              {EXTRA_ICON_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <div className="two-col">
            <Field label="Added minutes">
              <input
                className="text-input"
                type="number"
                min={0}
                step={5}
                placeholder="30"
                value={item.minutes || ''}
                onChange={(event) =>
                  setItem(index, { minutes: Math.max(0, Math.round(Number(event.target.value) || 0)) })
                }
              />
            </Field>
            <Field label="Price (UGX)">
              <input
                className="text-input"
                type="number"
                min={0}
                step={500}
                placeholder="0"
                value={item.price || ''}
                onChange={(event) =>
                  setItem(index, { price: Math.max(0, Math.round(Number(event.target.value) || 0)) })
                }
              />
            </Field>
          </div>
          <Field label="What's included">
            <BulletListEditor
              label="What's included"
              glyph="check"
              value={item.included ?? []}
              onChange={(included) => setItem(index, { included })}
            />
          </Field>
          <Field label="Not included">
            <BulletListEditor
              label="Not included"
              glyph="cross"
              value={item.notIncluded ?? []}
              onChange={(notIncluded) => setItem(index, { notIncluded })}
            />
          </Field>
          <div className="extra-actions">
            <Toggle
              checked={item.active !== false}
              onChange={(value) => setItem(index, { active: value })}
              label="Active"
            />
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => patchBooking({ extras: { items: items.filter((_, i) => i !== index) } })}
            >
              Remove
            </button>
          </div>
        </fieldset>
      ))}

      <button
        type="button"
        className="btn btn-primary"
        disabled={items.length >= 12}
        onClick={() => patchBooking({ extras: { items: [...items, newExtra(items)] } })}
      >
        Add extra · {items.length}/12
      </button>

      {errors.length > 0 ? (
        <ul className="stage-errors">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
