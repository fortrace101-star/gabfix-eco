# Maps & Places — Implementation Guide

Google Maps (Maps SDK) and Google Places (Autocomplete + Place Details) for Gabfix: address choosing in the client app, and technician tracking from the technician (ERP) app to the customer.

Two audiences:
- **Part 1** is for you (the owner): the accounts, keys and commands only you can do.
- **Parts 2–7** are for whoever writes the code (you or a coding agent): exact files, code and tests.

> **Status of this document.** Written from reading the repository on 2026-11-28. **Nothing here has been compiled or run.** Code blocks are implementation drafts against the real file shapes; type-check and test each phase. Google product names, SKUs, field masks and prices change. Every item marked **(confirm)** must be checked against Google's current docs before you rely on it.

---

## 0. What the repository does today (verified)

| Area | Today | Evidence |
|---|---|---|
| Address search | Calls Google Places through the API and falls back to a bundled Kampala table (no key configured, empty result or any API failure) | `client-app/src/hooks/use-place-search.ts` → `src/lib/api/places.ts`; fallback `searchLocationFixtures` in `src/config/location-fixtures.ts` |
| Address screen | `AddressSearch` → `pickPlace` writes `lat`, `lng`, street, area into the booking draft. "Use my current location" uses `expo-location` + the device geocoder (free, no key) | `src/components/booking/address-search.tsx`, `src/app/book/[slug]/location.tsx` L135–232 |
| Coordinates reach the database | `POST /bookings` writes `latitude`/`longitude` into `addresses`. A non-UUID `addressId` (like a fixture id) is ignored, so a Google `place_id` is safe to use as an id | `backend/supabase/functions/api/index.ts` L1113–1190 |
| Customer tracking map | Real map code exists but is **off**: `tracking-map.tsx` loads `react-native-maps` only if installed **and** `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is set; otherwise draws a fake Ntinda/Kiwatule SVG. The "route" it draws is a straight line | `src/components/booking/tracking-map.tsx` |
| Tracking data | The app polls `GET /bookings/:id/tracking` every 10 s and tries a WebSocket first | `src/hooks/use-live-tracking.ts`, `src/lib/api/tracking.ts` |
| Backend tracking | Implemented in Phase 5: `/bookings/:id/tracking`, `POST /technician/location` and the `technician_locations` table/migration | `backend/supabase/functions/api/index.ts`, `backend/supabase/migrations/20261130120000_technician_locations.sql` |
| **Technician location sender** | **Does not exist.** `erp-app` has no `expo-location` or `expo-task-manager` | `erp-app/package.json` |
| Packages | `expo-location` and `expo-crypto` installed in the client. `react-native-maps` **not** installed | `client-app/package.json` |
| App identifiers | Client Android package `com.manuelprhyme.gabfixclientmobile`; ERP `ug.gabfix.portal` | `client-app/app.json`, `erp-app/app.json` |
| Config | Only `app.json` (static), so env values need an `app.config.js` wrapper | `client-app/app.json` |

**Consequence:** Places and the Maps SDK in the client are small changes. Live tracking is not: it needs a new database table, two API endpoints and a background location sender in the ERP app. This guide covers all of it, in phases, so you can ship address choosing first.

---

## 1. Part 1 — What you must do personally

Do these in order. Steps marked **(before code)** unblock the developer; **(after code)** are done once the code in Parts 2–6 is merged.

### 1.1 Create the Google Cloud project and billing (before code)

1. Go to <https://console.cloud.google.com> and sign in with the Google account that will own Gabfix billing (use a company account, not a personal one you may lose).
2. Top bar → project picker → **New project** → name `gabfix-prod` → **Create**. Select it.
3. Left menu → **Billing** → link a billing account (needs a card). Google requires billing even to stay inside the free monthly caps.
4. Left menu → **IAM & Admin → IAM**: add a second owner you trust (a backup so you cannot be locked out).

### 1.2 Set cost protection first (before code)

Do this before creating any key.

1. **Billing → Budgets & alerts → Create budget.** Name `gabfix-maps`, amount something you are comfortable losing in a month (for example **USD 20**), alert thresholds 50 %, 90 %, 100 %, send to your email. Budgets alert; they do not stop spending.
2. After enabling APIs (1.3), set **per-API daily quotas**: **APIs & Services → Enabled APIs → (API) → Quotas & System Limits** → edit the daily request limit. Suggested starting caps (adjust to your volume):
   - Places API (New): Autocomplete requests per day **2,000**; Place Details per day **500**.
   - Routes API (Phase 6 only): requests per day **1,000**.
   A quota stops requests when hit, which is the real spending brake.

### 1.3 Enable only the APIs you need (before code)

**APIs & Services → Library**, search and **Enable**:

| API | Used for | Phase |
|---|---|---|
| **Maps SDK for Android** | Map in the app | 3, 5 |
| **Places API (New)** | Autocomplete and Place Details. Pick the one named "(New)" **(confirm the name in the library)** | 2 |
| **Routes API** | Road route, polyline and ETA | 6 (optional) |

You do **not** need Geocoding, Directions (legacy), or Maps SDK for iOS in this guide. The app keeps Apple Maps on iPhone (free, no key).

### 1.4 Create two restricted API keys (before code)

**APIs & Services → Credentials → Create credentials → API key.** Create **two separate keys**. A leak of one must not give access to the other's APIs.

**Key A: `gabfix-android-maps` (goes inside the app)**
- Application restrictions: **Android apps** → **Add** an item for each build that will show a map:
  - Package name `com.manuelprhyme.gabfixclientmobile` + the SHA-1 of your **EAS development/preview** keystore.
  - Same package name + the SHA-1 of your **production/Play App Signing** key (added later, see 1.7).
- API restrictions: **Restrict key** → **Maps SDK for Android** only.

**Key B: `gabfix-server` (stays on the server, never in the app)**
- API restrictions: **Places API (New)** and **Routes API** only.
- Application restrictions: Supabase Edge Functions do not have a fixed IP address, so IP restriction is not practical. Keep it restricted by API plus the daily quotas from 1.2. Never put this key in any `EXPO_PUBLIC_*` variable, in a git commit or in a chat.

Copy each key into a password manager. Do not paste either into the repository.

### 1.5 Get your Android SHA-1 fingerprints (before code)

The Maps SDK key restriction needs the SHA-1 of the key that signs each build.

```bash
cd client-app
npx eas-cli credentials -p android
```
Choose the profile (`development`/`preview`), then the keystore. The output lists **SHA1 Fingerprint**. Add it to Key A (1.4). Repeat for the `production` profile when you build it. If you have no credentials yet, run one EAS build first; EAS generates the keystore.

### 1.6 Put the keys where the code expects them (after code)

**Server key (Supabase):**
```bash
cd backend
npx supabase secrets set GOOGLE_SERVER_API_KEY=PASTE_KEY_B --project-ref YOUR_PROJECT_REF
```
For the local stack, add `GOOGLE_SERVER_API_KEY=...` to `backend/supabase/.env.local` (already git-ignored; confirm with `git check-ignore backend/supabase/.env.local`), then run `npx supabase functions serve api --env-file supabase/.env.local`.

**Client key (EAS):** the existing code reads `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`, and the new `app.config.js` (Part 3) reuses it for the Android manifest.
```bash
cd client-app
eas env:create --environment preview    --name EXPO_PUBLIC_GOOGLE_MAPS_API_KEY --value PASTE_KEY_A --visibility plaintext
eas env:create --environment production --name EXPO_PUBLIC_GOOGLE_MAPS_API_KEY --value PASTE_KEY_A --visibility plaintext
eas env:create --environment development --name EXPO_PUBLIC_GOOGLE_MAPS_API_KEY --value PASTE_KEY_A --visibility plaintext
```
`EXPO_PUBLIC_*` values are embedded in the app, which is why Key A is restricted by package and SHA-1. For local dev, also add the line to `client-app/.env.local`.

### 1.7 Deploy and rebuild (after code)

```bash
cd backend
npx supabase db push --project-ref YOUR_PROJECT_REF        # applies the technician_locations migration (Phase 5)
npx supabase functions deploy api --project-ref YOUR_PROJECT_REF

