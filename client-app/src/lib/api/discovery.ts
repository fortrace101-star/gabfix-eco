import type { ServiceCategory } from '@/config/service-categories';
import { serviceCategories } from '@/config/service-categories';
import type { Service } from '@/config/services';
import { activeServices, serviceBySlug } from '@/config/services';
import { apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';
import { cacheKey, readServerCache, writeServerCache } from '@/lib/server-cache';

/** `GET /services` response shape from the Phase 3 discovery contract. */
export type ServiceListResponse = {
  services?: Service[];
  /** Sent with the catalogue so the tab chips come from the same response. */
  categories?: ServiceCategory[];
};

const shown = (services: readonly Service[]) => services.filter((service) => service.active !== false);

/** Last server catalogue saved on this device, or null when none was cached yet. */
export async function readCachedServices(): Promise<readonly Service[] | null> {
  const cached = await readServerCache<Service[]>(cacheKey.services);
  return Array.isArray(cached) ? shown(cached) : null;
}

/** Last server copy of one service, including its price and items, or null. */
export async function readCachedService(slug: string): Promise<Service | null> {
  if (!slug) return null;
  const cached = await readServerCache<Service>(cacheKey.service(slug));
  return cached && typeof cached === 'object' ? cached : null;
}

export async function readCachedServiceCategories(): Promise<readonly ServiceCategory[] | null> {
  const cached = await readServerCache<ServiceCategory[]>(cacheKey.serviceCategories);
  return Array.isArray(cached) ? cached : null;
}

/** Categories for the Services tab; the bundled set until the API sends its own. */
export const catalogueCategories = (): readonly ServiceCategory[] => serviceCategories;

/**
 * `GET /services/{slug}`. The server answer replaces the cached copy. No bundled
 * fallback price is used: when offline, callers read the cache through
 * `readCachedService` or `useService`.
 */
export async function getService(slug: string): Promise<Service | null> {
  if (!hasApiBaseUrl || !slug) return serviceBySlug(slug) ?? null;

  const data = await apiRequest<{ service?: Service }>(`/services/${encodeURIComponent(slug)}`);
  const service = data?.service ?? null;
  if (service?.slug) {
    await writeServerCache(cacheKey.service(service.slug), service);
  }
  return service;
}

export async function getServiceCategories(): Promise<readonly ServiceCategory[]> {
  if (!hasApiBaseUrl) return serviceCategories;

  const data = await apiRequest<{ categories?: ServiceCategory[] }>('/service-categories');
  const categories = Array.isArray(data?.categories)
    ? data.categories.filter((category) => category.active !== false)
    : [];
  if (categories.length > 0) {
    await writeServerCache(cacheKey.serviceCategories, categories);
  }

  return categories.length > 0 ? categories : serviceCategories;
}

/**
 * Discovery catalogue. Successful server answers replace the cache and prime the
 * per-service cache so service pages open offline with the same prices.
 */
export async function getServices(): Promise<readonly Service[]> {
  if (!hasApiBaseUrl) return activeServices;

  const data = await apiRequest<ServiceListResponse>('/services');
  const services = Array.isArray(data?.services) ? shown(data.services) : [];
  if (Array.isArray(data?.services)) {
    await writeServerCache(cacheKey.services, services);
    await Promise.all(
      services
        .filter((service) => service?.slug)
        .map((service) => writeServerCache(cacheKey.service(service.slug), service)),
    );
  }

  return services;
}

const matches = (service: Service, term: string) =>
  `${service.name} ${service.tagline} ${service.tag ?? ''}`.toLowerCase().includes(term);

/**
 * `GET /search?q=` (Part 2, P5). When the API is unreachable, search the last
 * cached server catalogue. Without a cache the error reaches the caller.
 */
export async function searchServices(query: string): Promise<readonly Service[]> {
  const term = query.trim();
  if (!term) return [];
  const needle = term.toLowerCase();

  if (!hasApiBaseUrl) {
    return activeServices.filter((service) => matches(service, needle));
  }

  try {
    const params = new URLSearchParams({ q: term });
    const data = await apiRequest<ServiceListResponse>(`/search?${params.toString()}`);
    return Array.isArray(data?.services) ? shown(data.services) : [];
  } catch (error) {
    const cached = await readCachedServices();
    if (cached) return cached.filter((service) => matches(service, needle));
    throw error;
  }
}
