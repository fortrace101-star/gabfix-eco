import type { Promo } from '@/lib/api/promos';
import { apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';
import type { ServiceCategory } from '@/config/service-categories';
import type { Service } from '@/config/services';

/** One booking card on Home: what the dashboard shows, nothing more. */
export type HomeBookingSlice = {
  id: string;
  status: string;
  scheduledStart: string | null;
  createdAt: string | null;
  total: number;
  serviceName: string;
  serviceSlug: string | null;
  cardImage?: string;
  area: string | null;
  address: string | null;
  cleanerName: string | null;
};

/**
 * `GET /home` – the dashboard in one call (P4): catalogue, popular list, live
 * promos and the caller's booking slices. The slices are null when the caller
 * is anonymous. Bookings, services and promos still have their own endpoints;
 * this one exists so Home is a single round trip.
 */
export type HomeFeed = {
  services: Service[];
  categories: ServiceCategory[];
  popularServices: Service[];
  promos: Promo[];
  nextBooking: HomeBookingSlice | null;
  rebookable: HomeBookingSlice | null;
  latestCompleted: HomeBookingSlice | null;
  recent: HomeBookingSlice[];
  stats: { bookings: number; upcoming: number; completed: number };
};

/** Returns null when no API is configured, so Home keeps its bundled fallbacks. */
export async function fetchHomeFeed(): Promise<HomeFeed | null> {
  if (!hasApiBaseUrl) return null;
  return apiRequest<HomeFeed>('/home');
}