cd ../client-app
npx eas-cli build -p android --profile preview             # NEW native build: react-native-maps is a native module
```
- A normal JS update (`eas update`) is **not** enough: adding `react-native-maps` and the manifest key changes native code, so rebuild and reinstall the APK.
- Expo Go does not use your key. Test the map in the preview/development build.
- For the technician app, also rebuild: `cd erp-app && npx eas-cli build -p android --profile preview` (new native modules for background location).

### 1.8 Play Store follow-ups (when you publish)

1. After your first Play upload, **Play Console → Setup → App signing** shows the **app signing key SHA-1**. Add that SHA-1 to Key A (1.4), or maps will be blank in the Play-installed app. This is the most common release-day map failure.
2. The ERP app uses background location. Play requires a **Permissions declaration** and a prominent in-app disclosure for background location. Prepare a short screen recording of the technician flow. **(confirm current Play policy)**
3. Update the Play **Data safety** form: precise location is collected from technicians and shared with customers during an active job only.

### 1.9 Smoke test checklist (after deploy)

1. Open the customer app → book a service → Location → type "Ntinda". You should see live suggestions (not just the bundled ones).
2. Tap one → the street, area and pin fill in. In the Google Cloud console → APIs & Services → Metrics, a Places request should appear.
3. Complete a test booking, assign it to a test technician, set it to **On the way** in the ERP app on a real phone. The customer app's **Track** screen should show a real map with the technician marker moving.
4. In the console, confirm the request counts are small and below your quotas.
5. Rotate/lock down: if either key ever appeared in a chat, screenshot or commit, **delete and recreate it** (Credentials → key → Delete) and update 1.6.

---

## 2. Phase 1 — Architecture

```
Customer app (client-app)                      Supabase Edge Function `api`                 Google
─────────────────────────                      ────────────────────────────                 ──────
AddressSearch ─ keystrokes ─► POST /places/autocomplete ──(server key, field mask)──► Places API (New)
   │  (session token)                                                                      Autocomplete
   └─ tap suggestion ───────► GET  /places/:placeId?session= ──────────────────────────► Place Details
                                     (returns lat, lng, street, area; you save to `addresses`)

Technician app (erp-app)
────────────────────────
status → on_the_way ─► start background updates ─► POST /technician/location ─► upsert technician_locations
                                                                                    (1 row per technician)

Customer app Track screen
─────────────────────────
useLiveTracking ── GET /bookings/:id/tracking (10 s) ─► reads booking + technician_locations
TrackingMap (react-native-maps, Google provider on Android) ◄── cleaner lat/lng, destination, routePolyline?
                                                                Phase 6: Routes API (cached 60 s) → polyline + ETA
