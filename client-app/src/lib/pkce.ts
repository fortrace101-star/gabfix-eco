import * as Crypto from 'expo-crypto';

const base64Url = (value: string) =>
  value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** 48 random bytes becomes a 64-character verifier (the allowed range is 43 to 128). */
export function createCodeVerifier(): string {
  const bytes = Crypto.getRandomBytes(48);
  return base64Url(
    btoa(String.fromCharCode(...bytes))
  );
}

export async function createCodeChallenge(verifier: string): Promise<string> {
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    verifier,
    { encoding: Crypto.CryptoEncoding.BASE64 }
  );
  return base64Url(digest);
}
