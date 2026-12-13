import { readAccountCache, registerAccountCacheReset, writeAccountCache } from '@/lib/account-cache';

const STORAGE_KEY = 'gabfix.service-updates.v1';

/**
 * Which service update each customer has already seen, keyed by service slug.
 * A service that is edited again produces a new key; the older key is replaced,
 * so the notice appears once more and then stays quiet.
 */
let seen: Record<string, string> = {};

const persist = () => {
  void writeAccountCache(STORAGE_KEY, seen);
};

export async function hydrateServiceUpdates(): Promise<void> {
  try {
    const parsed = await readAccountCache<unknown>(STORAGE_KEY);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      seen = Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      );
    }
  } catch {
    seen = {};
  }
}

const resetServiceUpdates = () => {
  seen = {};
};

registerAccountCacheReset(resetServiceUpdates);

/** True when this exact update was already shown to the customer. */
export function hasSeenServiceUpdate(slug: string, key: string): boolean {
  return seen[slug] === key;
}

/** Consume the update notice for this service. */
export function markServiceUpdateSeen(slug: string, key: string): void {
  if (seen[slug] === key) return;
  seen = { ...seen, [slug]: key };
  persist();
}