```

Design rules:
1. **Places is proxied through the server.** The server key never ships in the app, the app cannot call Google directly, and the server can rate-limit, cap and cache.
2. **The Maps SDK key is the only Google key in the app**, restricted to your package + SHA-1 and to Maps SDK for Android.
3. **Everything falls back.** No key, a Google error, or a rate limit → the existing fixture search and the schematic map keep working. Nothing becomes a hard dependency.
4. **Coordinates are stored once** with the address (`addresses.latitude/longitude`). Never re-geocode a saved address.
5. **Customers never read technician locations directly.** They read only through `GET /bookings/:id/tracking`, which checks ownership and booking status.

---

## 3. Phase 2 — Places Autocomplete (server)

Add to `backend/supabase/functions/api/index.ts`. Insert the helpers near the other helpers (after `session`/`fail`, ~L99) and the routes before `/bookings` routes (or at the end, before the `Deno.serve` line).

### 3.1 Env and helpers

```ts
const GOOGLE_SERVER_KEY = Deno.env.get('GOOGLE_SERVER_API_KEY') ?? '';

// Best-effort per-user limiter. It lives in one isolate's memory, so it slows
// abuse but is not a hard guarantee; the Google daily quota is the hard stop.
const placeHits = new Map<string, number[]>();
function placesRateLimited(userId: string, perMinute = 40): boolean {
  const now = Date.now();
  const recent = (placeHits.get(userId) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  placeHits.set(userId, recent);
  return recent.length > perMinute;
}

// Kampala centre, 50 km bias. Autocomplete results favour this area but are not limited to it.
const KAMPALA = { latitude: 0.3476, longitude: 32.5825 };
```

### 3.2 `POST /places/autocomplete`

```ts
app.post('/places/autocomplete', async (c) => {
  const { userId } = await session(c);
  if (!GOOGLE_SERVER_KEY) return fail(c, 503, 'places_unavailable', 'Address search is not configured.');
  if (placesRateLimited(userId)) return fail(c, 429, 'rate_limited', 'Too many searches. Try again shortly.');

  const body = (await c.req.json().catch(() => ({}))) as { input?: unknown; sessionToken?: unknown };
  const input = typeof body.input === 'string' ? body.input.trim().slice(0, 120) : '';
  const sessionToken = typeof body.sessionToken === 'string' ? body.sessionToken.slice(0, 64) : '';
  if (input.length < 3) return c.json({ suggestions: [] });
  if (!sessionToken) return fail(c, 400, 'bad_request', 'A session token is required.');

  const response = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': GOOGLE_SERVER_KEY,
      // Only the fields we use keep the response small.
      'X-Goog-FieldMask':
        'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat',
    },
    body: JSON.stringify({
      input,
      sessionToken,
      languageCode: 'en',
      includedRegionCodes: ['ug'],
      locationBias: { circle: { center: KAMPALA, radius: 50000 } },
    }),
  });
  if (!response.ok) {
    console.error('[places] autocomplete failed', response.status, await response.text());
    return fail(c, 502, 'places_failed', 'Address search is unavailable right now.');
  }
  const data = (await response.json()) as {
    suggestions?: {
      placePrediction?: {
        placeId: string;
        structuredFormat?: {
          mainText?: { text?: string };
          secondaryText?: { text?: string };
        };
      };
    }[];
  };
  const suggestions = (data.suggestions ?? [])
    .map((item) => item.placePrediction)
    .filter((p): p is NonNullable<typeof p> => Boolean(p?.placeId))
    .slice(0, 6)
    .map((p) => ({
      placeId: p.placeId,
      name: p.structuredFormat?.mainText?.text ?? '',
      address: p.structuredFormat?.secondaryText?.text ?? '',
    }));
  return c.json({ suggestions });
});
```

### 3.3 `GET /places/:placeId`

```ts
app.get('/places/:placeId', async (c) => {
  const { userId } = await session(c);
  if (!GOOGLE_SERVER_KEY) return fail(c, 503, 'places_unavailable', 'Address search is not configured.');
  if (placesRateLimited(userId, 20)) return fail(c, 429, 'rate_limited', 'Too many requests.');

  const placeId = c.req.param('placeId');
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(placeId)) return fail(c, 400, 'bad_request', 'Invalid place.');
  const sessionToken = (c.req.query('session') ?? '').slice(0, 64);

  const url = new URL(`https://places.googleapis.com/v1/places/${placeId}`);
  if (sessionToken) url.searchParams.set('sessionToken', sessionToken);

  const response = await fetch(url, {
    headers: {
      'X-Goog-Api-Key': GOOGLE_SERVER_KEY,
      // Essentials-tier fields only. Avoid displayName/photos/reviews: they move the
      // call to a more expensive tier. (confirm current field tiers on Google's pricing page)
      'X-Goog-FieldMask': 'id,formattedAddress,location,addressComponents',
    },
  });
  if (!response.ok) {
    console.error('[places] details failed', response.status, await response.text());
    return fail(c, 502, 'places_failed', 'Could not load that place.');
  }
  const place = (await response.json()) as {
    id: string;
    formattedAddress?: string;
    location?: { latitude: number; longitude: number };
    addressComponents?: { longText?: string; types?: string[] }[];
  };
  if (!place.location) return fail(c, 404, 'not_found', 'That place has no location.');

  const part = (...types: string[]) =>
    place.addressComponents?.find((a) => types.some((t) => a.types?.includes(t)))?.longText;

  return c.json({
    place: {
      placeId: place.id,
      formattedAddress: place.formattedAddress ?? '',
      street: [part('street_number'), part('route')].filter(Boolean).join(' '),
      area: part('sublocality_level_1', 'sublocality', 'neighborhood') ?? part('locality') ?? '',
      lat: place.location.latitude,
      lng: place.location.longitude,
    },
  });
});
```

### 3.4 Small related server fix: moved pins on reused addresses

In `POST /bookings` (L1156–1175) an existing address with the same `line1` + `area` is reused, so a customer who drags the pin keeps the **old** coordinates. After `resolvedAddressId = reusable.id;` add:

```ts
if (typeof location.lat === 'number' && typeof location.lng === 'number') {
  await admin
    .from('addresses')
    .update({ latitude: location.lat, longitude: location.lng })
    .eq('id', reusable.id)
    .eq('customer_id', profile.id);
}
```

### 3.5 Contract tests (`backend/tests/api-contract.test.mjs`)

- `POST /places/autocomplete` without a token → 401.
- With a token and `GOOGLE_SERVER_API_KEY` unset → 503 `places_unavailable`.
- Input shorter than 3 characters → `{ suggestions: [] }` with **no** call to Google.
- 41st request in a minute → 429.
- `GET /places/not valid!` → 400.

---

## 4. Phase 3 — Places Autocomplete (client)

### 4.1 `client-app/src/lib/api/places.ts` (new)

```ts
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

