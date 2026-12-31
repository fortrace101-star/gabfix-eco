import type { BookingDetailsConfig, BookingExtrasConfig } from '@/lib/form-schema';
import type { BookingFrequency } from '@/lib/pricing';
import {
  AGREED_FREQUENCY_IDS,
  FREQUENCY_DEFAULTS,
  LEGACY_FREQUENCY_IDS,
  pick,
  usesAgreedFrequency,
} from '@/lib/stage1-defaults';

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
export const FREQUENCY_CARDS: readonly FrequencyCard[] = LEGACY_FREQUENCY_IDS.map((value) => ({
  value,
  ...FREQUENCY_DEFAULTS[value],
}));

/** The agreed choices for new bookings: Once a week, Twice a week, Three times a week. */
export const AGREED_FREQUENCY_CARDS: readonly FrequencyCard[] = AGREED_FREQUENCY_IDS.map((value) => ({
  value,
  ...FREQUENCY_DEFAULTS[value],
}));

/**
 * The cards the Details page offers: remote copy wins per field, an option switched off in
 * the dashboard is hidden, and the badge falls back to the rate card's percentage.
 */
export function frequencyCards(
  config: BookingDetailsConfig | undefined,
  base?: readonly FrequencyCard[],
): FrequencyCard[] {
  const cards = base ?? (usesAgreedFrequency(config) ? AGREED_FREQUENCY_CARDS : FREQUENCY_CARDS);
  const remote = (id: BookingFrequency) => config?.frequencyOptions?.find((option) => option.id === id);

  return cards
    .filter((option) => remote(option.value)?.enabled !== false)
    .map((option) => {
      const override = remote(option.value);
      return {
        ...option,
        title: pick(override?.title, option.title),
        subtitle: pick(override?.subtitle, option.subtitle),
        benefit: pick(override?.benefit, option.benefit),
        // Discount badges come from the published form, never from a bundled table.
        discount: pick(override?.badge, '') || undefined,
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

/** Pickup services collect items at the address and skip details, scope and add-ons. */
export const isPickupService = (service?: { bookingMode?: string | null } | null): boolean =>
  service?.bookingMode === 'pickup';

/** First screen of the order flow: the basket for pickup services, otherwise details. */
export const bookingEntryRoute = (
  slug: string,
  service?: { bookingMode?: string | null } | null,
): { pathname: '/book/[slug]/items' | '/book/[slug]/details'; params: { slug: string } } =>
  isPickupService(service)
    ? { pathname: '/book/[slug]/items', params: { slug } }
    : { pathname: '/book/[slug]/details', params: { slug } };
