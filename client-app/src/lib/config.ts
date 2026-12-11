import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Runtime configuration, kept in step with the technician (ERP) app's
 * `src/lib/env.ts` so both apps reach the backend the same way.
 *
 * `EXPO_PUBLIC_API_BASE_URL` names the Hono `api` function directly. As in the ERP
 * app, `EXPO_PUBLIC_SUPABASE_URL` is also accepted: the API lives under
 * `/functions/v1/api`, so the same `.env.local` works for both apps.
 *
 * Local development: `localhost`/`127.0.0.1` means "this device", so a phone, an
 * emulator or a browser opened from a LAN address cannot reach the stack through
 * it. A loopback URL is rewritten to the host the app was loaded from — the Metro
 * host on native, the page's host on web — keeping the port. Any non-loopback URL
 * (a hosted project) is left alone, and a release build has no dev host, so it is
 * untouched too.
 */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const configuredApi = (process.env.EXPO_PUBLIC_API_BASE_URL ?? '').replace(/\/+$/, '');
const supabaseUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');

const configured = configuredApi || (supabaseUrl ? `${supabaseUrl}/functions/v1/api` : '');

function resolveDevUrl(url: string) {
  const host =
    Platform.OS === 'web'
      ? typeof window !== 'undefined'
        ? window.location?.hostname
        : undefined
      : Constants.expoConfig?.hostUri?.split(':')[0];
  if (!host || LOOPBACK.has(host)) return url;
  return url.replace(/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/, `/${host}`);
}

export const API_BASE_URL = resolveDevUrl(configured);
export const hasApiBaseUrl = API_BASE_URL.length > 0;

export const SUPABASE_URL = resolveDevUrl(supabaseUrl);
export const hasSupabaseUrl = SUPABASE_URL.length > 0;

/**
 * Google sign-in client IDs (public values, safe to ship in the app). The app
 * runs the Supabase browser OAuth (PKCE) flow and exchanges the code at
 * `POST /auth/google/exchange`, which lets the backend create the Supabase
 * session; no Google secret and no Supabase key live in the client. The
 * matching secret is server-only: `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_SECRET`
 * belongs in the backend env / hosted Supabase Auth provider, never here.
 * `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` is accepted as a fallback name
 * for the web client ID (same value `config.toml` gives Supabase Auth).
 */
const googleWebClientId = (
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ??
  process.env.SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID ??
  ''
).trim();
const googleIosClientId = (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '').trim();
const googleAndroidClientId = (process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '').trim();

export const googleClientIds = {
  webClientId: googleWebClientId || undefined,
  iosClientId: googleIosClientId || undefined,
  androidClientId: googleAndroidClientId || undefined,
};

/** False until at least one Google client ID is configured for this build. */
export const hasGoogleSignIn = Boolean(
  googleWebClientId || googleIosClientId || googleAndroidClientId,
);

/**
 * Remote asset URLs (catalogue images) are absolute and built from the API's own
 * storage origin. In local development that origin is loopback, which a phone or
 * emulator cannot reach, so service photos silently fell back to the bundled art.
 * Rewrite a loopback host the same way the API base is rewritten; hosted URLs and
 * non-loopback URLs are returned untouched.
 */
export const resolveRemoteUrl = (url?: string | null): string | undefined => {
  const value = typeof url === 'string' ? url.trim() : '';
  return value ? resolveDevUrl(value) : undefined;
};
