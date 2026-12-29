import { Fragment, useMemo } from 'react';
import {
  requiresQuote,
  schemaLayout,
  suggestedMinutes,
  validateAnswers,
  visibleFields,
  type FormField,
  type FormSchema,
  type FormValue,
} from '@mobile/lib/form-schema';

import { cx, ugx } from '../../lib/format';
import type { PreviewServiceItem } from '../../lib/forms';
import { Icon } from '../Icon';
import { PreviewField } from './PreviewFields';

const formatMinutes = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
};

type SelectorRow = {
  id: string;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  maxQuantity: number;
};

/** Item rows for a priced item selector: the field's saved items, else the live catalogue. */
const selectorRowsFor = (
  field: FormField,
  items: readonly PreviewServiceItem[],
): SelectorRow[] => {
  const rows: SelectorRow[] =
    field.options && field.options.length > 0
      ? field.options.map((option) => ({
          id: option.id,
          name: option.label,
          description: option.description ?? '',
          price: option.price ?? 0,
          durationMinutes: option.minutes ?? 0,
          maxQuantity: option.maxQuantity ?? 10,
        }))
      : items.map((item) => ({ ...item }));
  return rows.filter((item) => Number.isInteger(item.maxQuantity) && item.maxQuantity > 0);
};

function PricedItemSelector({
  field,
  items,
  itemsTitle,
  itemCounts,
  onItemCount,
}: {
  field: FormField;
  items: readonly PreviewServiceItem[];
  itemsTitle?: string | null;
  itemCounts: Record<string, number>;
  onItemCount?: (itemId: string, next: number) => void;
}) {
  const rows = selectorRowsFor(field, items);
  const picked = rows
    .map((item) => ({ item, quantity: itemCounts[item.id] ?? 0 }))
    .filter((entry) => entry.quantity > 0);
  const pickedCount = picked.reduce((sum, entry) => sum + entry.quantity, 0);
  const pickedTotal = picked.reduce((sum, entry) => sum + entry.item.price * entry.quantity, 0);
  const pickedMinutes = picked.reduce(
    (sum, entry) => sum + entry.item.durationMinutes * entry.quantity,
    0,
  );

  return (
    <div className="phone-items">
      <p className="phone-items-title">
        {field.label.trim() || itemsTitle?.trim() || 'Choose your items'}
      </p>
      <p className="preview-helper">
        {field.helper?.trim() ||
          'Pick at least one. The total and visit length update as you choose.'}
      </p>
      {rows.length === 0 ? (
        <p className="phone-empty">
          No active items in this service catalogue yet. Add them on the Catalogue page.
        </p>
      ) : (
        rows.map((item) => {
          const count = itemCounts[item.id] ?? 0;
          const max = item.maxQuantity;
          return (
            <div key={item.id} className="phone-item-row">
              <div className="phone-item-body">
                <strong>{item.name}</strong>
                {item.description ? <small>{item.description}</small> : null}
                <span>
                  {ugx(item.price)} · {item.durationMinutes} min
                </span>
              </div>
              <span className="phone-counter">
                <button
                  type="button"
                  aria-label={`Remove one ${item.name}`}
                  disabled={count <= 0}
                  onClick={() => onItemCount?.(item.id, count - 1)}
                >
                  −
                </button>
                <strong>{count}</strong>
                <button
                  type="button"
                  aria-label={`Add one ${item.name}`}
                  disabled={count >= max}
                  onClick={() => onItemCount?.(item.id, count + 1)}
                >
                  +
                </button>
              </span>
            </div>
          );
        })
      )}
      {pickedCount > 0 ? (
        <p className="phone-result">
          {pickedCount} item{pickedCount === 1 ? '' : 's'} · {pickedMinutes} min ·{' '}
          {ugx(pickedTotal)}
        </p>
      ) : null}
    </div>
  );
}

/** One section's worth of answers, using the app's own visibility and validation rules. */
export function collectScopeErrors(
  draft: FormSchema,
  sections: FormSchema['sections'],
  answers: Record<string, FormValue>,
  mediaCounts: Record<string, number>,
): Record<string, string> {
  const visible = new Set(visibleFields(draft, answers).map((field) => field.id));
  const found: Record<string, string> = {};
  for (const item of sections) {
    for (const field of item.fields.filter((entry) => visible.has(entry.id))) {
      const single = validateAnswers(
        { ...draft, sections: [{ ...item, fields: [field] }] },
        answers,
        mediaCounts[field.id] ?? 0,
      );
      if (single[field.id]) found[field.id] = single[field.id]!;
    }
  }
  return found;
}

