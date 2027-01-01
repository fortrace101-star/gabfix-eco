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
    // Works for single-choice and multiple-choice parents. A saved value may be a
    // comma-separated string, so split it the same way the form schema does.
    case 'in': {
      const allowed = list(rule.value).flatMap((entry) =>
        entry.includes(',') ? entry.split(',').map((part) => part.trim()).filter(Boolean) : [entry],
      );
      return list(actual).some((id) => allowed.includes(id));
    }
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

/** True when the form has at least one priced item selector field. */
export function hasItemSelector(schema: Schema): boolean {
  return (schema.sections ?? []).some((section) =>
    (section.fields ?? []).some((field) => field.type === 'priced_item_selector'),
  );
}

export function needsQuote(schema: Schema, answers: Answers): boolean {
  return visibleFields(schema, answers).some((field) =>
    (field.options ?? []).some((o) => o.flagsQuote && list(answers[field.id]).includes(o.id)),
  );
}

/**
 * Item ids on offer, or null when the form has no item options at all (offer all).
 * Each visible priced item selector owns its own list, including selectors without a
 * condition, so independent selectors never share one list.
 */
export function allowedItemIds(schema: Schema, answers: Answers): Set<string> | null {
  const selectors = (schema.sections ?? [])
    .flatMap((section) => section.fields ?? [])
    .filter((field) => field.type === 'priced_item_selector');
  if (selectors.length === 0) return null;
  const visibleSelectors = visibleFields(schema, answers)
    .filter((field) => field.type === 'priced_item_selector');
  const defined = visibleSelectors.filter((field) => Array.isArray(field.options));
  if (defined.length > 0) {
    return new Set(defined.flatMap((field) => (field.options ?? []).map((o) => o.id)));
  }
  // A visible legacy selector (undefined options) offers all items; when no selector
  // is visible, no picked item is allowed.
  return visibleSelectors.length > 0 ? null : new Set<string>();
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
