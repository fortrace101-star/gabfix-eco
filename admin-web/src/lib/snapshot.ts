import { visibleFields, type FormSchema, type FormValue } from '@mobile/lib/form-schema';
import { STAGE1_DEFAULTS } from '@mobile/lib/stage1-defaults';

import type { BookingScopeFact, BookingScopeGroup, StageGroup, StageRow } from '../types';

/**
 * One reader for `booking_form_snapshots`.
 *
 * The drawer, the quote desk and (later) the technician job card must show the same thing
 * for the same booking, so every group is built here from the frozen snapshot only. Nothing
 * in this module reads the current form definition or the services table.
 */

export type SnapshotField = {
  id?: string;
  label?: string;
  type?: string;
  options?: { id?: string; label?: string }[];
};

export type SnapshotSection = { id?: string; title?: string; fields?: SnapshotField[] };
export type SnapshotQuestions = { sections?: SnapshotSection[] };

export type SnapshotRow = {
  booking_id: string;
  questions?: unknown;
  answers?: unknown;
  /** Stage 1 details, `null` on bookings made before the snapshot migration. */
  details?: unknown;
  /** Stage 1 extras frozen with name, minutes and price. */
  extras?: unknown;
};

const FREQUENCY_LABEL: Record<string, string> = {
  once: 'One time',
  weekly: 'Weekly',
  severalPerWeek: 'Several times a week',
  onceWeekly: 'Once a week',
  twiceWeekly: 'Twice a week',
  threeTimesWeekly: 'Three times a week',
};

const ugx = (value: number): string => `UGX ${Math.round(value).toLocaleString('en-UG')}`;

const NOT_ANSWERED = 'Not answered';

/** Renders one saved answer the way a person reads it, or `null` when it is blank. */
export const answerText = (field: SnapshotField, answer: unknown): string | null => {
  if (answer === null || answer === undefined || answer === '') return null;
  if (Array.isArray(answer)) {
    if (answer.length === 0) return null;
    const labels = answer.map((value) => {
      const option = (field.options ?? []).find((entry) => entry.id === value);
      return option?.label ?? String(value);
    });
    return labels.join(', ');
  }
  if (typeof answer === 'boolean') return answer ? 'Yes' : 'No';
  if (typeof answer === 'object') {
    const measured = answer as { value?: unknown; unit?: string };
    if (measured.value === undefined || measured.value === null || measured.value === '') return null;
    return `${measured.value}${measured.unit ? ` ${measured.unit}` : ''}`;
  }
  const option = (field.options ?? []).find((entry) => entry.id === answer);
  return option?.label ?? String(answer);
};

/** Every Job scope question the customer was shown, answered or not (F5). */
export function buildScopeGroups(snapshot: SnapshotRow, prefix = ''): StageGroup[] {
  const schema = snapshot.questions as FormSchema | undefined;
  const answers = (snapshot.answers ?? {}) as Record<string, FormValue>;
  if (!schema?.sections) return [];

  const shown = new Set(visibleFields(schema, answers).map((field) => field.id));
  return schema.sections
    .map((section) => ({
      id: section.id,
      title: `${prefix}${section.title || 'Job scope'}`,
      rows: section.fields
        .filter((field) => shown.has(field.id) && field.type !== 'media-slot')
        .map((field): StageRow => {
          const value = answerText(field, answers[field.id]);
          return {
            label: field.label ?? field.id,
            value: value ?? NOT_ANSWERED,
            answered: value !== null,
          };
        }),
    }))
    .filter((group) => group.rows.length > 0);
}

/** Stage 1 details, using the copy frozen with the form the customer answered. */
export function buildDetailsGroups(snapshot: SnapshotRow, prefix = ''): StageGroup[] {
  const details = (snapshot.details ?? {}) as Record<string, unknown>;
  const cfg = ((snapshot.questions as FormSchema | undefined)?.booking?.details ?? {}) as Record<
    string,
    string | undefined
  >;
  const rows: StageRow[] = [
    {
      label: cfg.heading || STAGE1_DEFAULTS.details.heading,
      value: FREQUENCY_LABEL[String(details.frequency)] ?? 'Not answered',
      answered: Boolean(details.frequency),
    },
    {
      label: 'Crew size',
      value: details.cleaners ? `${details.cleaners}` : NOT_ANSWERED,
      answered: Boolean(details.cleaners),
    },
    {
      label: 'Booked length',
      value: details.hours ? `${details.hours} h` : NOT_ANSWERED,
      answered: Boolean(details.hours),
    },
    {
      label: cfg.materialsLabel || STAGE1_DEFAULTS.details.materialsLabel,
      value:
        typeof details.materials === 'boolean'
          ? details.materials
            ? 'Yes'
            : 'No'
          : NOT_ANSWERED,
      answered: typeof details.materials === 'boolean',
    },
    {
      label: cfg.instructionsLabel || STAGE1_DEFAULTS.details.instructionsLabel,
      value: (details.instructions as string) || NOT_ANSWERED,
      answered: Boolean(details.instructions),
    },
  ];
  return [{ id: 'details', title: `${prefix}Details`, rows }];
}

