import {
  normalizeServiceContent,
  serviceContentBySlug,
  type ServiceContent,
} from '@/config/service-content';
import { apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';
import { cacheKey, readServerCache, writeServerCache } from '@/lib/server-cache';

/** `GET /services/{slug}` payload; only `content` is consumed by P7 so far. */
type ServiceContentResponse = { content?: Partial<ServiceContent> };

/** Last server landing copy cached for this service (includes the hero image). */
export async function readCachedServiceContent(slug: string): Promise<ServiceContent | null> {
  if (!slug) return null;
  const cached = await readServerCache<ServiceContent>(cacheKey.serviceContent(slug));
  return cached && typeof cached === 'object' ? cached : null;
}

/**
 * Service landing copy. Until `EXPO_PUBLIC_API_BASE_URL` is configured the bundled
 * content is returned. A successful server answer replaces the cached copy.
 */
export async function getServiceContent(slug: string): Promise<ServiceContent | null> {
  const local = serviceContentBySlug(slug) ?? null;
  if (!hasApiBaseUrl) return local;

  const data = await apiRequest<ServiceContentResponse>(`/services/${encodeURIComponent(slug)}`);

  // The payload may be partial (missing `includes`, `excludes`, `faqs`), so it is merged
  // into the bundled copy — or the generic copy — rather than cast to ServiceContent.
  if (!data?.content) return local;
  const content = normalizeServiceContent(slug, data.content, local);
  await writeServerCache(cacheKey.serviceContent(slug), content);
  return content;
}
