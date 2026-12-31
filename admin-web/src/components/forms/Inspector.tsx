import {
  FIELD_TYPES,
  type FieldOption,
  type FieldType,
  type FormField,
  type FormSchema,
  type ShowIf,
} from '@mobile/lib/form-schema';

import {
  choiceOptions,
  conditionValueText,
  nextId,
  opLabels,
  parseConditionValue,
  typeLabels,
} from '../../lib/form-fields';
import type { PreviewServiceItem } from '../../lib/forms';
import { serviceItemsAsOptions } from '../../lib/forms';
import type { FormDraftController } from '../../lib/use-form-draft';
import { MAX_FIELDS_PER_STEP, MAX_STEPS } from '../../lib/use-form-draft';
import { useEffect } from 'react';
import { Icon } from '../Icon';
import { Button, Field, Toggle } from '../ui';
import { AutoTextarea } from './AutoTextarea';

/** Right pane: edits the selected step, or the selected field inside it. */
export function Inspector({
  draft,
  stepId,
  fieldId,
  published,
  onSelectStep,
  onSelectField,
  ctl,
  serviceItems = [],
}: {
  draft: FormSchema;
  stepId: string | null;
  fieldId: string | null;
  published: boolean;
  onSelectStep: (stepId: string) => void;
  onSelectField: (fieldId: string | null) => void;
  ctl: FormDraftController;
  /** Active catalogue items, used to seed a priced item selector with no saved options. */
  serviceItems?: readonly PreviewServiceItem[];
}) {
  const section = draft.sections.find((item) => item.id === stepId) ?? draft.sections[0] ?? null;

  useEffect(() => {
    if (!fieldId) return;
    const element = document.getElementById(`inspector-row-${fieldId}`);
    element?.scrollIntoView({ block: 'nearest' });
  }, [fieldId]);

  if (!section) {
    return (
      <aside className="workspace-inspector" aria-label="Inspector">
        <p className="inspector-empty">Add a step to start editing the form.</p>
      </aside>
    );
  }

  return (
    <aside className="workspace-inspector" aria-label="Inspector">
      <Field label="Step title" hint="Shown above the questions on this step">
        <AutoTextarea
          value={section.title}
          maxLength={60}
          onChange={(value) => ctl.patchSection(section.id, { title: value })}
        />
      </Field>

      <div className="inspector-fields">
        {section.fields.map((item) => {
          const selected = item.id === fieldId;
          return (
            <div key={item.id} className="inspector-field-block">
              <button
                type="button"
                id={`inspector-row-${item.id}`}
                className="inspector-field-row"
                aria-expanded={selected}
                onClick={() => onSelectField(selected ? null : item.id)}
              >
                <span>
                  <strong>{item.label || 'Untitled field'}</strong>
                  <small>
                    {typeLabels[item.type]}
                    {item.required ? ' · required' : ''}
                    {item.showIf ? ' · conditional' : ''}
                  </small>
                </span>
                <Icon name={selected ? 'chevronDown' : 'chevronRight'} size={14} />
              </button>
              {selected ? (
                <FieldInspector
                  draft={draft}
                  sectionId={section.id}
                  field={item}
                  published={published}
                  onSelectField={onSelectField}
                  ctl={ctl}
                  serviceItems={serviceItems}
                />
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="palette-actions">
        {FIELD_TYPES.map((type) => (
          <Button
            key={type}
            icon="plus"
            disabled={section.fields.length >= MAX_FIELDS_PER_STEP}
            onClick={() => {
              const added = ctl.addField(section.id, type);
              if (added) onSelectField(added.id);
            }}
          >
            {typeLabels[type]}
          </Button>
        ))}
      </div>

      <details className="inspector-group">
        <summary>Advanced</summary>
        <Field
          label="Step id"
          hint={published ? 'Saved answers use this id, so it is locked after publishing' : 'Stable key; never reused'}
        >
          <input
            className="text-input"
            value={section.id}
            disabled={published}
            onChange={(event) => {
              ctl.patchSectionId(section.id, event.target.value);
              onSelectStep(event.target.value.replace(/[^a-z0-9_-]/gi, '_').toLowerCase());
            }}
          />
        </Field>
        <div className="inspector-actions">
          <Button
            icon="download"
            disabled={draft.sections.length >= MAX_STEPS}
            onClick={() => {
              const id = ctl.duplicateSection(section.id);
              if (id) onSelectStep(id);
            }}
          >
            Duplicate step
          </Button>
          <Button
            variant="danger"
            icon="close"
            disabled={draft.sections.length <= 1}
            onClick={() => {
              if (ctl.dependentsCount(section.id) > 0) {
                const count = ctl.dependentsCount(section.id);
                if (
                  !window.confirm(
                    `${count} condition${count === 1 ? '' : 's'} depend on this step's fields. Deleting it removes those conditions too.`,
                  )
                ) {
                  return;
                }
              }
              ctl.deleteSection(section.id);
              onSelectField(null);
            }}
          >
            Delete step
          </Button>
        </div>
      </details>
    </aside>
  );
}

function FieldInspector({
  draft,
  sectionId,
  field,
  published,
  onSelectField,
  ctl,
  serviceItems,
}: {
  draft: FormSchema;
  sectionId: string;
  field: FormField;
  published: boolean;
  onSelectField: (fieldId: string | null) => void;
  ctl: FormDraftController;
  serviceItems: readonly PreviewServiceItem[];
}) {
  const section = draft.sections.find((item) => item.id === sectionId);
  const index = section?.fields.findIndex((item) => item.id === field.id) ?? -1;
  const allFields = draft.sections.flatMap((item) => item.fields);
  const currentIndex = allFields.findIndex((item) => item.id === field.id);
  const dependency = allFields.find((item) => item.id === field.showIf?.fieldId);
  const dependencyOptions = choiceOptions(dependency);

  const edit = (patch: Partial<FormField>) => ctl.patchField(sectionId, field.id, patch);
  const itemSelector = field.type === 'priced_item_selector';
  const selectorOptions: FieldOption[] = field.options ?? [];
  const usedPricedItemIds = new Set(
    allFields
      .filter((candidate) => candidate.type === 'priced_item_selector')
      .flatMap((candidate) => (candidate.options ?? []).map((option) => option.id)),
  );

  return (
    <div className="field-inspector">

      <Field
        label={itemSelector ? 'Question heading' : 'Question'}
        hint={itemSelector ? 'Shown above the items, e.g. “Choose the rooms to deep clean”' : undefined}
      >
        <AutoTextarea
          value={field.label}
          maxLength={60}
          onChange={(value) => edit({ label: value })}
        />
      </Field>

      <Field
        label="Helper text"
        hint={
          itemSelector
            ? 'Optional line under the heading, e.g. “Pick at least one. The total and visit length update as you choose.”'
            : 'Optional second line under the question'
        }
      >
        <AutoTextarea
          value={field.helper ?? ''}
          maxLength={140}
          onChange={(value) => edit({ helper: value })}
        />
      </Field>

      <Field label="Field type">
        <select
          className="text-input"
          value={field.type}
          onChange={(event) => {
            const type = event.target.value as FieldType;
            const patch: Partial<FormField> = { type };
            if ((type === 'select' || type === 'multiselect') && !field.options) {
              patch.options = [
                { id: 'option_1', label: 'Option 1' },
                { id: 'option_2', label: 'Option 2' },
              ];
            }
            edit(patch);
          }}
        >
          {FIELD_TYPES.map((type) => (
            <option key={type} value={type}>
              {typeLabels[type]}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Required">
        <span className="inline-field builder-toggle">
          <span>{field.required ? 'Customer must answer' : 'Optional'}</span>
          <Toggle
            checked={field.required}
            onChange={(next) => edit({ required: next })}
            label="Required field"
          />
        </span>
      </Field>

      {field.type === 'text' || field.type === 'textarea' ? (
        <Field label="Placeholder">
          <AutoTextarea
            value={field.placeholder ?? ''}
            onChange={(value) => edit({ placeholder: value })}
          />
        </Field>
      ) : null}

      {field.type === 'number' || field.type === 'counter' || field.type === 'measurement' ? (
        <div className="form-grid">
          <Field label="Minimum">
            <input
              className="text-input"
              type="number"
              value={field.min ?? ''}
              onChange={(event) =>
                edit({ min: event.target.value === '' ? undefined : Number(event.target.value) })
              }
            />
          </Field>
          <Field label="Maximum">
            <input
              className="text-input"
              type="number"
              value={field.max ?? ''}
              onChange={(event) =>
                edit({ max: event.target.value === '' ? undefined : Number(event.target.value) })
              }
            />
          </Field>
          <Field label="Unit" hint="Shown after the number">
            <input
              className="text-input"
              value={field.unit ?? ''}
              onChange={(event) => edit({ unit: event.target.value })}
            />
          </Field>
          <Field label="Minutes per unit" hint="Adds to the estimated duration">
            <input
              className="text-input"
              type="number"
              min="0"
              value={field.minutesPerUnit ?? ''}
              onChange={(event) =>
                edit({
                  minutesPerUnit:
                    event.target.value === '' ? undefined : Number(event.target.value),
                })
              }
            />
          </Field>
        </div>
      ) : null}

      {field.type === 'media-slot' ? (
        <Field label="Maximum files">
          <input
            className="text-input"
            type="number"
            min="1"
            max="10"
            value={field.maxMedia ?? 5}
            onChange={(event) => edit({ maxMedia: Number(event.target.value) })}
          />
        </Field>
      ) : null}

      {field.type === 'select' || field.type === 'multiselect' ? (
        <div className="options-editor">
          <p className="field-label">Options</p>
          {field.type === 'select' ? (
            <p className="field-hint">
              Price replaces the service price when that option is chosen. Leave it empty to keep the
              service price.
            </p>
          ) : (
            <p className="field-hint">
              Price adds to the final price when that option is chosen. Leave it empty for no extra
              charge.
            </p>
          )}
          {(field.options ?? []).map((option, optionIndex) => (
            <div className="option-card" key={`${field.id}-${optionIndex}`}>
              <AutoTextarea
                value={option.label}
                aria-label="Option label"
                onChange={(value) => {
                  const options = [...(field.options ?? [])];
                  options[optionIndex] = { ...option, label: value };
                  edit({ options });
                }}
              />
              <div className="option-meta">
                <label>
                  Minutes
                  <input
                    className="text-input"
                    type="number"
                    min="0"
                    aria-label="Minutes added"
                    placeholder="min"
                    value={option.minutes ?? ''}
                    onChange={(event) => {
                      const options = [...(field.options ?? [])];
                      options[optionIndex] = {
                        ...option,
                        minutes:
                          event.target.value === '' ? undefined : Number(event.target.value),
                      };
                      edit({ options });
                    }}
                  />
                </label>
                {field.type === 'select' || field.type === 'multiselect' ? (
                  <label>
                    Price
                    <input
                      className="text-input"
                      type="number"
                      min="0"
                      step="any"
                      aria-label={field.type === 'select' ? 'Price when chosen' : 'Price added when chosen'}
                      placeholder="price"
                      title={
                        field.type === 'select'
                          ? 'Replaces the service price when this option is chosen. Empty keeps the service price.'
                          : 'Adds to the final price when this option is chosen. Empty adds nothing.'
                      }
                      value={option.price ?? ''}
                      onChange={(event) => {
                        const options = [...(field.options ?? [])];
                        options[optionIndex] = {
                          ...option,
                          price:
                            event.target.value === '' ? undefined : Number(event.target.value),
                        };
                        edit({ options });
                      }}
                    />
                  </label>
                ) : null}
                <label className="option-flag" title="Choosing this asks for a quote">
                  <input
                    type="checkbox"
                    checked={option.flagsQuote ?? false}
                    onChange={(event) => {
                      const options = [...(field.options ?? [])];
                      options[optionIndex] = {
                        ...option,
                        flagsQuote: event.target.checked || undefined,
                      };
                      edit({ options });
                    }}
                  />
                  Quote
                </label>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove option"
                  disabled={(field.options ?? []).length <= 2}
                  onClick={() =>
                    edit({
                      options: (field.options ?? []).filter((_, i) => i !== optionIndex),
                    })
                  }
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
              <details>
                <summary>Advanced</summary>
                <label>
                  Option id
                  <input
                    className="text-input"
                    value={option.id}
                    aria-label="Option id"
                    onChange={(event) => {
                      const options = [...(field.options ?? [])];
                      options[optionIndex] = {
                        ...option,
                        id: event.target.value.replace(/[^a-z0-9_-]/gi, '_').toLowerCase(),
                      };
                      edit({ options });
                    }}
                  />
                </label>
              </details>
            </div>
          ))}
          <Button
            icon="plus"
            disabled={(field.options ?? []).length >= 20}
            onClick={() => {
              const options: FieldOption[] = [
                ...(field.options ?? []),
                {
                  id: nextId(
                    new Set((field.options ?? []).map((option) => option.id)),
                    'option',
                  ),
                  label: `Option ${(field.options ?? []).length + 1}`,
                },
              ];
              edit({ options });
            }}
          >
            Add option
          </Button>
        </div>
      ) : null}

      {itemSelector ? (
        <div className="options-editor">
          <p className="field-label">Items</p>
          <p className="field-hint">
            These are this selector&apos;s own items. Change the name, text, price, time or limit
            here. Publishing saves them to the catalogue, and the booking app shows them.
          </p>
          {selectorOptions.length === 0 ? (
            <p className="field-hint">
              This selector has no items yet. Add an item below or from the Catalogue page.
            </p>
          ) : (
            selectorOptions.map((option, optionIndex) => {
              const update = (patch: Partial<FieldOption>) => {
                const options = selectorOptions.map((entry) => ({ ...entry }));
                options[optionIndex] = { ...options[optionIndex]!, ...patch };
                edit({ options });
              };
              return (
                <div className="option-card" key={`${field.id}-${option.id}-${optionIndex}`}>
                  <AutoTextarea
                    aria-label="Item name"
                    placeholder="Item name"
                    value={option.label}
                    onChange={(value) => update({ label: value })}
                  />
                  <AutoTextarea
                    aria-label="Item description"
                    placeholder="Description"
                    value={option.description ?? ''}
                    onChange={(value) => update({ description: value })}
                  />
                  <div className="option-meta">
                    <label>
                      Price
                      <input
                        className="text-input"
                        type="number"
                        min="0"
                        step="any"
                        aria-label="Item price"
                        placeholder="price"
                        title="Unit price in UGX"
                        value={option.price ?? ''}
                        onChange={(event) =>
                          update({
                            price: event.target.value === '' ? undefined : Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Minutes
                      <input
                        className="text-input"
                        type="number"
                        min="1"
                        aria-label="Item minutes"
                        placeholder="min"
                        title="Minutes for one of this item"
                        value={option.minutes ?? ''}
                        onChange={(event) =>
                          update({
                            minutes:
                              event.target.value === '' ? undefined : Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Maximum
                      <input
                        className="text-input"
                        type="number"
                        min="1"
                        aria-label="Item maximum quantity"
                        placeholder="max"
                        title="Largest quantity a customer can pick"
                        value={option.maxQuantity ?? ''}
                        onChange={(event) =>
                          update({
                            maxQuantity:
                              event.target.value === '' ? undefined : Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Remove item"
                      disabled={selectorOptions.length <= 1}
                      onClick={() =>
                        edit({
                          options: selectorOptions.filter((_, i) => i !== optionIndex),
                        })
                      }
                    >
                      <Icon name="close" size={14} />
                    </button>
                  </div>
                  <details>
                    <summary>Advanced</summary>
                    <label>
                      Item id
                      <input
                        className="text-input"
                        value={option.id}
                        aria-label="Item id"
                        onChange={(event) =>
                          update({
                            id: event.target.value.replace(/[^a-z0-9_-]/gi, '_').toLowerCase(),
                          })
                        }
                      />
                    </label>
                  </details>
                </div>
              );
            })
          )}
          {selectorOptions.length < 20 ? (
            <select
              className="text-input"
              value=""
              aria-label="Add an item"
              onChange={(event) => {
                const value = event.target.value;
                if (!value) return;
                const freshId = () => {
                  let id = '';
                  try {
                    id = crypto.randomUUID();
                  } catch {
                    id = `item-${Date.now()}-${Math.random().toString(16).slice(2)}`;
                  }
                  while (usedPricedItemIds.has(id)) {
                    try {
                      id = crypto.randomUUID();
                    } catch {
                      id = `item-${Date.now()}-${Math.random().toString(16).slice(2)}`;
                    }
                  }
                  return id;
                };
                if (value === '__new__') {
                  edit({
                    options: [
                      ...selectorOptions,
                      {
                        id: freshId(),
                        label: 'New item',
                        description: '',
                        price: 0,
                        minutes: 60,
                        maxQuantity: 10,
                      },
                    ],
                  });
                  return;
                }
                const item = serviceItems.find((candidate) => candidate.id === value);
                if (!item) return;
                const option = serviceItemsAsOptions([item])[0];
                if (!option) return;
                // An item already used by another selector gets its own fresh id so the
                // two selectors stay independent when either one is edited.
                edit({
                  options: [
                    ...selectorOptions,
                    usedPricedItemIds.has(option.id) ? { ...option, id: freshId() } : option,
                  ],
                });
              }}
              style={{ marginTop: 8 }}>
              <option value="">Add an item…</option>
              <option value="__new__">New item…</option>
              {serviceItems
                .filter((item) => !selectorOptions.some((option) => option.id === item.id))
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
            </select>
          ) : null}
        </div>
      ) : null}

      <div className="inspector-group">
        <Field label="Show this field only when">
          <select
            className="text-input"
            value={field.showIf?.fieldId ?? ''}
            onChange={(event) => {
              const dependencyId = event.target.value;
              edit({
                showIf: dependencyId
                  ? { fieldId: dependencyId, op: 'eq', value: undefined }
                  : undefined,
              });
            }}
          >
            <option value="">Always show</option>
            {allFields
              .slice(0, currentIndex)
              .filter((candidate) => candidate.id !== field.id)
              .map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.label}
                </option>
              ))}
          </select>
        </Field>

        {field.showIf ? (
          <>
            <Field label="Condition">
              <select
                className="text-input"
                value={field.showIf.op}
                onChange={(event) => {
                  const op = event.target.value as ShowIf['op'];
                  const current = field.showIf!.value;
                  let value: ShowIf['value'] = current;
                  if (op === 'truthy') {
                    value = undefined;
                  } else if (op === 'in') {
                    // "Is one of" needs an array. Keep an existing array, or wrap a single value.
                    value = Array.isArray(current)
                      ? current
                      : current === undefined || current === ''
                        ? []
                        : [String(current)];
                  } else if (Array.isArray(current)) {
                    // Other operators need one value, not a list.
                    value = current[0];
                  }
                  edit({
                    showIf: {
                      ...field.showIf!,
                      op,
                      value,
                    },
                  });
                }}
              >
                {Object.entries(opLabels).map(([op, label]) => (
                  <option key={op} value={op}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            {field.showIf.op !== 'truthy' ? (
              <Field
                label="Value"
                hint={
                  dependencyOptions.length > 0
                    ? 'One of the dependency’s options'
                    : field.showIf.op === 'in'
                      ? 'Comma-separated values'
                      : 'A value or a number'
                }
              >
                {dependencyOptions.length > 0 && field.showIf.op === 'in' ? (
                  <div className="option-flags">
                    {dependencyOptions.map((option) => {
                      const chosen = Array.isArray(field.showIf!.value)
                        ? (field.showIf!.value as string[])
                        : field.showIf!.value === undefined ||
                            field.showIf!.value === null ||
                            field.showIf!.value === ''
                          ? []
                          : [String(field.showIf!.value)];
                      return (
                        <label key={option.id} className="option-flag">
                          <input
                            type="checkbox"
                            checked={chosen.includes(option.id)}
                            onChange={(event) =>
                              edit({
                                showIf: {
                                  ...field.showIf!,
                                  value: event.target.checked
                                    ? [...chosen, option.id]
                                    : chosen.filter((id) => id !== option.id),
                                },
                              })
                            }
                          />
                          {option.label}
                        </label>
                      );
                    })}
                  </div>
                ) : dependencyOptions.length > 0 && field.showIf.op !== 'in' ? (
                  <select
                    className="text-input"
                    value={conditionValueText(field.showIf.value)}
                    onChange={(event) => edit({ showIf: { ...field.showIf!, value: event.target.value } })}
                  >
                    <option value="">Choose an option…</option>
                    {dependencyOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="text-input"
                    value={conditionValueText(field.showIf.value)}
                    onChange={(event) =>
                      edit({
                        showIf: {
                          ...field.showIf!,
                          value: parseConditionValue(field.showIf!.op, event.target.value),
                        },
                      })
                    }
                  />
                )}
              </Field>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="inspector-group">
        <Field label="Move to step" hint="The field keeps its id and its rules">
          <select
            className="text-input"
            value={sectionId}
            onChange={(event) => ctl.moveFieldToSection(sectionId, field.id, event.target.value)}
          >
            {draft.sections.map((item) => (
              <option key={item.id} value={item.id} disabled={item.id === sectionId}>
                {item.title || 'Untitled step'}
              </option>
            ))}
          </select>
        </Field>
        <details>
          <summary>Advanced</summary>
          <Field
            label="Field id"
            hint={published ? 'Saved answers use this id, so it is locked after publishing' : 'Stable key used in saved answers'}
          >
          <input
            className="text-input"
            value={field.id}
            disabled={published}
            onChange={(event) => {
              ctl.patchFieldId(sectionId, field.id, event.target.value);
              const cleaned = event.target.value.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
              if (cleaned) onSelectField(cleaned);
            }}
          />
          </Field>
        </details>
        <div className="inspector-actions">
          <Button
            icon="arrowUp"
            disabled={index <= 0}
            onClick={() => ctl.moveField(sectionId, field.id, -1)}
          >
            Up
          </Button>
          <Button
            icon="arrowDown"
            disabled={!section || index === section.fields.length - 1}
            onClick={() => ctl.moveField(sectionId, field.id, 1)}
          >
            Down
          </Button>
          <Button icon="download" onClick={() => ctl.duplicateField(sectionId, field.id)}>
            Duplicate
          </Button>
          <Button
            variant="danger"
            icon="close"
            disabled={!section || section.fields.length <= 1}
            onClick={() => {
              ctl.deleteField(sectionId, field.id);
              onSelectField(null);
            }}
          >
            Delete
          </Button>
        </div>
      </div>
    </div>
  );
}
