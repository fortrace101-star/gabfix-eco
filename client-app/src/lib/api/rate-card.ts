import { apiRequest } from '@/lib/api/client';
import { pricing } from '@/config/pricing';

/**
 * Fetch the stored rate card from the API (rate_card table, public read).
 * Falls back to the bundled pricing.ts config when the API is unavailable, the row
 * has never been written, or the stored shape does not match what the UI expects.
 *
 * The API route GET /api/rate-card/card returns the card JSON or 404 when no row
 * exists. Any authenticated user can read it (RLS: rate_card read is open to all
 * authenticated users); only admin and manager may write.
 */
export type RateCardResponse = {
  card: {
    tiers: Array<{ name: string; label: string; minutes: number; price: number }>;
    addons: Record<string, { label: string; price: number }>;
    currency: string;
  };
};

export async function fetchRateCard(): Promise<typeof pricing> {
  if (!__HAS_API__) {
    return pricing;
  }
  try {
    const { card } = await apiRequest<RateCardResponse>('/rate-card/card');
    return {
      currency: card.currency as 'UGX',
      vatRate: pricing.vatRate,
      materialsPerHour: 3_000,
      hourlyRates: card.tiers.map((t) => ({ minHours: t.minutes / 60, rate: t.price })) as unknown as typeof pricing.hourlyRates,
      frequencyDiscounts: pricing.frequencyDiscounts,
      minimumHours: 2,
      maximumHours: 8,
      popularHours: 4,
      addOnMinutes: 30,
      addOns: Object.fromEntries(
        Object.entries(card.addons).map(([key, value]) => [key, value.price]),
      ) as unknown as typeof pricing.addOns,
      promos: {},
    };
  } catch {
    return pricing;
  }
}

const __HAS_API__ = Boolean(process.env.EXPO_PUBLIC_API_BASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL);