/** The customer's Job scope body, for the active step. */
export function ScopeScreen({
  draft,
  stepId,
  mode,
  answers,
  onAnswer,
  mediaCounts,
  onAddMedia,
  showErrors,
  selectedFieldId,
  onSelectField,
  resetKey,
  items = [],
  itemsTitle,
  itemCounts = {},
  onItemCount,
}: {
  draft: FormSchema;
  stepId: string;
  mode: 'edit' | 'customer';
  answers: Record<string, FormValue>;
  onAnswer: (fieldId: string, value: FormValue) => void;
  mediaCounts: Record<string, number>;
  onAddMedia: (fieldId: string, max: number) => void;
  showErrors: boolean;
  selectedFieldId: string | null;
  onSelectField: (fieldId: string | null) => void;
  resetKey: number;
  /** Active items for the selected service, shown where a priced item selector sits. */
  items?: readonly PreviewServiceItem[];
  itemsTitle?: string | null;
  itemCounts?: Record<string, number>;
  onItemCount?: (itemId: string, next: number) => void;
}) {
  const sections = draft.sections;
  const paged = schemaLayout(draft) === 'steps' && sections.length > 1;
  const index = Math.max(
    sections.findIndex((section) => section.id === stepId),
    0,
  );
  const section = sections[index];
  // One screen layout shows every section stacked, exactly like the app does for
  // schemas without `layout: 'steps'`.
  const shownSections = paged ? (section ? [section] : []) : sections;
  const visible = useMemo(
    () => new Set(visibleFields(draft, answers).map((field) => field.id)),
    [draft, answers],
  );
  const visibleIn = (item: (typeof sections)[number]) =>
    item.fields.filter((field) => visible.has(field.id));

  const errors = showErrors ? collectScopeErrors(draft, shownSections, answers, mediaCounts) : {};
  const minutes = suggestedMinutes(draft, answers);
  const quote = requiresQuote(draft, answers);
  const last = index === sections.length - 1;
  const hasVisibleFields = shownSections.some((item) => visibleIn(item).length > 0);

  return (
    <div key={`${paged ? section?.id ?? 'empty' : 'single'}-${resetKey}`}>
      <h3>{draft.heading || 'Tell us about the job'}</h3>

      {!hasVisibleFields ? (
        <p className="phone-empty">
          {paged ? 'No visible questions on this step yet.' : 'No visible questions yet.'}
        </p>
      ) : null}

      {shownSections.map((item) => {
        const fields = visibleIn(item);
        if (fields.length === 0) return null;
        return (
          <Fragment key={item.id}>
            {item.title ? <p className="phone-section-title">{item.title}</p> : null}
            {fields.map((field) => (
              <div
                key={field.id}
                className={cx(
                  'phone-field',
                  mode === 'edit' && 'is-selectable',
                  mode === 'edit' && selectedFieldId === field.id && 'is-selected',
                )}
                onClick={(event) => {
                  if (mode !== 'edit') return;
                  event.stopPropagation();
                  onSelectField(field.id);
                }}
              >
                <PreviewField
                  field={field}
                  value={answers[field.id]}
                  error={errors[field.id]}
                  mediaCount={mediaCounts[field.id] ?? 0}
                  onChange={(value) => onAnswer(field.id, value)}
                  onAddMedia={() => onAddMedia(field.id, field.maxMedia ?? 5)}
                />
                {field.type === 'priced_item_selector' ? (
                  <PricedItemSelector
                    field={field}
                    items={items}
                    itemsTitle={itemsTitle}
                    itemCounts={itemCounts}
                    onItemCount={onItemCount}
                  />
                ) : null}
                {mode === 'edit' && field.showIf ? (
                  <span className="phone-rule-badge">Conditional · {field.id}</span>
                ) : null}
                {mode === 'edit' && field.type === 'priced_item_selector' ? (
                  <span className="phone-rule-badge">Priced item selector · {field.id}</span>
                ) : null}
              </div>
            ))}
          </Fragment>
        );
      })}

      {minutes !== undefined ? <p className="phone-result">About {formatMinutes(minutes)}</p> : null}
      {quote ? (
        <p className="phone-quote">We will confirm the price after reviewing the details.</p>
      ) : null}
      {draft.mediaHint && (!paged || last) ? (
        <p className="phone-media-hint">
          <Icon name="camera" size={14} /> {draft.mediaHint}
        </p>
      ) : null}
    </div>
  );
}
