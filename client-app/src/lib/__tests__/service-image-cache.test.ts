/* eslint-disable @typescript-eslint/no-require-imports */

import * as AccountCache from '@/lib/account-cache';

import {
  clearForAccount,
  forgetRemote,
  knownFailedHashes,
  rememberRemote,
  remoteFor,
  resolveServicePhotoRemote,
} from '@/lib/service-image-cache';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// The package's jest mock is a CommonJS module object, not an ES default export.
type AsyncStorageModule = typeof import('@react-native-async-storage/async-storage').default;
let storage: AsyncStorageModule;



describe('service-image-cache', () => {
  beforeEach(async () => {
    AccountCache.setActiveAccountId('test-account');
    // jest.resetModules() is not called between tests here (we want the same store),
    // so clear the mock storage manually. The booking tests use the same require() trick.
    storage = require('@react-native-async-storage/async-storage') as unknown as AsyncStorageModule;
    await storage.clear();
    clearForAccount();
  });

  it('returns the current API remote when one is supplied', () => {
    const result = remoteFor(
      'carpet-clean',
      'card',
      'https://api.gabfix.ug/assets/services/carpet-clean-v2.jpg',
      new Set(),
    );
    expect(result).toBe(
      'https://api.gabfix.ug/assets/services/carpet-clean-v2.jpg',
    );
  });

  it('returns the stale remembered remote when the API no longer returns one', () => {
    rememberRemote(
      'carpet-clean',
      'card',
      'https://api.gabfix.ug/assets/services/carpet-clean-v1.jpg',
    );

    const result = remoteFor('carpet-clean', 'card', undefined, new Set());
    expect(result).toBe('https://api.gabfix.ug/assets/services/carpet-clean-v1.jpg');
  });

  it('prefers the current remote over the stale remembered one when both exist', () => {
    rememberRemote(
      'carpet-clean',
      'card',
      'https://api.gabfix.ug/assets/services/carpet-clean-v1.jpg',
    );

    const result = remoteFor(
      'carpet-clean',
      'card',
      'https://api.gabfix.ug/assets/services/carpet-clean-v2.jpg',
      new Set(),
    );
    expect(result).toBe('https://api.gabfix.ug/assets/services/carpet-clean-v2.jpg');
  });

  it('skips a current remote that is in the failed set and falls back to the stale cache', () => {
    rememberRemote(
      'carpet-clean',
      'card',
      'https://api.gabfix.ug/assets/services/carpet-clean-v1.jpg',
    );

    const failed = knownFailedHashes([
      'https://api.gabfix.ug/assets/services/carpet-clean-v1.jpg',
    ]);

    // The current remote is in the failed set, so it is skipped and the stale cache
    // is consulted. Because the stale cache holds the same failed URL, service-photo
    // stops at the bundled fallback rather than retrying a known-bad load.
    const result = remoteFor(
      'carpet-clean',
      'card',
      'https://api.gabfix.ug/assets/services/carpet-clean-v1.jpg',
      failed,
    );
    expect(result).toBeUndefined();
  });

  it('falls back to a stale cache entry whose URL is not in the failed set', () => {
    rememberRemote(
      'carpet-clean',
      'card',
      'https://api.gabfix.ug/assets/services/carpet-clean-v1.jpg',
    );

    const failed = knownFailedHashes([
      'https://api.gabfix.ug/assets/services/other-failed.jpg',
    ]);
    const result = remoteFor(
      'carpet-clean',
      'card',
      undefined,
      failed,
    );
    expect(result).toBe('https://api.gabfix.ug/assets/services/carpet-clean-v1.jpg');
  });

  it('skips a stale remembered remote that is in the failed set', () => {
    rememberRemote(
      'carpet-clean',
      'card',
      'https://api.gabfix.ug/assets/services/carpet-clean-v1.jpg',
    );

    const failed = knownFailedHashes([
      'https://api.gabfix.ug/assets/services/carpet-clean-v1.jpg',
    ]);
    const result = remoteFor('carpet-clean', 'card', undefined, failed);
    expect(result).toBeUndefined();
  });

  it('returns nothing when there is no current remote and no stale cache', () => {
    const result = remoteFor('missing-service', 'card', undefined, new Set());
    expect(result).toBeUndefined();
  });

  it('caches hero and card remotes separately', () => {
    rememberRemote('carpet-clean', 'hero', 'hero.jpg?v=1');
    rememberRemote('carpet-clean', 'card', 'card.jpg?v=1');

    expect(
      remoteFor('carpet-clean', 'hero', undefined, new Set()),
    ).toBe('hero.jpg?v=1');
    expect(
      remoteFor('carpet-clean', 'card', undefined, new Set()),
    ).toBe('card.jpg?v=1');
  });

  it('updates the remembered remote when the URL changes', () => {
    rememberRemote('carpet-clean', 'card', 'card.jpg?v=1');
    rememberRemote('carpet-clean', 'card', 'card.jpg?v=2');

    expect(
      remoteFor('carpet-clean', 'card', undefined, new Set()),
    ).toBe('card.jpg?v=2');
  });

  it('clears the remembered remotes for a service when forgotten', () => {
    rememberRemote('carpet-clean', 'hero', 'hero.jpg?v=1');
    rememberRemote('carpet-clean', 'card', 'card.jpg?v=1');

    forgetRemote('carpet-clean');

    expect(
      remoteFor('carpet-clean', 'hero', undefined, new Set()),
    ).toBeUndefined();
    expect(
      remoteFor('carpet-clean', 'card', undefined, new Set()),
    ).toBeUndefined();
  });

  it('clears only one field when forgotten with that field', () => {
    rememberRemote('carpet-clean', 'hero', 'hero.jpg?v=1');
    rememberRemote('carpet-clean', 'card', 'card.jpg?v=1');

    forgetRemote('carpet-clean', 'card');

    expect(
      remoteFor('carpet-clean', 'hero', undefined, new Set()),
    ).toBe('hero.jpg?v=1');
    expect(
      remoteFor('carpet-clean', 'card', undefined, new Set()),
    ).toBeUndefined();
  });

  it('does nothing when given empty slug or empty url', () => {
    let didThrow = false;
    try {
      rememberRemote('', 'card', 'https://example.com/img.jpg');
      rememberRemote('carpet-clean', 'card', '');
    } catch {
      didThrow = true;
    }
    expect(didThrow).toBe(false);
    expect(remoteFor('', 'card', undefined, new Set())).toBeUndefined();
  });

  describe('resolveServicePhotoRemote', () => {
    it('returns the current remote and flags shouldRemember when the API currently returns one', () => {
      rememberRemote('carpet-clean', 'card', 'https://api.gabfix.ug/assets/card-v1.jpg');

      const result = resolveServicePhotoRemote(
        'carpet-clean',
        'card',
        ['https://api.gabfix.ug/assets/card-v2.jpg'],
        new Set(),
      );

      expect(result.remote).toBe('https://api.gabfix.ug/assets/card-v2.jpg');
      expect(result.shouldRemember).toBe(true);
    });

    it('falls back to the stale cache when the API no longer returns a remote', () => {
      rememberRemote('carpet-clean', 'card', 'https://api.gabfix.ug/assets/card-v1.jpg');

      const result = resolveServicePhotoRemote(
        'carpet-clean',
        'card',
        [],
        new Set(),
      );

      expect(result.remote).toBe('https://api.gabfix.ug/assets/card-v1.jpg');
      expect(result.shouldRemember).toBe(false);
    });

    it('chooses uri over cardUri when both are present', () => {
      const result = resolveServicePhotoRemote(
        'carpet-clean',
        'hero',
        ['https://api.gabfix.ug/assets/hero.jpg', 'https://api.gabfix.ug/assets/card.jpg'],
        new Set(),
      );

      expect(result.remote).toBe('https://api.gabfix.ug/assets/hero.jpg');
      expect(result.shouldRemember).toBe(true);
    });

    it('skips a failed candidate and uses the next one', () => {
      const failed = knownFailedHashes([
        'https://api.gabfix.ug/assets/hero-failed.jpg',
      ]);

      const result = resolveServicePhotoRemote(
        'carpet-clean',
        'hero',
        ['https://api.gabfix.ug/assets/hero-failed.jpg', 'https://api.gabfix.ug/assets/card.jpg'],
        failed,
      );

      expect(result.remote).toBe('https://api.gabfix.ug/assets/card.jpg');
      expect(result.shouldRemember).toBe(true);
    });

    it('returns shouldRemember false when falling back to a stale cache', () => {
      rememberRemote('carpet-clean', 'card', 'https://api.gabfix.ug/assets/card-v1.jpg');

      const result = resolveServicePhotoRemote(
        'carpet-clean',
        'card',
        [],
        new Set(),
      );

      expect(result.shouldRemember).toBe(false);
    });

    it('returns nothing when there is no current remote and no stale cache', () => {
      const result = resolveServicePhotoRemote(
        'missing-service',
        'card',
        [],
        new Set(),
      );

      expect(result.remote).toBeUndefined();
      expect(result.shouldRemember).toBe(false);
    });

    it('skips a stale cache entry that is in the failed set', () => {
      rememberRemote('carpet-clean', 'card', 'https://api.gabfix.ug/assets/card-v1.jpg');

      const failed = knownFailedHashes([
        'https://api.gabfix.ug/assets/card-v1.jpg',
      ]);

      const result = resolveServicePhotoRemote(
        'carpet-clean',
        'card',
        [],
        failed,
      );

      expect(result.remote).toBeUndefined();
      expect(result.shouldRemember).toBe(false);
    });
  });
});

