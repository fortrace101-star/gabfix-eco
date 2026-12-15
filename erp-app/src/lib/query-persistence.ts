import AsyncStorage from '@react-native-async-storage/async-storage';
import { dehydrate, hydrate, type QueryClient, type QueryCacheNotifyEvent } from '@tanstack/react-query';

const CACHE_PREFIX = 'gabfix.portal.query-cache';
// Key written before the cache was scoped per account; removed on sign-out.
const LEGACY_CACHE_KEY = CACHE_PREFIX;

const cacheKeyFor = (userId: string) => `${CACHE_PREFIX}.${userId}`;

/**
 * Keeps the last successful query data on the device for this account. Without this a cold
 * start while offline shows the empty/error state even though the technician had today's jobs
 * a minute ago. Scoped per profile so a second account on the same phone cannot hydrate the
 * previous account's data.
 */
export async function restoreQueryCache(client: QueryClient, userId: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(cacheKeyFor(userId));
    if (!raw) return;
    hydrate(client, JSON.parse(raw));
  } catch {
    // A corrupt or outdated cache is not worth a crash; the network will refill it.
  }
}

/** Subscribes to cache changes and writes a debounced snapshot for this account. Returns the unsubscribe. */
export function persistQueryCache(client: QueryClient, userId: string): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const key = cacheKeyFor(userId);

  const unsubscribe = client.getQueryCache().subscribe((event: QueryCacheNotifyEvent) => {
    if (event.type !== 'updated' && event.type !== 'added' && event.type !== 'removed') return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void AsyncStorage.setItem(key, JSON.stringify(dehydrate(client))).catch(() => {
        // Storage pressure or web quota: persistence is best-effort.
      });
    }, 1_000);
  });

  return () => {
    if (timer) clearTimeout(timer);
    unsubscribe();
  };
}

/** Drops the in-memory cache and the persisted snapshot for an account. */
export async function clearQueryCache(client: QueryClient, userId?: string | null): Promise<void> {
  client.clear();
  try {
    if (userId) await AsyncStorage.removeItem(cacheKeyFor(userId));
    await AsyncStorage.removeItem(LEGACY_CACHE_KEY);
  } catch {
    // Clearing is best-effort; the in-memory cache is already empty.
  }
}
