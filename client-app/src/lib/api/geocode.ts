import { apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';

export type ResolvedAddress = {
  formattedAddress: string;
  street: string;
  area: string;
  lat: number;
  lng: number;
};

export async function reverseGeocode(lat: number, lng: number): Promise<ResolvedAddress> {
  if (!hasApiBaseUrl) {
    throw new Error('The Gabfix API is not configured.');
  }
  const data = await apiRequest<{ result: ResolvedAddress }>(
    `/geocode/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`,
    { method: 'GET', timeoutMs: 8000 },
  );
  return data.result;
}
