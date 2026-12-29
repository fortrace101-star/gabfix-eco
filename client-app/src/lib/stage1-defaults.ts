import type {
  BookingDetailsConfig,
  FrequencyId,
  FrequencyOptionConfig,
} from './form-schema';

/**
 * The Stage 1 copy the app shows when the dashboard has published no override.
 *
 * Dependency-free on purpose: the admin's phone preview imports this module through
 * `@mobile/lib/stage1-defaults`, so it must not pull in pricing or React Native.
 * A blank override means "use the default" (`pick`), which is why the editor's
 * placeholders are these exact strings.
 */
export const STAGE1_DEFAULTS = {
  details: {
    priceHeadingFixed: 'Fixed price',
    priceHeading: 'How this is priced',
    fixedPriceNote: 'Payable at booking. Crew size and time are planned by Gabfix.',
    hourlyNote:
      'You see the hourly rate now. After we review the job we send a fixed quote with the hours and crew. Nothing is due at booking.',
    quoteNote:
      'Tell us about the job next. We review it and send a fixed quote. Nothing is due at booking.',
    reassurance: 'Gabfix plans the crew and hours for every job.',
    heading: 'How often?',
    recurringBanner: "We'll aim to keep the same crew each time.",
    materialsLabel: 'Cleaning materials?',
    materialsHint: 'Brings mops, cloths and cleaning products for every cleaner, every hour.',
    instructionsLabel: 'Anything the cleaner should know?',
    instructionsPlaceholder: 'e.g. The gate code is 2468, please start with the kitchen.',
  },
  extras: {
    heading: 'Add extras',
    intro: 'Optional. Each extra shows the time and price it adds.',
    footnote: '',
  },
} as const;

/** Legacy choices kept for existing forms and historical bookings. */
export const LEGACY_FREQUENCY_IDS: readonly FrequencyId[] = [
  'once',
  'weekly',
  'severalPerWeek',
];

/** Agreed choices for new bookings: Once a week, Twice a week, Three times a week. */
export const AGREED_FREQUENCY_IDS: readonly FrequencyId[] = [
  'onceWeekly',
  'twiceWeekly',
  'threeTimesWeekly',
];

/** A form that stores any agreed id uses the agreed choices; older forms keep the legacy cards. */
export const usesAgreedFrequency = (config: BookingDetailsConfig | undefined): boolean =>
  (config?.frequencyOptions ?? []).some((option) => AGREED_FREQUENCY_IDS.includes(option.id));

export const frequencyIdsFor = (config: BookingDetailsConfig | undefined): readonly FrequencyId[] =>
  usesAgreedFrequency(config) ? AGREED_FREQUENCY_IDS : LEGACY_FREQUENCY_IDS;

export const FREQUENCY_DEFAULTS: Record<
  FrequencyId,
  { title: string; subtitle: string; benefit: string }
> = {
  once: {
    title: 'One time',
    subtitle: 'A single visit, no commitment',
    benefit: 'Change or cancel up to 24 hours before',
  },
  weekly: {
    title: 'Weekly',
    subtitle: 'The same day every week',
    benefit: 'We aim to keep the same crew',
  },
  severalPerWeek: {
    title: 'Several times a week',
    subtitle: 'Two or three visits a week',
    benefit: 'We aim to keep the same crew',
  },
  onceWeekly: {
    title: 'Once a week',
    subtitle: 'One visit every week',
    benefit: 'We aim to keep the same crew',
  },
  twiceWeekly: {
    title: 'Twice a week',
    subtitle: 'Two visits every week',
    benefit: 'We aim to keep the same crew',
  },
  threeTimesWeekly: {
    title: 'Three times a week',
    subtitle: 'Three visits every week',
    benefit: 'We aim to keep the same crew',
  },
};

/** Remote copy wins per field; blank strings count as "not set". */
export const pick = (override: string | undefined, fallback: string): string =>
  override && override.trim() ? override : fallback;

export type FrequencyCard = {
  value: FrequencyId;
  title: string;
  subtitle: string;
  benefit: string;
  discount?: string;
};

/** The cards the Details page offers, with the badge percentage supplied by the caller. */
export function frequencyCardsFrom(
  config: BookingDetailsConfig | undefined,
  percentFor: (id: FrequencyId) => number,
): FrequencyCard[] {
  const remote = (id: FrequencyId) =>
    config?.frequencyOptions?.find((option) => option.id === id);

  return frequencyIdsFor(config)
    .filter((id) => remote(id)?.enabled !== false)
    .map((id) => {
      const override: FrequencyOptionConfig | undefined = remote(id);
      const def = FREQUENCY_DEFAULTS[id];
      const percent = percentFor(id);
      return {
        value: id,
        title: pick(override?.title, def.title),
        subtitle: pick(override?.subtitle, def.subtitle),
        benefit: pick(override?.benefit, def.benefit),
        discount: pick(override?.badge, percent > 0 ? `${percent}% off` : '') || undefined,
      };
    });
}
