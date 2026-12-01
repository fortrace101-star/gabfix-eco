import { apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';

export type PlaceSuggestion = { placeId: string; name: string; address: string };

export type ResolvedPlace = {
  placeId: string;
  formattedAddress: string;
  street: string;
  area: string;
  lat: number;
  lng: number;
};

/**
 * Server-proxied Google Places autocomplete (`Maps & Places.md` §3). Empty when the
 * API is not configured so the picker falls back to the bundled places. `apiRequest`
 * has its own timeout and no abort hook; callers ignore stale responses instead.
 */
export async function autocompletePlaces(
  input: string,
  sessionToken: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  if (!hasApiBaseUrl) return [];
  const data = await apiRequest<{ suggestions?: PlaceSuggestion[] }>('/places/autocomplete', {
    method: 'POST',
    body: { input, sessionToken },
    timeoutMs: 8000,
  });
  void signal;
  return data.suggestions ?? [];
}

export async function resolvePlace(
  placeId: string,
  sessionToken: string,
): Promise<ResolvedPlace> {
  if (!hasApiBaseUrl) {
    throw new Error('The Gabfix API is not configured.');
  }
  const data = await apiRequest<{ place: ResolvedPlace }>(
    `/places/${encodeURIComponent(placeId)}?session=${encodeURIComponent(sessionToken)}`,
    { method: 'GET', timeoutMs: 8000 },
  );
  return data.place;
}
