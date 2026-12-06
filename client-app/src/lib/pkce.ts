import { getCrypto } from '@/lib/native-module';

/**
 * PKCE helpers for Google sign-in.
 *
 * `expo-crypto` must not be imported at module scope: an app built before the module was
 * added to the native project (or a cached bundle) throws `Cannot find native module
 * 'ExpoCrypto'` while the bundle is still evaluating, which took the login screen and
 * every route that imports it down with it. `getCrypto()` returns null instead, and the
 * standards-based Web Crypto API covers the platforms that have no native module.
 */

const base64Url = (value: string) =>
  value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const bytesToBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

const webCrypto = () => (typeof globalThis === 'object' ? globalThis.crypto : undefined);

/** 48 random bytes becomes a 64-character verifier (the allowed range is 43 to 128). */
export function createCodeVerifier(): string {
  const Crypto = getCrypto();
  if (Crypto) return base64Url(bytesToBase64(Crypto.getRandomBytes(48)));

  const bytes = new Uint8Array(48);
  if (!webCrypto()?.getRandomValues) {
    throw new Error('Secure random numbers are unavailable in this build.');
  }
  webCrypto()!.getRandomValues(bytes);
  return base64Url(bytesToBase64(bytes));
}

export async function createCodeChallenge(verifier: string): Promise<string> {
  const Crypto = getCrypto();
  if (Crypto) {
    const digest = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      verifier,
      { encoding: Crypto.CryptoEncoding.BASE64 }
    );
    return base64Url(digest);
  }

  const subtle = webCrypto()?.subtle;
  if (!subtle) {
    throw new Error('Google sign-in needs a newer build of the app.');
  }
  // The verifier is base64url ASCII, so one byte per character is already UTF-8.
  const input = Uint8Array.from(verifier, (character) => character.charCodeAt(0));
  const digest = await subtle.digest('SHA-256', input);
  return base64Url(bytesToBase64(new Uint8Array(digest)));
}
