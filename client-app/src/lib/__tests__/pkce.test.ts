import { createCodeChallenge, createCodeVerifier } from '@/lib/pkce';

/**
 * Google sign-in crashed at bundle time because `pkce.ts` imported expo-crypto at module
 * scope, so a build without that native module took the login screen down with it. These
 * tests import the module and run the helpers through the Web Crypto fallback.
 */
describe('PKCE', () => {
  it('imports without a native crypto module and makes a 64-character verifier', () => {
    const verifier = createCodeVerifier();

    // 48 bytes base64url-encoded, unpadded: the RFC 7636 range is 43 to 128.
    expect(verifier).toHaveLength(64);
    expect(verifier).toMatch(/^[A-Za-z0-9\-_]+$/);
    expect(createCodeVerifier()).not.toBe(verifier);
  });

  it('matches the RFC 7636 S256 challenge for a known verifier', async () => {
    // Appendix B of RFC 7636.
    await expect(
      createCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    ).resolves.toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});
