import { Fragment, useMemo } from 'react';
import {
  requiresQuote,
  schemaLayout,
  suggestedMinutes,
  validateAnswers,
  visibleFields,
  type FormSchema,
  type FormValue,
} from '@mobile/lib/form-schema';

import { cx } from '../../lib/format';
import { Icon } from '../Icon';
import { PreviewField } from './PreviewFields';

const formatMinutes = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
};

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
                {mode === 'edit' && field.showIf ? (
                  <span className="phone-rule-badge">Conditional · {field.id}</span>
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
