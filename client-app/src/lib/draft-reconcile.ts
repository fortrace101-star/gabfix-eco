import { schemaForScope } from '@/lib/booking-scope';
import {
  mergeAnswers,
  validateAnswers,
  type FormSchema,
  type FormValue,
} from '@/lib/form-schema';
import type { BookingDraft, ServicePricing } from '@/lib/pricing';

/**
 * F15: a draft resumed from Home replays exactly as saved, so a service the owner edited in
 * the dashboard leaves stale rules behind — removed extras stay selected, a switched-off
 * frequency stays chosen, removed questions keep answers and the pricing snapshot never
 * refreshes. This pure function reconciles the draft against the live service so the customer
 * continues on the rules that are live now.
 */

export type LiveService = {
  definition: { id: string; version: number; schema: FormSchema };
  pricing?: ServicePricing;
  priceLabel?: string;
  /** Active items of the service; present only when the caller knows the catalogue. */
  items?: readonly { id: string; maxQuantity?: number }[];
};

export type Reconciled = { draft: BookingDraft; changed: boolean; notes: string[] };

/** Drop answers whose choice no longer exists, so a removed option cannot satisfy a required question. */
function pruneRemovedOptions(schema: FormSchema, answers: Record<string, FormValue>) {
  const out = { ...answers };
  for (const field of schema.sections.flatMap((section) => section.fields)) {
    if (!field.options) continue;
    const ids = new Set(field.options.map((option) => option.id));
    const value = out[field.id];
    if (Array.isArray(value)) out[field.id] = value.filter((item) => ids.has(String(item))) as FormValue;
    else if (typeof value === 'string' && value && !ids.has(value)) delete out[field.id];
  }
  return out;
}

/** Keep the answers that still fit the next schema: live field ids, types and option ids. */
export function reconcileAnswers(
  previous: FormSchema,
  answers: Record<string, FormValue>,
  next: FormSchema,
): Record<string, FormValue> {
  return pruneRemovedOptions(next, mergeAnswers(previous, answers, next));
}

/**
 * Idempotent: once the draft carries the live form id/version and the live pricing the next
 * call returns `changed: false`, so revisiting Details does nothing.
 */
export function reconcileDraft(draft: BookingDraft, live: LiveService): Reconciled {
  const notes: string[] = [];
  const scope = draft.scope;
  const sameForm =
    scope?.formDefinitionId === live.definition.id &&
    scope?.schemaVersion === live.definition.version;

  let next: BookingDraft = draft;
  // A brand-new draft (no answers, extras or pricing snapshot yet) is stamped silently:
  // "questions still need an answer" and a price note are only meaningful when the customer
  // is resuming something they had already started.
  const hadProgress =
    Object.keys(scope?.answers ?? {}).length > 0 ||
    draft.addOns.length > 0 ||
    draft.pricing !== undefined;

  if (scope && !sameForm) {
    const before = Object.keys(scope.answers ?? {}).length;
    const merged = reconcileAnswers(
      schemaForScope(scope),
      scope.answers ?? {},
      live.definition.schema,
    );
    const dropped = before - Object.keys(merged).length;
    const unanswered = Object.keys(
      validateAnswers(live.definition.schema, merged, draft.media?.items.length ?? 0),
    ).length;
    if (hadProgress && dropped > 0) notes.push(`${dropped} earlier answer${dropped === 1 ? '' : 's'} no longer apply.`);
    if (hadProgress && unanswered > 0) notes.push(`${unanswered} question${unanswered === 1 ? '' : 's'} still need an answer.`);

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
    (live.definition.schema.booking?.extras?.items ?? [])
      .filter((item) => item.active !== false)
      .map((item) => item.id),
  );
  const keptAddOns = next.addOns.filter((id) => liveExtras.has(id));
  if (keptAddOns.length !== next.addOns.length) {
    const removed = next.addOns.length - keptAddOns.length;
    notes.push(`${removed} extra no longer offered, removed from your booking.`);
    next = { ...next, addOns: keptAddOns };
  }

  // Frequency the owner switched off.
  const frequencyOption = live.definition.schema.booking?.details?.frequencyOptions?.find(
    (option) => option.id === next.details.frequency,
  );
  if (frequencyOption?.enabled === false) {
    next = { ...next, details: { ...next.details, frequency: 'once' } };
    notes.push('The visit frequency you chose is no longer offered; we set it to one time.');
  }

  // Size-based fixed pricing: drop items the owner removed or deactivated so the
  // customer is asked to choose again instead of booking a missing item.
  if (live.items !== undefined) {
    const liveById = new Map(live.items.map((item) => [item.id, item]));
    const picked = next.items ?? [];
    const kept = picked
      .filter((choice) => liveById.has(choice.optionId))
      .map((choice) => {
        const max = liveById.get(choice.optionId)?.maxQuantity;
        return max && choice.quantity > max ? { ...choice, quantity: max } : choice;
      });
    if (kept.length !== picked.length) {
      const removed = picked.length - kept.length;
      notes.push(
        `${removed} item${removed === 1 ? '' : 's'} no longer offered, choose again.`,
      );
      next = { ...next, items: kept.length > 0 ? kept : undefined };
    }
  }

  // Price or pricing mode changed.
  if (live.pricing && JSON.stringify(live.pricing) !== JSON.stringify(next.pricing)) {
    next = { ...next, pricing: live.pricing };
    if (hadProgress) {
      notes.push(
        live.priceLabel ? `The price is now ${live.priceLabel}.` : 'The price for this service changed.',
      );
    }
  }

  const changed = next !== draft;
  return { draft: next, changed, notes };
}
