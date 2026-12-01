import { useCallback, useEffect, useRef, useState } from 'react';

import { searchLocationFixtures, type FixturePlace } from '@/config/location-fixtures';
import { autocompletePlaces, resolvePlace } from '@/lib/api/places';
import { getCrypto } from '@/lib/native-module';

const MIN_CHARS = 3;
const DEBOUNCE_MS = 350;

/**
 * Suggestion row. Fixture rows already carry coordinates; Google rows only learn
 * them from Place Details when the customer picks one.
 */
export type PlaceRow = FixturePlace & { placeId?: string };

type Result = {
  query: string;
  rows: PlaceRow[];
};

/**
 * Debounced address search. Google Places (`Maps & Places.md` §3) is the primary
 * source and the bundled Kampala places remain the offline fallback: an
 * unconfigured API, a 503 (`places_unavailable`) or a network failure all fall
 * back silently so the picker keeps working.
 *
 * One session token is generated when typing starts and reused until a place is
 * picked, so Google bills a keystroke sequence as one session instead of one
 * request per character.
 */
export function usePlaceSearch(query: string) {
  const trimmed = query.trim();
  const [debounced, setDebounced] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const token = useRef<string>(newSessionToken());

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(trimmed), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trimmed]);

  useEffect(() => {
    if (debounced.length < MIN_CHARS) return;
    let cancelled = false;

    const search = async (): Promise<PlaceRow[]> => {
      try {
        const remote = await autocompletePlaces(debounced, token.current);
        const rows: PlaceRow[] = remote.map((suggestion) => ({
          id: `g:${suggestion.placeId}`,
          placeId: suggestion.placeId,
          name: suggestion.name,
          street: suggestion.name,
          address: suggestion.address,
          area: '',
          lat: Number.NaN,
          lng: Number.NaN,
        }));
        if (rows.length > 0) return rows;
      } catch {
        // Fall back to the bundled places below.
      }
      return searchLocationFixtures(debounced);
    };

    search().then((rows) => {
      if (!cancelled) setResult({ query: debounced, rows });
    });

    return () => {
      cancelled = true;
    };
  }, [debounced]);

  /**
   * Turn a Google row into a full place (one Place Details call), then start a new
   * session. Fixture rows are returned unchanged.
   */
  const resolve = useCallback(async (row: PlaceRow): Promise<FixturePlace> => {
    if (!row.placeId) return row;
    const sessionToken = token.current;
    token.current = newSessionToken();
    const place = await resolvePlace(row.placeId, sessionToken);
    return {
      id: row.id,
      name: row.name,
      street: place.street || row.name,
      address: place.formattedAddress || row.address,
      area: place.area,
      lat: place.lat,
      lng: place.lng,
    };
  }, []);

  const current = result?.query === debounced ? result : null;

  return {
    results: debounced.length >= MIN_CHARS ? (current?.rows ?? []) : [],
    loading: debounced.length >= MIN_CHARS && current === null,
    error: null,
    showResults: trimmed.length >= MIN_CHARS,
    resolve,
  };
}

/** Session tokens only need to be unique; the crypto module is optional. */
function newSessionToken(): string {
  try {
    const uuid = getCrypto()?.randomUUID?.();
    if (uuid) return uuid;
  } catch {
    // Fall through to the timestamp token.
  }
  return `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