export async function autocompletePlaces(
  input: string,
  sessionToken: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  if (!hasApiBaseUrl) return [];
  const data = await apiRequest<{ suggestions: PlaceSuggestion[] }>('/places/autocomplete', {
    method: 'POST',
    body: { input, sessionToken },
    timeoutMs: 8000,
  });
  void signal; // apiRequest has no abort hook; the hook ignores stale results instead.
  return data.suggestions ?? [];
}

export async function resolvePlace(placeId: string, sessionToken: string): Promise<ResolvedPlace> {
  const data = await apiRequest<{ place: ResolvedPlace }>(
    `/places/${encodeURIComponent(placeId)}?session=${encodeURIComponent(sessionToken)}`,
    { method: 'GET', timeoutMs: 8000 },
  );
  return data.place;
}
```
Confirm the exact `apiRequest` signature in `src/lib/api/client.ts` (it takes a path and `RequestOptions` as shown in the file header) and that it returns parsed JSON.

### 4.2 `client-app/src/hooks/use-place-search.ts` (replace)

Keep the fixture search as the fallback and for offline use. Generate one **session token** when the customer starts typing and reuse it until they pick a result, then start a new one. Without it each keystroke is billed separately.

```ts
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';

import { searchLocationFixtures, type FixturePlace } from '@/config/location-fixtures';
import { autocompletePlaces, resolvePlace } from '@/lib/api/places';

const MIN_CHARS = 3;
const DEBOUNCE_MS = 350;

/** Suggestion row. Fixture rows already carry coordinates; Google rows get them on pick. */
export type PlaceRow = FixturePlace & { placeId?: string };

export function usePlaceSearch(query: string) {
  const trimmed = query.trim();
  const [debounced, setDebounced] = useState('');
  const [result, setResult] = useState<{ query: string; rows: PlaceRow[]; error: string | null } | null>(null);
  const token = useRef<string>(Crypto.randomUUID());

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(trimmed), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trimmed]);

  useEffect(() => {
    if (debounced.length < MIN_CHARS) return;
    let cancelled = false;
    (async () => {
      let rows: PlaceRow[] = [];
      let error: string | null = null;
      try {
        const remote = await autocompletePlaces(debounced, token.current);
        rows = remote.map((s) => ({
          id: `g:${s.placeId}`,
          placeId: s.placeId,
          name: s.name,
          street: s.name,
          address: s.address,
          area: '',
          lat: Number.NaN,
          lng: Number.NaN,
        }));
      } catch {
        error = null; // fall back silently to the bundled places
      }
      if (rows.length === 0) rows = (await Promise.resolve(searchLocationFixtures(debounced))) as PlaceRow[];
      if (!cancelled) setResult({ query: debounced, rows, error });
    })();
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  /** Turn a Google row into a full place (adds one Place Details call), then start a new session. */
  const resolve = useCallback(async (row: PlaceRow): Promise<FixturePlace> => {
    if (!row.placeId) return row;
    const sessionToken = token.current;
    token.current = Crypto.randomUUID();
    const place = await resolvePlace(row.placeId, sessionToken);
    return {
      ...row,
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
    error: current?.error ?? null,
    showResults: trimmed.length >= MIN_CHARS,
    resolve,
  };
}
```

### 4.3 `address-search.tsx` changes

- Destructure `resolve` from `usePlaceSearch(query)`.
- Make `handlePick` async: show a small busy state, call `resolve(place)`, then `onPick(resolved)`.
- On failure show the existing `errorText` style: "Could not load that place. Use the address as entered."
- Change `results.map((place) => …)` to pass `PlaceRow` (the type is a superset of `FixturePlace`, so `onPick` stays compatible).

```ts
const [resolving, setResolving] = useState(false);

const handlePick = async (place: PlaceRow) => {
  selectionHaptic();
  setResolving(true);
  try {
    const resolved = await resolve(place);
    setPicked(resolved.name);
    setQuery('');
    onPick(resolved);
  } catch {
    setLocalError('Could not load that place. Use the address as entered.');
  } finally {
    setResolving(false);
  }
};
```
Also update the empty-state text ("No saved place matches…") to "No match. Use the address as entered, or the fields below."

### 4.4 `location.tsx` — no logic change needed

`pickPlace` already reads `place.lat/lng/street/area`. One detail: it sets `addressId: place.id`. For Google rows that is `g:<placeId>`, which the server ignores because it is not a UUID (verified at `index.ts` L1143), so it is safe.

### 4.5 Client tests

- `use-place-search`: with `autocompletePlaces` mocked to return rows → rows appear after 350 ms; mocked to throw → fixture rows appear; query under 3 chars → no request; session token is the same across keystrokes and changes after `resolve`.
- `address-search`: picking a Google row calls `resolve` once and `onPick` with finite `lat/lng`.

---

## 5. Phase 4 — Maps SDK in the client

### 5.1 Install

```bash
cd client-app
npx expo install react-native-maps
```
Use `expo install` so the version matches SDK 58.

### 5.2 `client-app/app.config.js` (new; wraps `app.json`)

```js
// Adds the Android Google Maps key from the environment without committing it.
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    config: {
      ...(config.android?.config ?? {}),
      googleMaps: { apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '' },
    },
  },
});
```
- iOS stays on Apple Maps: the existing code only sets `PROVIDER_GOOGLE` on Android, so no iOS key is needed.
- Keep `app.json` as is; Expo passes it in as `config`.

### 5.3 Pin-confirm map on the address screen (new component)

`client-app/src/components/booking/location-pin-map.tsx` — a 160-high preview with a draggable pin, shown after an address is picked (matches the "map preview 160 high, draggable pin" note in `Gabfix_App_Ui_2.md`). Hidden when the native map is unavailable.

```tsx
import { Platform, StyleSheet, View } from 'react-native';

