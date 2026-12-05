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
 */
export type ServerFormDefinition = {
  id: string;
  version: number;
  serviceId: string | null;
  categoryId: string | null;
  schema: FormSchema;
};

type CacheEntry = { fetchedAtISO: string; definition: ServerFormDefinition };

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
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

const isFresh = (entry: CacheEntry) =>
  Date.parse(entry.fetchedAtISO) > Date.now() - CACHE_TTL_MS;

/**
 * Drop the cached definition after the API answers `form_version_stale`, so the
 * scope step fetches the new questions instead of replaying the out-of-date ones.
 */
export async function forgetFormDefinition(slug: string): Promise<void> {
  await AsyncStorage.removeItem(cacheKey(slug)).catch(() => undefined);
}

/**
 * Flow-control fallback: the current live schema for `slug`, used by retry paths that
 * need to re-validate answers after dropping a stale definition id. Unlike `loadFormDefinition`,
 * this is intentionally synchronous so it can run inside the `onConfirm` catch block. It
 * trusts the in-memory store for the schema the scope step registered (`scope.registerSchema`);
 * if that is missing it falls back to whatever is in the offline cache.
 */
export function requireFormSchema(slug: string): FormSchema | null {
  const draft = useBookingDraftSync ? useBookingDraftSync() : undefined;
  const fromDraft = draft?.scope?.schema ?? null;
  if (fromDraft) return fromDraft;
  // Flow-control fallback: use the service/category schema the scope step registered
  // when the current draft was prepared, so retry paths can re-validate answers even
  // before the AsyncStorage cache refreshes.
  const scopeState = getScope(scopeKey(slug)) as { schema?: FormSchema } | null;
  if (scopeState?.schema) return scopeState.schema;
  return fromDraft;
}

/**
 * Returns the current server-side job-detail definition for `slug`: the service-level
   * definition if one exists, otherwise its category's. In-flight request paths query this
 * endpoint directly so a retried booking is validated against the live questions.
 */
export async function loadFormDefinition(slug: string): Promise<ServerFormDefinition | null> {
  if (!hasApiBaseUrl || !slug) return null;

  const cached = await readCache(slug);
  if (cached && isFresh(cached)) return cached.definition;

  try {
    const data = await apiRequest<{ definition: ServerFormDefinition | null }>(
      `/services/${encodeURIComponent(slug)}/form`,
    );
    if (!data?.definition?.schema) return cached?.definition ?? null;
    await AsyncStorage.setItem(
      cacheKey(slug),
      JSON.stringify({ fetchedAtISO: new Date().toISOString(), definition: data.definition }),
    ).catch(() => undefined);
    return data.definition;
  } catch {
    return cached?.definition ?? null;
  }
}
