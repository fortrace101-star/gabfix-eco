/**
 * Bundled pricing fallback for when the API is unavailable.
 *
 * The live source of truth is the `rate_card` row in Supabase, which the admin
 * console writes via `saveRateCard`. The client-app reads these values from
 * `GET /api/rate-card/card` (any authenticated user; rate_card read RLS is open).
 * When the API is unreachable or the row has never been written, this config is the
 * fallback. The UI must never hard-code a price in production; this file exists to
 * keep the app usable during development and when the API is down.
 *
 * Replace with Gabfix finance values before launch.
 */
export const pricing = {
  currency: 'UGX',
  /** No tax is added: the quoted price is the plain consideration for the service. */
  vatRate: 0,
  materialsPerHour: 3_000,
  /** Rate per cleaner per hour, by booking length. Longer bookings cost less per hour. */
  hourlyRates: [
    { minHours: 8, rate: 10_000 },
    { minHours: 4, rate: 10_000 },
    { minHours: 3, rate: 11_000 },
    { minHours: 2, rate: 12_000 },
  ],
  frequencyDiscounts: {
    once: 0,
    weekly: 0.1,
    severalPerWeek: 0.15,
    monthly: 0.05,
  },
  minimumHours: 2,
  maximumHours: 8,
  popularHours: 4,
  /** Minutes added by each extra on the add-ons page. */
  addOnMinutes: 30,
  /** Dummy add-on catalogue (P9). Replace with the service catalogue. */
  addOns: {
    inside_fridge: { price: 5_000 },
    inside_oven: { price: 8_000 },
    laundry: { price: 10_000 },
    balcony: { price: 6_000 },
  },
  /**
   * No promo rates are bundled. Campaigns are desk-created, so the review screen
   * takes its discount from `GET /promos/:code` and this map only serves the
   * offline preview, where an unknown code is worth nothing.
   */
  promos: {},
} as const;

export type Frequency = keyof typeof pricing.frequencyDiscounts;

/** Customer-facing names for the order-flow summary sheet. */
export const frequencyLabels: Record<Frequency, string> = {
  once: 'One time',
  weekly: 'Weekly',
  severalPerWeek: 'Several times a week',
  monthly: 'Monthly',
};

export const hourlyRate = (hours: number): number => {
  const match = pricing.hourlyRates.find((tier) => hours >= tier.minHours);
  return match ? match.rate : pricing.hourlyRates[pricing.hourlyRates.length - 1].rate;
};

/** Kept for older rate-card payloads; VAT is no longer applied to any price. */
export const VAT_RATE = 0;
