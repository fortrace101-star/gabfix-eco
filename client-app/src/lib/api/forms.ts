import AsyncStorage from '@react-native-async-storage/async-storage';

import { apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';
import type { FormSchema } from '@/lib/form-schema';

/**
 * Server-side job-detail definitions (P1). A service uses its own current
 * definition, otherwise its category's. The definition is cached per service so
 * the scope step opens instantly and still works offline; the cached id/version
 * is sent back with the booking, and the API answers 409 `form_version_stale`
 * if the definition changed in between.
 *
 * The cache is never dropped on failure. A fresh server definition replaces it
 * only when the server sends a different version.
 */
export type ServerFormDefinition = {
  id: string;
  version: number;
  serviceId: string | null;
  categoryId: string | null;
  schema: FormSchema;
};

type CacheEntry = { fetchedAtISO: string; definition: ServerFormDefinition };

const cacheKey = (slug: string) => `gabfix.form-definition.${slug}`;

async function readCache(slug: string): Promise<CacheEntry | null> {
  try {
    const raw = await AsyncStorage.getItem(cacheKey(slug));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry;
    return parsed?.definition?.schema ? parsed : null;
  } catch {
    return null;
  }
}

async function writeCache(slug: string, definition: ServerFormDefinition, previous: CacheEntry | null): Promise<void> {
  if (previous && JSON.stringify(previous.definition) === JSON.stringify(definition)) return;
  await AsyncStorage.setItem(
    cacheKey(slug),
    JSON.stringify({ fetchedAtISO: new Date().toISOString(), definition }),
  ).catch(() => undefined);
}

/**
 * Drop the cached definition after the API answers `form_version_stale`, so the
 * scope step fetches the new questions instead of replaying the out-of-date ones.
 */
export async function forgetFormDefinition(slug: string): Promise<void> {
  await AsyncStorage.removeItem(cacheKey(slug)).catch(() => undefined);
}

async function fetchDefinition(slug: string, previous: CacheEntry | null): Promise<ServerFormDefinition | null> {
  const data = await apiRequest<{ definition: ServerFormDefinition | null }>(
    `/services/${encodeURIComponent(slug)}/form`,
  );
  if (!data?.definition?.schema) return previous?.definition ?? null;
  await writeCache(slug, data.definition, previous);
  return data.definition;
}

export type FormDefinitionLoad = {
  definition: ServerFormDefinition | null;
  /** True when the server read failed and the cached value (if any) is shown. */
  offline: boolean;
  error: string | null;
};

/**
 * Same as `loadFormDefinition`, with the offline signal screens need to show an
 * offline page instead of a bundled default form.
 */
export async function loadFormDefinitionDetailed(
  slug: string,
  options: {
    /** Ask the server and wait even when a cached copy exists. */
    force?: boolean;
  } = {},
): Promise<FormDefinitionLoad> {
  if (!hasApiBaseUrl || !slug) {
    return { definition: null, offline: false, error: null };
  }

  const cached = await readCache(slug);
  if (cached && !options.force) {
    void fetchDefinition(slug, cached).catch(() => undefined);
    return { definition: cached.definition, offline: false, error: null };
  }

  try {
    const definition = (await fetchDefinition(slug, cached)) ?? cached?.definition ?? null;
    return { definition, offline: false, error: null };
  } catch (cause: unknown) {
    const message = cause instanceof Error ? cause.message : 'We could not load the booking questions.';
    return {
      definition: cached?.definition ?? null,
      offline: true,
      error: message,
    };
  }
}

/**
 * Returns the current server-side job-detail definition for `slug`.
 *
 * `force` waits for the server (details entry, booking retry). Otherwise a cached
 * copy answers immediately and the server is checked in the background so the
 * next screen gets newer questions without making this screen wait.
 */
export async function loadFormDefinition(
  slug: string,
  options: {
    /** Ask the server and wait even when a cached copy exists. */
    force?: boolean;
  } = {},
): Promise<ServerFormDefinition | null> {
  return (await loadFormDefinitionDetailed(slug, options)).definition;
}