import { colors, radius } from '@/theme';
import { hasNativeTrackingMap } from '@/components/booking/tracking-map';

type Props = {
  lat: number;
  lng: number;
  onPinChange: (point: { lat: number; lng: number }) => void;
};

type Maps = {
  default?: React.ComponentType<Record<string, unknown>>;
  Marker?: React.ComponentType<Record<string, unknown>>;
  PROVIDER_GOOGLE?: unknown;
};

export function LocationPinMap({ lat, lng, onPinChange }: Props) {
  if (!hasNativeTrackingMap()) return null; // same gate: package installed + key present
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const maps = require('react-native-maps') as Maps;
  const MapView = maps.default;
  const Marker = maps.Marker;
  if (!MapView || !Marker) return null;

  return (
    <View style={styles.wrap} accessibilityLabel="Map preview. Drag the pin to adjust your location.">
      <MapView
        style={StyleSheet.absoluteFill}
        region={{ latitude: lat, longitude: lng, latitudeDelta: 0.006, longitudeDelta: 0.006 }}
        provider={Platform.OS === 'android' ? maps.PROVIDER_GOOGLE : undefined}
        scrollEnabled={false}
        zoomEnabled={false}
        pitchEnabled={false}
        rotateEnabled={false}>
        <Marker
          draggable
          coordinate={{ latitude: lat, longitude: lng }}
          onDragEnd={(event: { nativeEvent: { coordinate: { latitude: number; longitude: number } } }) =>
            onPinChange({
              lat: event.nativeEvent.coordinate.latitude,
              lng: event.nativeEvent.coordinate.longitude,
            })
          }
        />
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { height: 160, borderRadius: radius.card, overflow: 'hidden', backgroundColor: colors.green50 },
});
```
Note: `scrollEnabled={false}` keeps the preview from fighting the page scroll; the customer adjusts by dragging the pin (a pin dragged beyond the 0.006° window is rare; if it becomes a problem, add a "Move pin" button that opens a full-screen map).

Wire it in `location.tsx`, directly under `<AddressSearch … />` (~L291):

```tsx
{form.lat != null && form.lng != null ? (
  <LocationPinMap
    lat={form.lat}
    lng={form.lng}
    onPinChange={({ lat, lng }) => update({ lat, lng })}
  />
) : null}
```
`update` already persists into the draft, and `POST /bookings` already stores the coordinates (plus the §3.4 fix for reused addresses).

### 5.4 Tests / checks

- `npx tsc --noEmit`, `npx expo lint` in `client-app`.
- Without the key: the pin map renders nothing and the booking flow is unchanged.
- On a preview APK with the key: map shows, pin drags, `Review` shows the same coordinates.

---

## 6. Phase 5 — Technician tracking (backend + ERP sender + customer app)

This phase builds what the existing Live Tracking Addendum plans (`client-app/Implementation Phase 2 - Live Tracking Addendum.md`).

### 6.1 Migration `backend/supabase/migrations/20261128120000_technician_locations.sql`

```sql
-- One row per technician, overwritten on every ping. No history is kept.
create table public.technician_locations (
  technician_id uuid primary key references public.technician_profiles (user_id) on delete cascade,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy_m real,
  heading real,
  speed_mps real,
  captured_at timestamptz not null,
  received_at timestamptz not null default now(),
  -- Phase 6 (optional route cache)
  route_polyline text,
  route_eta_seconds integer,
  route_updated_at timestamptz
);

create index technician_locations_booking on public.technician_locations (booking_id);

alter table public.technician_locations enable row level security;
-- No customer or technician policies on purpose: writes and reads go through the
-- API with the service role after it checks ownership/assignment. Desk can read.
create policy technician_locations_desk_read on public.technician_locations
  for select using (public.is_desk());

-- Stop sharing the moment a job ends.
create or replace function public.clear_technician_location()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status in ('completed', 'cancelled') and old.status is distinct from new.status then
    delete from public.technician_locations where booking_id = new.id;
  end if;
  return new;
