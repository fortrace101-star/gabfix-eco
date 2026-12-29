/* eslint-disable @typescript-eslint/no-require-imports */

import {
  cacheKey,
  readServerCache,
  removeServerCache,
  writeServerCache,
} from '@/lib/server-cache';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

type AsyncStorageModule = typeof import('@react-native-async-storage/async-storage').default;
let storage: AsyncStorageModule;

async function clearStorage() {
  storage = require('@react-native-async-storage/async-storage') as unknown as AsyncStorageModule;
  await storage.clear();
}

describe('server-cache', () => {
  beforeEach(async () => {
    await clearStorage();
  });

  it('returns null when a key has never been cached', async () => {
    expect(await readServerCache(cacheKey.services)).toBeNull();
  });

  it('writes and reads the server value', async () => {
    const services = [{ slug: 'deep-clean', fixedPrice: 20000 }];
    expect(await writeServerCache(cacheKey.services, services)).toBe(true);
    expect(await readServerCache(cacheKey.services)).toEqual(services);
  });

  it('updates only when the server sends different data', async () => {
    await writeServerCache(cacheKey.service('deep-clean'), { slug: 'deep-clean', fixedPrice: 20000 });
    expect(
      await writeServerCache(cacheKey.service('deep-clean'), { slug: 'deep-clean', fixedPrice: 20000 }),
    ).toBe(false);
    expect(
      await writeServerCache(cacheKey.service('deep-clean'), { slug: 'deep-clean', fixedPrice: 25000 }),
    ).toBe(true);
    expect(await readServerCache(cacheKey.service('deep-clean'))).toEqual({
      slug: 'deep-clean',
      fixedPrice: 25000,
    });
  });

  it('removes one cached key without touching another', async () => {
    await writeServerCache(cacheKey.serviceContent('deep-clean'), { slug: 'deep-clean' });
    await writeServerCache(cacheKey.services, [{ slug: 'deep-clean' }]);

    await removeServerCache(cacheKey.serviceContent('deep-clean'));

    expect(await readServerCache(cacheKey.serviceContent('deep-clean'))).toBeNull();
    expect(await readServerCache(cacheKey.services)).toEqual([{ slug: 'deep-clean' }]);
  });
});
