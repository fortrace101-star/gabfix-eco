import { pricing } from '@/config/pricing';
import type { BookingDetailsConfig, BookingExtrasConfig } from '@/lib/form-schema';
import type { BookingFrequency } from '@/lib/pricing';

/**
 * The Stage 1 decisions that used to live inside the screens, kept pure so they can be
 * tested without a renderer and so the details and add-ons screens agree on them.
 */

export type FrequencyCard = {
  value: BookingFrequency;
  title: string;
  subtitle: string;
  benefit: string;
  discount?: string;
};

/** The bundled fallbacks, used when the service has published no Stage 1 copy. */
export const FREQUENCY_CARDS: readonly FrequencyCard[] = [
  {
    value: 'once',
    title: 'One time',
    subtitle: 'A single visit, no commitment',
    benefit: 'Change or cancel up to 24 hours before',
  },
  {
    value: 'weekly',
    title: 'Weekly',
    subtitle: 'The same day every week',
    benefit: 'We aim to keep the same crew',
  },
  {
    value: 'severalPerWeek',
    title: 'Several times a week',
    subtitle: 'Two or three visits a week',
    benefit: 'We aim to keep the same crew',
  },
];

/**
 * The cards the Details page offers: remote copy wins per field, an option switched off in
 * the dashboard is hidden, and the badge falls back to the rate card's percentage.
 */
export function frequencyCards(
  config: BookingDetailsConfig | undefined,
  base: readonly FrequencyCard[] = FREQUENCY_CARDS,
): FrequencyCard[] {
  const remote = (id: BookingFrequency) => config?.frequencyOptions?.find((option) => option.id === id);

  return base
    .filter((option) => remote(option.value)?.enabled !== false)
    .map((option) => {
      const override = remote(option.value);
      const percent = Math.round((pricing.frequencyDiscounts[option.value] ?? 0) * 100);
      return {
        ...option,
        title: override?.title || option.title,
        subtitle: override?.subtitle || option.subtitle,
        benefit: override?.benefit || option.benefit,
        discount: override?.badge || (percent > 0 ? `${percent}% off` : undefined),
      };
    });
}

/**
 * Whether the extras page exists for a service. When it does not, `add-ons.tsx` replaces
 * itself with the job scope page instead of showing an empty list.
 */
export function showsExtrasPage(config: BookingExtrasConfig | undefined): boolean {
  if (config?.enabled === false) return false;
  return (config?.items ?? []).some((item) => item.active !== false);
}
