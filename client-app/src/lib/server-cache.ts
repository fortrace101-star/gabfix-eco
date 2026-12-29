import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Persistent cache for server catalogue data: services, prices, form details and
 * service landing copy. The cache never invents a value. Screens read the cache
 * while offline, and the server replaces it only when it sends new data.
 */
const PREFIX = 'gabfix.server-cache.v1.';

type CacheEntry<T> = {
  savedAt: string;
  data: T;
};

export const cacheKey = {
  services: 'services',
  serviceCategories: 'service-categories',
  service: (slug: string) => `service.${slug}`,
  serviceContent: (slug: string) => `service-content.${slug}`,
};

export async function readServerCache<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(`${PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    return parsed && parsed.data !== undefined && parsed.data !== null ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Stores new server data. Returns true only when the stored value changed, so a
 * screen showing the same server answer does not rewrite the cache or flash.
 */
export async function writeServerCache<T>(key: string, data: T): Promise<boolean> {
  const fullKey = `${PREFIX}${key}`;
  try {
    const current = await readServerCache<T>(key);
    if (current !== null && JSON.stringify(current) === JSON.stringify(data)) return false;
    const entry: CacheEntry<T> = { savedAt: new Date().toISOString(), data };
    await AsyncStorage.setItem(fullKey, JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

export async function removeServerCache(key: string): Promise<void> {
  await AsyncStorage.removeItem(`${PREFIX}${key}`).catch(() => undefined);
}
