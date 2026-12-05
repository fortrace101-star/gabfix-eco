import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';

import { exchangeGoogleCode } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/client';
import { SUPABASE_URL } from '@/lib/config';
import { createCodeChallenge, createCodeVerifier } from '@/lib/pkce';
import { startSession } from '@/store/session';

WebBrowser.maybeCompleteAuthSession(); // web only; no effect on native

const PENDING_KEY = 'gabfix.google.pending';
const PENDING_TTL_MS = 10 * 60_000;
export const GOOGLE_CALLBACK_PATH = 'auth/google-callback';

export type GoogleResult =
  | { status: 'signed-in'; needsPhone: boolean }
  | { status: 'cancelled' };

export async function signInWithGoogle(): Promise<GoogleResult> {
  const redirectTo = Linking.createURL(GOOGLE_CALLBACK_PATH);
  if (__DEV__) console.log('[google] redirect URL to allow-list:', redirectTo);

  const verifier = createCodeVerifier();
  const challenge = await createCodeChallenge(verifier);
  await SecureStore.setItemAsync(
    PENDING_KEY,
    JSON.stringify({ verifier, startedAt: Date.now() })
  );

  const url =
    `${SUPABASE_URL}/auth/v1/authorize?provider=google` +
    `&redirect_to=${encodeURIComponent(redirectTo)}` +
    `&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=s256`;

  const result = await WebBrowser.openAuthSessionAsync(url, redirectTo);
  if (result.type === 'success' && result.url) return finishGoogleSignIn(result.url);
  return { status: 'cancelled' };
}

/** Idempotent: the first caller consumes the stored verifier, a second call is a no-op. */
export async function finishGoogleSignIn(callbackUrl: string): Promise<GoogleResult> {
  const { queryParams } = Linking.parse(callbackUrl);
  const error =
    queryParams?.error_description ?? queryParams?.error;
  if (error) throw new ApiError('Google sign-in was cancelled or not allowed.', 400, 'google_denied');

  const code = typeof queryParams?.code === 'string' ? queryParams.code : '';
  const raw = await SecureStore.getItemAsync(PENDING_KEY);
  await SecureStore.deleteItemAsync(PENDING_KEY);
  if (!code || !raw) return { status: 'cancelled' };

  const pending = JSON.parse(raw) as { verifier: string; startedAt: number };
  if (Date.now() - pending.startedAt > PENDING_TTL_MS) return { status: 'cancelled' };

  const session = await exchangeGoogleCode({ code, codeVerifier: pending.verifier });
  await startSession(session, { remember: true });
  return { status: 'signed-in', needsPhone: session.needsPhone === true };
}
