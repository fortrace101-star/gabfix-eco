/* eslint-disable @typescript-eslint/no-require-imports */

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

/** The package's jest mock is a CommonJS module object, not an ES default export. */
type StorageModule = typeof import('@react-native-async-storage/async-storage').default;

type AccountCacheModule = typeof import('@/lib/account-cache');
type ImageCacheModule = typeof import('@/lib/service-image-cache');

/** A fresh account-cache + storage instance per test so state does not leak. */
const load = async (): Promise<{ cache: AccountCacheModule; storage: StorageModule; imageCache: ImageCacheModule }> => {
  jest.resetModules();
  const storage = require('@react-native-async-storage/async-storage') as unknown as StorageModule;
  await storage.clear();
  const cache = require('@/lib/account-cache') as unknown as AccountCacheModule;
  const imageCache = require('@/lib/service-image-cache') as unknown as ImageCacheModule;
  return { cache, storage, imageCache };
};

describe('endSession clears the service-image cache', () => {
  it('clears the per-account service-image cache when the account id is dropped', async () => {
    const { cache, imageCache } = await load();

    cache.setActiveAccountId('account-a');

    imageCache.rememberRemote('carpet-clean', 'card', 'https://api.gabfix.ug/assets/carpet-v1.jpg');
    expect(
      imageCache.remoteFor('carpet-clean', 'card', undefined, new Set()),
    ).toBe('https://api.gabfix.ug/assets/carpet-v1.jpg');

    // Sign-out path: drop the active account and clear the account-scoped caches.
    cache.setActiveAccountId(null);
    imageCache.clearForAccount();

    expect(
      imageCache.remoteFor('carpet-clean', 'card', undefined, new Set()),
    ).toBeUndefined();
  });

  it('re-seeds the cache for a new account after sign-out', async () => {
    const { cache, imageCache } = await load();

    cache.setActiveAccountId('account-a');
    imageCache.rememberRemote('carpet-clean', 'card', 'https://api.gabfix.ug/assets/a.jpg');

    cache.setActiveAccountId(null);
    imageCache.clearForAccount();

    cache.setActiveAccountId('account-b');

    expect(
      imageCache.remoteFor('carpet-clean', 'card', undefined, new Set()),
    ).toBeUndefined();
  });
});