/** Stage 1 extras, frozen with the minutes and price charged at booking time. */
export function buildExtrasGroups(snapshot: SnapshotRow, prefix = ''): StageGroup[] {
  const extras = Array.isArray(snapshot.extras)
    ? (snapshot.extras as { name: string; minutes: number; price: number }[])
    : [];
  return [
    {
      id: 'extras',
      title: `${prefix}Extras`,
      rows: extras.length
        ? extras.map((extra): StageRow => ({
            label: extra.name,
            value: `+${extra.minutes} min · ${ugx(extra.price)}`,
            answered: true,
          }))
        : [{ label: 'Extras', value: 'None selected', answered: false }],
    },
  ];
}

/**
 * Every group the desk should read for a booking: Stage 1 details, Stage 1 extras, then
 * each Stage 2 section in the order it was asked. `serviceName` prefixes the titles when a
 * booking covers more than one service.
 */
export const buildGroups = (snapshot: SnapshotRow, serviceName?: string): BookingScopeGroup[] => {
  const groups: BookingScopeGroup[] = [];
  const prefix = serviceName ? `${serviceName} · ` : '';

  // Stage 1 · Details
  const details = (snapshot.details ?? {}) as Record<string, unknown>;
  const detailFacts: BookingScopeFact[] = [];
  if (details.frequency) {
    detailFacts.push({
      label: 'How often',
      value: FREQUENCY_LABEL[String(details.frequency)] ?? String(details.frequency),
    });
  }
  if (details.cleaners) {
    detailFacts.push({
      label: 'Crew',
      value: `${details.cleaners} ${Number(details.cleaners) === 1 ? 'person' : 'people'}`,
    });
  }
  if (details.hours) detailFacts.push({ label: 'Booked length', value: `${details.hours} h` });
  if (typeof details.materials === 'boolean') {
    detailFacts.push({ label: 'Materials supplied by Gabfix', value: details.materials ? 'Yes' : 'No' });
  }
  if (typeof details.instructions === 'string' && details.instructions) {
    detailFacts.push({ label: 'Instructions', value: details.instructions });
  }
  if (detailFacts.length) groups.push({ id: 'details', title: `${prefix}Details`, facts: detailFacts });

  // Stage 1 · Extras, frozen with the price charged at booking time
  const extras = Array.isArray(snapshot.extras)
    ? (snapshot.extras as { name: string; minutes: number; price: number }[])
    : [];
  if (extras.length) {
    groups.push({
      id: 'extras',
      title: `${prefix}Extras`,
      facts: extras.map((extra) => ({
        label: extra.name,
        value: `+${extra.minutes} min · ${ugx(extra.price)}`,
      })),
    });
  }

  // Stage 2 · Job scope, every question as it was asked, in order
  const questions = (snapshot.questions ?? {}) as SnapshotQuestions;
  const answers = (snapshot.answers ?? {}) as Record<string, unknown>;
  const known = new Set<string>();
  for (const section of questions.sections ?? []) {
    const facts: BookingScopeFact[] = [];
    for (const field of section.fields ?? []) {
      if (!field.id || field.type === 'media-slot') continue;
      known.add(field.id);
      const value = answerText(field, answers[field.id]);
      if (!value) continue;
      facts.push({
        label: section.title ? `${section.title} · ${field.label ?? field.id}` : (field.label ?? field.id),
        value,
      });
    }
    if (facts.length) groups.push({ id: section.id ?? 'scope', title: `${prefix}${section.title || 'Job scope'}`, facts });
  }

  // Safety net: an answer whose question is missing from the snapshot still shows
  const orphans: BookingScopeFact[] = [];
  for (const [id, raw] of Object.entries(answers)) {
    if (known.has(id)) continue;
    const value = answerText({ id }, raw);
    if (value) orphans.push({ label: id.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase()), value });
  }
  if (orphans.length) groups.push({ id: 'other', title: `${prefix}Other answers`, facts: orphans });

  return groups;
};
