/**
 * Per-service remote image cache, per account.
 *
 * When the catalogue API returns a `cardImage` or `heroImage` for a service, we
 * remember that URL per (account, slug, field) so a later request for the same
 * service that no longer returns one still shows the recently cached remote
 * instead of silently falling back to the bundled placeholder. The in-memory
 * records are keyed by (slug, field) inside an account-scoped object, so the
 * hero cache and the card-grid cache never collide, and they clear when the
 * account changes so one account's stale photos don't leak to another's.
 *
 * This is intentionally small and additive: existing `ServicePhoto` behaviour
 * (API remote first, then the bundled `serviceImage(slug)`) is unchanged; this
 * only adds the reverse fallback rule.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  getActiveAccountId,
  registerAccountCacheReset,
} from '@/lib/account-cache';

const ACCOUNT_STORE_KEY = 'gabfix.service-images.v1';

type ServiceImageCache = Record<string, { url: string; when: number } | null>;

const FIELD_NAMES: Record<string, string> = {
  hero: 'heroImage',
  card: 'cardImage',
};

/** Per (slug, field) stable key inside the account object. */
const fieldKey = (slug: string, field: 'hero' | 'card') => `${slug}|${FIELD_NAMES[field]}`;

/** Returns how expo-image treats a URL for cache-identity purposes. */
export const imageId = (url: string) =>
  url.length > 120 ? url.slice(0, 120) + `…${url.slice(-4)}` : url;

/**
 * The canonical account-level object. The active account's in-memory copy is
 * kept here for fast reads; writes also persist to AsyncStorage through the
 * account-cache helper path.
 */
let activeAccountStore: ServiceImageCache = {};
let activeAccountId: string | null = null;

/** Repopulates the in-memory store for the new active account from persistent storage. */
async function loadForAccount(accountId: string | null) {
  activeAccountId = accountId;
  if (!accountId) {
    activeAccountStore = {};
    return;
  }

  try {
    const raw = await AsyncStorage.getItem(`${ACCOUNT_STORE_KEY}::${encodeURIComponent(accountId)}`);
    activeAccountStore =
      raw ? (JSON.parse(raw) as ServiceImageCache) : {};
  } catch {
    activeAccountStore = {};
  }
}

/** Persists the active account's in-memory store to storage. */
async function persist(): Promise<void> {
  if (!activeAccountId) return;
  try {
    const raw = JSON.stringify(activeAccountStore);
    const key = `${ACCOUNT_STORE_KEY}::${encodeURIComponent(activeAccountId)}`;
    if (raw === '{}') await AsyncStorage.removeItem(key);
    else await AsyncStorage.setItem(key, raw);
  } catch {
    // Cache writes are best-effort.
  }
}

/**
 * Register a hook so the in-memory store follows the active account. When the
 * active account id changes, the next account's store is loaded so reads only
 * ever see that account's cached photos.
 */
registerAccountCacheReset(() => {
  void loadForAccount(getActiveAccountId());
});

// Wire the first load so the module has an in-memory store from the start.
void loadForAccount(getActiveAccountId());

/** Updates the remembered remote for a service only when the URL has changed. */
export function rememberRemote(
  slug: string,
  field: 'hero' | 'card',
  url: string,
): void {
  if (!slug || !url || !activeAccountId) return;
  const key = fieldKey(slug, field);
  const current = activeAccountStore[key];

  if (!current || current.url !== url) {
    activeAccountStore[key] = { url, when: Date.now() };
    void persist();
  }
}

/**
 * Resolves the URL expo-image should load for a service photo.
 *
 * Priority, per the requested behaviour:
 * 1. The current API answer for this field (after the loopback rewrite and the
 *    per-field "already failed" filter).
 * 2. The most recent cached remote for this (slug, field) if the API no longer
 *    returns one for it — so older cached images remain visible.
 * 3. Nothing, which leaves `ServicePhoto` to fall back to the bundled photo.
 */
export function remoteFor(
  slug: string,
  field: 'hero' | 'card',
  currentRemote: string | undefined,
  knownFailedHashes: Set<string>,
): string | undefined {
  if (!slug) return undefined;

  const current = currentRemote && currentRemote.trim().length > 0 ? currentRemote.trim() : undefined;

  if (current && !knownFailedHashes.has(imageId(current))) {
    return current;
  }

  if (!current) {
    const remembered = activeAccountStore[fieldKey(slug, field)];
    if (remembered && remembered.url && !knownFailedHashes.has(imageId(remembered.url))) {
      return remembered.url;
    }
  }

  return undefined;
}

/**
 * Pure decision used by `ServicePhoto`: given the current API remotes for a field
 * (after `resolveRemoteUrl` and the failed-URIs filter), what remote should the
 * photo show, and should the per-account cache be updated with a newly seen remote?
 *
 * This is the testable core of the ServicePhoto cache integration. It does not
 * touch AsyncStorage or the active-account store directly — those side effects
 * (`rememberRemote`) stay in the component and are covered by the cache module
 * tests.
 */
export function resolveServicePhotoRemote(
  slug: string,
  field: 'hero' | 'card',
  /** Already-resolved candidate remotes, in priority order (uri first, then cardUri). */
  candidates: readonly string[],
  failedHashes: Set<string>,
): { remote: string | undefined; shouldRemember: boolean } {
  const firstOk = candidates.find(
    (url): url is string => url.trim().length > 0 && !failedHashes.has(imageId(url)),
  );

  if (firstOk) {
    return { remote: firstOk, shouldRemember: true };
  }

  const stale = remoteFor(slug, field, undefined, failedHashes);
  return { remote: stale, shouldRemember: false };
}

/** Clears the remembered remotes for one service slug, used when its catalogue row changes. */
export function forgetRemote(slug: string, field?: 'hero' | 'card'): void {
  if (!slug || !activeAccountId) return;
  const keysToDrop = Object.keys(activeAccountStore)
    .filter((key) => key.startsWith(`${slug}|`))
    .filter(
      (key) =>
        field === undefined || FIELD_NAMES[field] === key.split('|')[1],
    )
    .map((key): string => key);
  for (const key of keysToDrop) {
    delete activeAccountStore[key];
  }
  void persist();
}

/** Clears the remembered service images for the current account. */
export function clearForAccount(): void {
  activeAccountStore = {};
  if (activeAccountId) {
    try {
      AsyncStorage.removeItem(
        `${ACCOUNT_STORE_KEY}::${encodeURIComponent(activeAccountId)}`,
      );
    } catch {
      // Best-effort.
    }
  }
}

/** Builds the per-field 'already failed' set from the ServicePhoto rejected Uris list. */
export const knownFailedHashes = (failed: readonly string[]): Set<string> =>
  new Set(failed.map(imageId));