end;
$$;

create trigger bookings_clear_technician_location
  after update of status on public.bookings
  for each row execute function public.clear_technician_location();
```
Add `technician_locations` to the realtime publication **only if** you later move from polling to Realtime (not needed now).

### 6.2 `POST /technician/location` (add to `index.ts`)

```ts
const TRACKING_STATUSES = ['on_the_way', 'in_progress'];

app.post('/technician/location', async (c) => {
  const { profile } = await session(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const bookingId = typeof body.bookingId === 'string' ? body.bookingId : '';
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  const capturedAt = new Date(typeof body.capturedAt === 'string' ? body.capturedAt : Date.now());
  if (!bookingId || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return fail(c, 400, 'bad_request', 'A booking and valid coordinates are required.');
  }
  if (Number.isNaN(capturedAt.getTime()) || capturedAt.getTime() > Date.now() + 60_000) {
    return fail(c, 400, 'bad_request', 'Invalid capture time.');
  }

  // Must be assigned to this booking and the booking must be in a trackable state.
  const { data: assignment } = await admin
    .from('job_assignments')
    .select('id, bookings!inner(status)')
    .eq('booking_id', bookingId)
    .eq('technician_id', profile.id)
    .neq('status', 'removed')
    .maybeSingle();
  const status = (assignment as { bookings?: { status?: string } } | null)?.bookings?.status;
  if (!assignment || !status || !TRACKING_STATUSES.includes(status)) {
    return fail(c, 403, 'not_allowed', 'Location sharing is not active for this job.');
  }

  // Database-backed rate limit: at most one ping every 4 s per technician.
  const { data: existing } = await admin
    .from('technician_locations')
    .select('received_at, captured_at')
    .eq('technician_id', profile.id)
    .maybeSingle();
  if (existing) {
    if (Date.now() - new Date(existing.received_at).getTime() < 4000) return c.json({ ok: true, skipped: 'rate' });
    if (capturedAt.getTime() < new Date(existing.captured_at).getTime()) return c.json({ ok: true, skipped: 'stale' });
  }

  const { error } = await admin.from('technician_locations').upsert({
    technician_id: profile.id,
    booking_id: bookingId,
    lat,
    lng,
    accuracy_m: Number.isFinite(Number(body.accuracy)) ? Number(body.accuracy) : null,
    heading: Number.isFinite(Number(body.heading)) ? Number(body.heading) : null,
    speed_mps: Number.isFinite(Number(body.speed)) ? Number(body.speed) : null,
    captured_at: capturedAt.toISOString(),
    received_at: new Date().toISOString(),
  });
  if (error) throw new HTTPException(500, { message: error.message, cause: 'location_write' });
  return c.json({ ok: true });
});
```
Check `technician_id` references `technician_profiles.user_id` in the schema (it does for `technician_availability`); if `profile.id` is not the same value as `user_id`, map accordingly.

### 6.3 `GET /bookings/:id/tracking` (add to `index.ts`)

```ts
const haversineKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

app.get('/bookings/:id/tracking', async (c) => {
  const { db } = await session(c);
  // RLS: a customer only sees their own booking; desk sees all.
  const { data: booking, error } = await db
    .from('bookings')
    .select('id, status, addresses(latitude, longitude, line1, area), job_assignments(technician_id, status, technician_profiles(display_name))')
    .eq('id', c.req.param('id'))
    .maybeSingle();
  if (error) throw new HTTPException(500, { message: error.message, cause: 'tracking_read' });
  if (!booking) return fail(c, 404, 'not_found', 'That booking was not found.');

  const status = booking.status as string;
  const destRow = booking.addresses as { latitude: number | null; longitude: number | null; line1: string; area: string | null } | null;
  const destination =
    destRow?.latitude != null && destRow?.longitude != null
      ? { lat: destRow.latitude, lng: destRow.longitude, label: destRow.area ?? destRow.line1 }
      : undefined;

  const payload: Record<string, unknown> = { status, destination, updatedAt: new Date().toISOString() };

  // Coordinates are shared only while the job is trackable.
  if (TRACKING_STATUSES.includes(status)) {
    const lead = (booking.job_assignments as { technician_id: string; status: string; technician_profiles?: { display_name?: string } }[] | null)
      ?.find((row) => row.status !== 'removed');
    if (lead) {
      const { data: loc } = await admin
        .from('technician_locations')
        .select('lat, lng, captured_at, route_polyline, route_eta_seconds')
        .eq('technician_id', lead.technician_id)
        .eq('booking_id', booking.id)
        .maybeSingle();
      const name = lead.technician_profiles?.display_name;
      const initials = name?.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
      if (loc) {
        payload.cleaner = { id: lead.technician_id, name, initials, lat: loc.lat, lng: loc.lng };
        payload.updatedAt = loc.captured_at;
        if (loc.route_polyline) payload.routePolyline = loc.route_polyline;
        if (status === 'on_the_way' && destination) {
          const minutes =
            loc.route_eta_seconds != null
              ? Math.round(loc.route_eta_seconds / 60)
              : Math.max(1, Math.round((haversineKm({ lat: loc.lat, lng: loc.lng }, destination) * 1.4) / 25 * 60));
          payload.etaMinutes = minutes;
        }
      } else {
        payload.cleaner = { id: lead.technician_id, name, initials };
      }
    }
  }
  return c.json(payload);
});
```
Straight-line distance × 1.4 at 25 km/h is a rough ETA used until Phase 6 supplies a road ETA. The client already formats `etaMinutes` ("Arriving in 12 min") in `lib/tracking.ts`.

Contract tests: customer A cannot read customer B's booking tracking (404); a `confirmed` booking returns no `cleaner.lat/lng`; `on_the_way` with a stored location returns them; after the booking is set to `completed` the `technician_locations` row is gone.

### 6.4 ERP app: the location sender

Install (ERP):
```bash
cd erp-app
npx expo install expo-location expo-task-manager @react-native-async-storage/async-storage
```
`erp-app/app.json` plugin entry:
```json
["expo-location", {
  "locationAlwaysAndWhenInUsePermission": "Gabfix shares your live location with the customer only while you are on a job.",
  "locationWhenInUsePermission": "Gabfix shares your live location with the customer only while you are on a job.",
  "isAndroidBackgroundLocationEnabled": true,
  "isAndroidForegroundServiceEnabled": true
}]
```
Add Android permissions if not generated: `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION` **(confirm required set for your target Android version)**.

`erp-app/src/lib/location-sharing.ts` (new). The task must be defined at module load, so import this file once from `src/app/_layout.tsx` (`import '@/lib/location-sharing';` or the project's alias).

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { env } from '@/lib/env';
import { supabase } from '@/lib/supabase';

const TASK = 'gabfix-share-location';
const BOOKING_KEY = 'gabfix.sharingBookingId';

TaskManager.defineTask(TASK, async ({ data, error }) => {
  if (error) return;
  const bookingId = await AsyncStorage.getItem(BOOKING_KEY);
  const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations;
  const latest = locations?.[locations.length - 1];
  if (!bookingId || !latest) return;
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) return;
  try {
    await fetch(`${env.supabaseUrl}/functions/v1/api/technician/location`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId,
        lat: latest.coords.latitude,
        lng: latest.coords.longitude,
        accuracy: latest.coords.accuracy,
        heading: latest.coords.heading,
        speed: latest.coords.speed,
        capturedAt: new Date(latest.timestamp).toISOString(),
      }),
    });
  } catch {
    // Location pings are disposable: drop on failure, the next one replaces it.
  }
});

export async function startLocationSharing(bookingId: string): Promise<boolean> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) return false;
  const background = await Location.requestBackgroundPermissionsAsync();
  if (!background.granted) return false;
  await AsyncStorage.setItem(BOOKING_KEY, bookingId);
  if (await Location.hasStartedLocationUpdatesAsync(TASK)) return true;
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 10_000,
    distanceInterval: 25,
    pausesUpdatesAutomatically: false,
    foregroundService: {
      notificationTitle: 'Sharing your location',
      notificationBody: 'Your customer can see you are on the way. Sharing stops when the job ends.',
    },
  });
  return true;
}

export async function stopLocationSharing(): Promise<void> {
  await AsyncStorage.removeItem(BOOKING_KEY);
  if (await Location.hasStartedLocationUpdatesAsync(TASK)) {
    await Location.stopLocationUpdatesAsync(TASK);
  }
}
```

Hook into the job screen `erp-app/src/app/(app)/jobs/[id].tsx` (it already computes `canTravel`, `canComplete`):
- When the technician taps the button that sets **on_the_way**: after the status change succeeds, `await startLocationSharing(booking.id)`. If it returns `false`, show: "Location permission is needed so your customer can follow your trip" and let the job continue.
- When the status becomes **completed** (or the job is cancelled/removed): `await stopLocationSharing()`.
- Show a persistent "Location sharing ON" banner with a **Stop sharing** button while active.
- Also call `stopLocationSharing()` on sign-out.

Privacy rules (from the addendum): share only during `on_the_way`/`in_progress`; store only the latest point; delete on completion (done by the trigger in 6.1).

### 6.5 Customer app: enable the real tracking map

The polling hook, payload types and map component exist. After 6.3 is deployed and the key is set:

1. `src/lib/tracking.ts` — add `routePolyline?: string` to `LiveTrackingPayload` and `ResolvedTracking`, and pass it through in `resolveTracking` (next to `destination` at ~L324–334).
2. `src/components/booking/tracking-map.tsx` — in `NativeTrackingMap`:
   - Replace the two-point straight `route` with the decoded polyline when `props.routePolyline` exists, otherwise keep the straight line.
   - Keep the camera in view:
     ```tsx
     const mapRef = useRef<any>(null);
     useEffect(() => {
       if (cleanerCoord && destinationCoord) {
         mapRef.current?.fitToCoordinates(
           [
             { latitude: cleanerCoord.lat, longitude: cleanerCoord.lng },
             { latitude: destinationCoord.lat, longitude: destinationCoord.lng },
           ],
           { edgePadding: { top: 60, right: 60, bottom: 60, left: 60 }, animated: true },
         );
       }
     }, [cleanerCoord?.lat, cleanerCoord?.lng, destinationCoord?.lat, destinationCoord?.lng]);
     ```
     and pass `ref={mapRef}` to `MapView`.
   - Stale position (Addendum M4): if `updatedAt` is older than 60 s show "Last seen n min ago" and dim the marker; older than 5 min show "Location unavailable" and keep the ETA text.
3. `src/app/booking/[id]/track.tsx` already passes `cleanerLocation` and `destinationLocation`; add `routePolyline={tracking.routePolyline}` and `updatedAt`.
4. Add a small polyline decoder (`src/lib/polyline.ts`):
   ```ts
   export function decodePolyline(encoded: string): { latitude: number; longitude: number }[] {
     const points: { latitude: number; longitude: number }[] = [];
     let index = 0, lat = 0, lng = 0;
     while (index < encoded.length) {
       for (const axis of ['lat', 'lng'] as const) {
         let result = 0, shift = 0, byte: number;
         do {
           byte = encoded.charCodeAt(index++) - 63;
           result |= (byte & 0x1f) << shift;
           shift += 5;
         } while (byte >= 0x20);
         const delta = result & 1 ? ~(result >> 1) : result >> 1;
         if (axis === 'lat') lat += delta; else lng += delta;
       }
       points.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
     }
     return points;
   }
   ```
   Unit-test it with a known encoded string from Google's polyline documentation.

---

## 7. Phase 6 (optional) — Road route and real ETA (Routes API)

Skip until Phases 2–5 work. It adds a road-following line and a real ETA, and it is the only part with ongoing per-booking cost.

In `GET /bookings/:id/tracking` (or a helper it calls), when status is `on_the_way`, a location exists, and `route_updated_at` is older than 60 s **or** the technician moved more than 500 m since the last route:

```ts
const routeRes = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Goog-Api-Key': GOOGLE_SERVER_KEY,
    'X-Goog-FieldMask': 'routes.duration,routes.polyline.encodedPolyline',
  },
  body: JSON.stringify({
    origin: { location: { latLng: { latitude: loc.lat, longitude: loc.lng } } },
    destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_UNAWARE', // cheaper tier (confirm current SKU tiers)
  }),
});
```
Store `routes[0].polyline.encodedPolyline` in `route_polyline`, parse `routes[0].duration` (a string like `"754s"`) into `route_eta_seconds`, set `route_updated_at = now()`, and reuse the cached values for every poll in between. At most one Routes call per minute per active job, and none for jobs not `on_the_way`. Technicians commonly use motorbikes (boda-bodas) in Kampala; if that is how your team travels, consider `travelMode: 'TWO_WHEELER'` **(confirm availability and coverage for Uganda)**.

Set the daily Routes quota (1.2) before enabling this.

---

## 8. Rollout order and rollback

| Step | Ship | Customer-visible change | Rollback |
|---|---|---|---|
| 1 | Part 1.1–1.4, server key set, Phase 2 + 3 | Real address suggestions | Unset `GOOGLE_SERVER_API_KEY`: the API returns 503 and the app falls back to bundled places |
| 2 | Phase 4 (Maps SDK, pin map) | Draggable pin preview on the address screen | Remove `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` from the build env: map components return null |
| 3 | Phase 5 backend + ERP sender | Live technician position on Track | Stop the ERP sender (`stopLocationSharing`); the customer screen falls back to the schematic map and the time-based estimate |
| 4 | Phase 6 | Road route and real ETA | Remove the Routes API from Key B or set its quota to 0 |

---

## 9. Cost guardrails (summary)

- Autocomplete: session token on every search; minimum 3 characters; 350 ms debounce; at most 6 suggestions; one Place Details call per pick; Essentials-tier field mask only.
- Never geocode a saved address again; coordinates live in `addresses`.
- Maps SDK on mobile is a no-cost product on Google's price list **(confirm current list)**.
- Routes only while `on_the_way`, cached 60 s.
- Budget alert + per-API daily quotas (Part 1.2) are the hard stops.
- Weekly during launch: **APIs & Services → Metrics** and **Billing → Reports**.

---

## 10. Master checklist

**You (Part 1)**
- [ ] 1.1 Project + billing + backup owner
- [ ] 1.2 Budget alert and per-API daily quotas
- [ ] 1.3 Enable Maps SDK for Android, Places API (New), Routes API
- [ ] 1.4 Create Key A (Android, restricted) and Key B (server, restricted)
- [ ] 1.5 Get SHA-1 fingerprints from EAS and add to Key A
- [ ] 1.6 `supabase secrets set GOOGLE_SERVER_API_KEY` and `eas env:create EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`
- [ ] 1.7 `db push`, `functions deploy api`, new EAS builds (client and ERP)
- [ ] 1.8 Add Play App Signing SHA-1 to Key A; Play background-location declaration; Data safety form
- [ ] 1.9 Smoke test with a real phone

**Code**
- [x] Phase 2: `POST /places/autocomplete`, `GET /places/:placeId`, §3.4 reused-address fix, contract tests
- [x] Phase 3: `lib/api/places.ts`, new `use-place-search`, `address-search` resolve flow, tests (API shapes and the fallback only; a hook render test needs a renderer that is not installed)
- [ ] Phase 4: `react-native-maps`, `app.config.js`, `LocationPinMap`, wired into `location.tsx`
- [ ] Phase 5: migration, `POST /technician/location`, `GET /bookings/:id/tracking`, ERP sender + job screen hooks, client `routePolyline` + camera + stale states, tests
- [ ] Phase 6 (optional): Routes API with 60 s cache

## 11. Open items to confirm

- Exact Places API (New) field tiers and SKU names on Google's current pricing page (§3.3, §9).
- Android permissions required for foreground-service location on your target API level (§6.4).
- Whether `technician_locations.technician_id` should reference `profiles.id` or `technician_profiles.user_id` in your schema (§6.2).
- `apiRequest` signature and abort support in `src/lib/api/client.ts` (§4.1).
- Whether technicians ride motorbikes, to choose the Routes `travelMode` (§7).
- Play Store background-location policy at the time you publish (§1.8).
