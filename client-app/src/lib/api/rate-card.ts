import { apiRequest } from '@/lib/api/client';
import { pricing } from '@/config/pricing';
import { readServerCache, writeServerCache } from '@/lib/server-cache';

/**
 * The stored rate card from the API (rate_card table).
 *
 * No bundled prices are used. A successful answer is cached; when the API is
 * offline the last server card is returned, or null when nothing was cached yet.
 */
export type RateCardResponse = {
  card: {
    tiers?: Array<{ name: string; label: string; minutes: number; price: number }>;
    addons?: Record<string, { label: string; price: number }>;
    currency?: string;
    frequencyDiscounts?: Record<string, number>;
    materialsPerHour?: number;
  } | null;
};

export type ServerRateCard = {
  currency: string;
  materialsPerHour: number | null;
  hourlyRates: readonly { minHours: number; rate: number }[];
  frequencyDiscounts: Record<string, number>;
  addOns: Record<string, { price: number }>;
};

const CACHE_KEY = 'rate-card';

const toServerCard = (card: RateCardResponse['card']): ServerRateCard | null => {
  if (!card) return null;
  const tiers = (card.tiers ?? []).filter(
    (tier) => Number.isFinite(tier.minutes) && Number.isFinite(tier.price),
  );
  return {
    currency: card.currency ?? pricing.currency,
    materialsPerHour:
      typeof card.materialsPerHour === 'number' && card.materialsPerHour >= 0
        ? card.materialsPerHour
        : null,
    hourlyRates: tiers.map((tier) => ({ minHours: tier.minutes / 60, rate: tier.price })),
    frequencyDiscounts: card.frequencyDiscounts ?? {},
    addOns: Object.fromEntries(
      Object.entries(card.addons ?? {})
        .filter(([, value]) => Number.isFinite(value?.price))
        .map(([key, value]) => [key, { price: value.price }]),
    ),
  };
};

export async function readCachedRateCard(): Promise<ServerRateCard | null> {
  return readServerCache<ServerRateCard>(CACHE_KEY);
}

/** Returns the server card, or the cached server card when offline. Null if neither exists. */
export async function fetchRateCard(): Promise<ServerRateCard | null> {
  try {
    const { card } = await apiRequest<RateCardResponse>('/rate-card/card');
    const mapped = toServerCard(card);
    if (mapped) {
      await writeServerCache(CACHE_KEY, mapped);
      return mapped;
    }
  } catch {
    // Offline or no card: use the last server card below.
  }
  return readCachedRateCard();
}
