/**
 * Booking rules that are not prices.
 *
 * No prices or discounts ship in the app. Service prices, item prices, extras and
 * the rate card come from the server and are cached in `lib/server-cache.ts`.
 * When that data is missing or stale, screens show an offline/loading state
 * instead of an old or invented price.
 */
export type Frequency = 'once' | 'weekly' | 'severalPerWeek' | 'monthly';

export const pricing = {
  currency: 'UGX',
  /** No tax is added: the quoted price is the plain consideration for the service. */
  vatRate: 0,
  minimumHours: 2,
  maximumHours: 8,
  popularHours: 4,
  /** Minutes added by each extra on the add-ons page when the server sends no minutes. */
  addOnMinutes: 30,
} as const;

/** Customer-facing names for the order-flow summary sheet. */
export const frequencyLabels: Record<
  Frequency | 'onceWeekly' | 'twiceWeekly' | 'threeTimesWeekly',
  string
> = {
  once: 'One time',
  weekly: 'Weekly',
  severalPerWeek: 'Several times a week',
  monthly: 'Monthly',
  onceWeekly: 'Once a week',
  twiceWeekly: 'Twice a week',
  threeTimesWeekly: 'Three times a week',
};

/** Kept for older rate-card payloads; VAT is no longer applied to any price. */
export const VAT_RATE = 0;
