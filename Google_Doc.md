# Google Sign-In for the Gabfix Customer App

Single source of truth for adding "Continue with Google" to the customer app (`client-app`, Expo / React Native). It combines the implementation plan, the console/backend/client work, security, policies, testing and rollout, and it reconciles the earlier native-setup notes in `google.md` with the chosen approach.

**Related documents:** `Auth.md` (staff access), `Auth_Google_Client.md` (this feature's working spec), `Auth_Security.md`. This file is the readable implementation document; `Auth_Google_Client.md` stays the detailed spec if the team wants to keep both.

---

## 1. Decision: which Google sign-in path

| Option | Verdict |
|---|---|
| **A. Browser OAuth (PKCE) through Supabase + Gabfix exchange endpoint** | **Chosen.** Works on Android, iOS and web, needs no native Google SDK, no `app.json` Google Sign-In plugin, no SHA-1 fingerprints, no new app packages, and keeps the app free of `supabase-js` and the existing session/refresh code. The API stays the single place that checks role and status. |
| B. Native Google Sign-In + `signInWithIdToken` | Deferred. Better Android UX (account sheet, no browser), but needs a dev/production build config plugin, Android and iOS OAuth clients, the SHA-1 of every signing key (including Play App Signing), and a backend route that calls `signInWithIdToken` then applies the same §7.2 checks. See Appendix A. |
| C. Add `supabase-js` to the app | Rejected. Duplicates the session store and refresh logic. |

**What this means for `google.md` Part 2:** that part describes installing `@react-native-google-signin/google-signin` and adding its plugin to `app.json`. That is the native path (Option B), not the path we are implementing now. If `google.md` stays in the repo, Part 2 should be marked as the deferred native path and cross-referenced to Appendix A, or condensed so `Auth_Google_Client.md` / this document is the active guide. Do not install that package as part of Option A.

---

## 2. At a glance

| | |
|---|---|
| **Who it is for** | Customers only. Staff never use Google (see §4, S2). |
| **Approach** | Supabase Auth hosts the Google OAuth flow with PKCE. The app opens the system browser, gets a one-time code back, and hands it to the **Gabfix API**, which exchanges it and returns a session in the same shape the app already uses. No new SDK in the app. |
| **New app packages** | None. `expo-web-browser`, `expo-crypto`, `expo-linking`, `expo-secure-store` are already installed. |
| **Backend work** | One migration (auth hook + helper), one new endpoint (`/auth/google/exchange`), two small endpoints to add a phone number, a config change. |
| **Console work** | Google Cloud (OAuth client + consent screen) and Supabase (enable provider, redirect URLs, auth hook). |
| **Biggest risks** | Account takeover through email linking (S1), staff bypassing 2FA through Google (S2), and an unverified phone number because SMS is not connected (S3). All three have fixes in this document. |
| **Do not skip** | §4 (security), §6 (Supabase setup), §7 (backend), §9 (Apple and policy requirements). |

---

## 3. Where the app is today

Facts found in the repository:

- The two Google buttons already exist (`SocialButton` with the Google "G") on `src/app/login.tsx` and `src/app/sign-up.tsx`, but they only show an alert: *"Google sign-in is connected with the auth API in a later phase."*
- The app does **not** use `supabase-js`. It calls the Gabfix `api` edge function (`EXPO_PUBLIC_API_BASE_URL`) and keeps its own session (`src/store/session.ts`, `src/lib/session-storage.ts`). Sessions are `{ accessToken, refreshToken, user: { id, name, phone?, email? } }`.
- `app.json` already declares `"scheme": "gabfix"` and the `expo-web-browser` plugin. Expo Router handles deep links.
- Customers are **phone-first**: `/auth/register` requires a phone, creates the Auth user with an email (the typed one, or `07XXXXXXXX@phone.gabfix.ug`), and a database trigger (`handle_new_user`) creates the `profiles` row, copying `full_name` and a valid `07…` phone from the user metadata.
- `profiles.phone` is **nullable** and unique, and must match `^07[0-9]{8}$` (rule D25).
- There is **no `PUT /me`** yet; the profile edit screen only changes the local copy.
- `src/store/login-activity.ts` already allows `method: 'google'`.
- Supabase config (`backend/supabase/config.toml`): `enable_manual_linking = false`, one allowed redirect URL (`https://gabfix-eco.vercel.app`), no Google provider block.
- Hosted project: `qdnlclphbnsddnixqnkv` (from `eas.json`).

---

## 4. How it will work

```
 App (client-app)                  System browser              Supabase Auth            Google
   |  1 create PKCE verifier+challenge                              |                       |
   |  2 open  /auth/v1/authorize?provider=google&redirect_to=gabfix://…&code_challenge=…
   |----------------------------> |------------------------------->|                       |
   |                              |        3 redirect to Google    |---------------------->|
   |                              |<------------------------------------ 4 user signs in + consents
   |                              |        5 Supabase callback: https://<ref>.supabase.co/auth/v1/callback
   |  6 browser returns to  gabfix://auth/google-callback?code=<one-time code>
   |<-----------------------------|                                |                       |
   |  7 POST /auth/google/exchange { code, codeVerifier }  -->  Gabfix API
   |                                                    8 POST /auth/v1/token?grant_type=pkce
   |                                                    9 checks (customer? active? safe to link?)
   |  10 { accessToken, refreshToken, user, needsPhone, hasPassword }  <--
   |  11 startSession(...) then add-phone screen if needsPhone, else the normal home flow
```

---

## 5. Decisions to make first

Defaults are recommendations; change them deliberately.

| # | Decision | Recommended default |
|---|---|---|
| G1 | **When do we require a phone number?** Everything in Gabfix is phone-first (OTP login, cleaner contact, notifications). | Ask right after the first Google sign-in on a dedicated screen; allow **"Not now"**, but **block booking** until a verified phone is on the profile. |
| G2 | **Existing email-and-password customers who tap Google with the same email.** | **Block and explain** at launch (§4, S1): "This email already has a Gabfix account. Sign in with your password." Offer in-app linking later (Appendix B). |
| G3 | **Existing phone-only customers** (their Auth email is `07…@phone.gabfix.ug`). | Google creates a **second** account. When they add their phone, the number is already taken: show a clear message to sign in the old way; support can merge. (Appendix B removes this.) |
| G4 | **Staff and Google.** | Never allowed (S2). |
| G5 | **Apple Sign in on iOS.** | Needed if an iOS build offers Google (§9). Decide before the App Store submission. |
| G6 | **Button wording.** | "Continue with Google" on both screens. |

---

## 6. Security findings you must address

These come from how this particular codebase works. Do not enable Google in production until S1–S3 are handled.

### S1: Email linking can hand a victim's account to an attacker

Supabase automatically links a Google sign-in to any existing user with the **same email**. Its own documentation warns that linking to an account with an *unverified* email is how pre-account takeover happens.

In this codebase `/auth/register` accepts a typed email and creates the user with `email_confirm: true`, so an email nobody ever proved is stored as confirmed. Attack: someone registers with a victim's email and a password they know; later the victim taps "Continue with Google"; Supabase links the victim's Google identity to the attacker's account; the attacker still has the password.

**Fix (required):** in `/auth/google/exchange`, after the code exchange, detect "this sign-in just linked Google into a pre-existing password account" and refuse it:

- the user has an `email` identity **and** a `google` identity,
- the Google identity was created in the last 2 minutes, and
- the `email` identity is more than 60 seconds older than the Google one.

If true: remove the Google identity (helper function in §8.1), revoke the session, return `409 account_exists_password`. A genuine new Google user has only a `google` identity, and a returning Google user's identity is old, so neither trips it.

Longer-term fix: stop marking typed emails as confirmed at registration, or verify them (Appendix B).

### S2: Google would bypass staff 2FA

Supabase's `/auth/v1/authorize` is public. Anyone can run the Google flow themselves, directly against Supabase, and Supabase will link the Google identity to an existing staff user with the same email and issue a **real staff session**. Any check inside the Gabfix API is skipped. That defeats the phone second factor from `Auth.md`.

**Fix (required):** a Supabase **Custom Access Token hook** that rejects `oauth` sign-ins for any profile whose role is not `customer` (§8.1). The hook runs inside Supabase Auth, so it cannot be bypassed by calling Supabase directly. (It is available on the Free and Pro plans.)

### S3: Phone numbers are not really verified until SMS is connected

The existing `/auth/otp/request` and `/auth/otp/verify` echo the code in the response and accept a default code (`1234`) whenever no SMS provider is configured, which is the current state of the hosted project. The "add phone number" step for Google users reuses that mechanism, so today it proves nothing, and the same weakness already lets anyone sign in to a customer account by phone.

**Required:** connect an SMS provider (open decision D12) and set `OTP_SMS_PROVIDER` / `OTP_DEBUG=false` **before** relying on phone verification, with or without Google. Treat this as a blocker for a production Google launch.

### S4: Smaller items

| # | Item | Action |
|---|---|---|
| S4a | The Google **client secret** | Lives only in Supabase (dashboard or `supabase secrets`). Never in the app, `eas.json`, `.env.local` of the app, or git. The `sb_publishable_…` key in `eas.json` is public by design and is fine. |
| S4b | PKCE verifier | Generated per attempt, kept only on the device (SecureStore, 10-minute life), deleted on first use. Never logged, never put in a URL. |
| S4c | Redirect allow-list | Exact URLs only in production. No wildcard that would let another app receive the code. |
| S4d | Deactivated customers | The exchange endpoint must refuse them and revoke the session (same as `/auth/login`). |
| S4e | The token response | Return only what the app needs; never return Google tokens. |

---

## 7. Part A: Google Cloud setup (human, about 30 minutes)

Use a Google account that the company owns (not a personal one). The console is called **Google Auth Platform**.

1. Open the Google Cloud Console, create or select a project (for example "Gabfix").
2. **Google Auth Platform → Branding**
   - App name: `Gabfix Home Solutions`. Support email: a monitored company address.
   - Logo: 120 × 120 px.
   - App home page, **Privacy policy** and **Terms** links: public pages. The privacy policy already exists as a public page in `admin-web` (`src/content/privacy-policy.ts`). Use its final public URL.
   - **Authorized domains:** the domain that hosts those pages, and `supabase.co` if the console asks for the Supabase callback host. Google generally cannot verify ownership of shared hosting domains such as `*.vercel.app`; if it rejects it, put the policy pages on a domain Gabfix owns (for example `gabfix.ug`). Confirm in the console.
3. **Audience**
   - User type **External**.
   - Publishing status **Testing** while building (only listed test users can sign in; add the team's Google accounts). Move to **In production** before launch, or customers will be blocked.
4. **Data Access (scopes):** `openid`, `…/auth/userinfo.email`, `…/auth/userinfo.profile`. These are non-sensitive; do not add more. (If Google asks for verification, it will be brand verification only.)
5. **Clients → Create client**
   - Application type: **Web application** (yes, even for a mobile app: Google redirects to Supabase, a web address).
   - Name: `Gabfix Supabase (production)`.
   - **Authorized redirect URIs:**
     - `https://qdnlclphbnsddnixqnkv.supabase.co/auth/v1/callback`
     - For local development only, on a **separate** client: `http://127.0.0.1:54321/auth/v1/callback`
   - Authorized JavaScript origins: only if you later add the web build; then the web app's origin.
   - Copy the **Client ID** and **Client secret** to a password manager. Do not paste them in chat or commit them.
6. Create a second client for local development (`Gabfix Supabase (local)`), so the local secret can be shared with developers without exposing production.

---

## 8. Part B: Supabase setup

### 8.1 Hosted project (dashboard)

1. **Authentication → Sign In / Providers → Google:** enable; paste the production Client ID and Client secret. Leave "Skip nonce check" **off** and "Allow users without an email" **off**. Note the **Callback URL** shown there; it must equal the redirect URI you gave Google exactly.
2. **Authentication → URL Configuration → Redirect URLs:** add
   - `gabfix://auth/google-callback` (release builds), and
   - while testing, the exact value the app logs in development (§9.2), which depends on the dev-client scheme. Remove test entries before launch.
   - Keep **Site URL** as it is.
3. **Authentication → Hooks → Custom Access Token:** enable after running the migration in §8.1, pointing at `public.custom_access_token_hook`.
4. Leave "Allow manual linking" **off** for now (Appendix B explains why).

### 8.2 Local development

Add to `backend/supabase/config.toml` (the `[auth.external.apple]` block is the model):

```toml
[auth]
additional_redirect_urls = ["https://gabfix-eco.vercel.app", "gabfix://auth/google-callback"]

[auth.external.google]
enabled = true
client_id = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)"
secret = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_SECRET)"
skip_nonce_check = false

[auth.hook.custom_access_token]
enabled = true
uri = "pg-functions://postgres/public/custom_access_token_hook"
```

Put the two values in `backend/supabase/.env` (git-ignored) using the **local** Google client, then `supabase stop && supabase start`.

**Testing on a phone or emulator:** the redirect Google must reach is `http://127.0.0.1:54321/…`. A physical phone's `127.0.0.1` is the phone itself, so local Google sign-in only works on the **Android emulator** (run `adb reverse tcp:54321 tcp:54321` first) or the iOS simulator. For physical devices, test against the hosted project with a Google test user.

---

## 9. Part C: Backend changes

### 9.1 Migration

New file in `backend/supabase/migrations/` with a timestamp later than all existing ones (for example `20261201100000_google_auth.sql`). Never edit an applied migration.

```sql
-- Auth hook: customers may use Google; staff may not (their second factor is the phone OTP).
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  is_staff boolean;
begin
  if event ->> 'authentication_method' = 'oauth' then
    select (p.role <> 'customer') into is_staff
    from public.profiles p
    where p.auth_user_id = (event ->> 'user_id')::uuid;

    if coalesce(is_staff, false) then
      return jsonb_build_object(
        'error', jsonb_build_object(
          'http_code', 403,
          'message', 'Staff accounts sign in with their access code and phone verification.'
        )
      );
    end if;
  end if;
  return event;
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;

-- Used by /auth/google/exchange to undo a Google link into a pre-existing password account (S1).
create or replace function public.google_unlink_identity(p_user_id uuid)
returns void
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  delete from auth.identities where user_id = p_user_id and provider = 'google';
$$;

revoke all on function public.google_unlink_identity(uuid) from public, anon, authenticated;
grant execute on function public.google_unlink_identity(uuid) to service_role;
```

Notes: the hook runs on every token issue, so it must stay a single indexed lookup (`profiles.auth_user_id` is unique). A new Google user's profile is created by the existing trigger before the first token, so the lookup finds it; if no profile exists the hook allows the sign-in and the API refuses it later.

### 9.2 `POST /auth/google/exchange`

Add next to the other customer auth routes in `backend/supabase/functions/api/index.ts`.

**Request:** `{ "code": "<one-time code>", "codeVerifier": "<43-128 chars>" }`

**Response 200:**

```json
{
  "accessToken": "…", "refreshToken": "…",
  "user": { "id": "profile-uuid", "name": "Aisha K", "phone": null, "email": "aisha@gmail.com" },
  "needsPhone": true,
  "hasPassword": false
}
```

**Errors:** `400 invalid_google_request`, `400 google_exchange_failed` (expired or reused code), `403 no_profile`, `403 deactivated`, `403 staff_sign_in`, `409 account_exists_password`.

```ts
type GoTrueIdentity = { provider: string; created_at: string };
type GoTrueUser = { id: string; email?: string | null; identities?: GoTrueIdentity[] };

app.post('/auth/google/exchange', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { code?: unknown; codeVerifier?: unknown } | null;
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  const verifier = typeof body?.codeVerifier === 'string' ? body.codeVerifier : '';
  if (!code || code.length > 512 || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
    return fail(c, 400, 'invalid_google_request', 'Google sign-in could not be completed. Try again.');
  }

  // Server-side PKCE exchange with Supabase Auth.
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=pkce`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON_KEY },
    body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
  });
  if (!response.ok) {
    return fail(c, 400, 'google_exchange_failed', 'That Google sign-in expired. Please try again.');
  }
  const tokens = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    user: GoTrueUser;
  };

  const revoke = async () => {
    try {
      await admin.auth.admin.signOut(tokens.access_token);
    } catch {
      // The token is discarded either way.
    }
  };

  const profile = await authProfile(tokens.user.id);
  if (!profile) {
    await revoke();
    return fail(c, 403, 'no_profile', 'No Gabfix profile is linked to this account.');
  }
  if (profile.status !== 'active') {
    await revoke();
    return fail(c, 403, 'deactivated', 'This account is deactivated.');
  }
  if (profile.role !== 'customer') {
    await revoke();
    return staffUsesStaffSignIn(c);
  }

  // S1: refuse a Google sign-in that was just linked into a pre-existing password account.
  const identities = tokens.user.identities ?? [];
  const google = identities.find((i) => i.provider === 'google');
  const password = identities.find((i) => i.provider === 'email');
  if (google && password) {
    const googleAt = Date.parse(google.created_at);
    const justLinked = Date.now() - googleAt < 120_000;
    const passwordIsOlder = Date.parse(password.created_at) < googleAt - 60_000;
    if (justLinked && passwordIsOlder) {
      await admin.rpc('google_unlink_identity', { p_user_id: tokens.user.id });
      await revoke();
      return fail(
        c,
        409,
        'account_exists_password',
        'That email already has a Gabfix account. Sign in with your password or an SMS code instead.',
      );
    }
  }

  return c.json({
    ...authSession(
      { access_token: tokens.access_token, refresh_token: tokens.refresh_token, user: { email: tokens.user.email } },
      profile,
    ),
    needsPhone: !profile.phone,
    hasPassword: identities.some((i) => i.provider === 'email'),
  });
});
```

Rules for whoever implements this:
- Never log `code`, `codeVerifier`, tokens or the Google profile.
- Return the same vague message for every exchange failure (do not distinguish "wrong verifier" from "expired").
- The route is public; add the same kind of abuse limit used elsewhere (or a small per-IP counter) if one exists by then.
- After unlinking in S1, check on a test account that the user's name was not overwritten by the Google profile data; if it was, restore it from the profile row.

### 9.3 Add a phone number to a signed-in account

Needed because Google gives an email but no phone (G1). Two **authenticated customer** routes; reuse the existing `phone_otp_codes` table and OTP helpers. Refactor the checking part of `/auth/otp/verify` into a shared `checkPhoneOtp(phone, code)` so both routes use identical rules (attempts, expiry, default-code handling) instead of copying them.

| Route | Behaviour |
|---|---|
| `POST /me/phone/request` `{ phone }` | Needs a valid customer session. `normalizePhone` (D25). 409 `phone_already_set` if the profile already has a phone. 409 `phone_in_use` if **any other** profile has it, with a message to sign in the original way. Otherwise issue an OTP exactly like `/auth/otp/request` (same 60-second throttle). |
| `POST /me/phone/verify` `{ phone, code }` | Same session check. `checkPhoneOtp`. On success set `profiles.phone` for **this profile only** (service role; the privilege-guard trigger allows it) and return `{ ok: true, phone }`. Never sign anyone in from this route. |

Because `profiles.phone` is unique, a race between two sign-ups with one number fails at the database; map that to `phone_in_use`.

### 9.4 Contract tests

Add to `backend/tests/`:
- `/auth/google/exchange` with a garbage code or a malformed verifier returns 400 and no session.
- `/me/phone/request` and `/verify`: sets the phone once; second call 409; another user's number 409; unauthenticated 401.
- Staff and Google (S2) can be checked in SQL by calling the hook function with a staff user id and `authentication_method: 'oauth'` and expecting the error object, and with `'password'` expecting the event back.

---

## 10. Part D: Client app changes

Follow the rules in `client-app/AGENTS.md`: read the Expo SDK 58 docs for any Expo API before using it, use `npx expo install` for packages (none needed here), and run `npx expo lint` and `npx tsc --noEmit` before finishing. Keep the mock behaviour used when `EXPO_PUBLIC_API_BASE_URL` is not set.

### 10.1 Files

| File | Change |
|---|---|
| `src/lib/config.ts` | Export `SUPABASE_URL` (from `EXPO_PUBLIC_SUPABASE_URL`, loopback rewritten like `API_BASE_URL`) and `hasSupabaseUrl`. `eas.json` already sets this variable for preview and production. |
| `src/lib/pkce.ts` (new) | `createCodeVerifier()` and `createCodeChallenge()`. |
| `src/lib/google-auth.ts` (new) | Start the flow, store the pending verifier, finish the flow. |
| `src/lib/api/auth.ts` | Add `exchangeGoogleCode()`; add optional `needsPhone` and `hasPassword` to `AuthSession`; mock path when no API base URL. |
| `src/app/auth/google-callback.tsx` (new) | Redirect target; completes the sign-in if the browser result did not. |
| `src/app/add-phone.tsx` (new) | Phone entry and OTP screens. |
| `src/app/login.tsx`, `src/app/sign-up.tsx` | Wire the existing `SocialButton`; loading and error states. |
| `src/store/login-activity.ts` | Record `method: 'google'`. |
| Profile security and delete-account screens | Handle accounts with no password (§10.5). |

### 10.2 PKCE helper (`src/lib/pkce.ts`)

Confirm the `expo-crypto` function names against the v58 docs before using them.

```ts
import * as Crypto from 'expo-crypto';

const base64Url = (value: string) => value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** 48 random bytes becomes a 64-character verifier (the allowed range is 43 to 128). */
export function createCodeVerifier(): string {
  const bytes = Crypto.getRandomBytes(48);
  return base64Url(btoa(String.fromCharCode(...bytes)));
}

export async function createCodeChallenge(verifier: string): Promise<string> {
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  return base64Url(digest);
}
```

### 10.3 Starting and finishing the flow (`src/lib/google-auth.ts`)

```ts
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';

import { exchangeGoogleCode, type AuthSession } from '@/lib/api/auth';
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
  await SecureStore.setItemAsync(PENDING_KEY, JSON.stringify({ verifier, startedAt: Date.now() }));

  const url =
    `${SUPABASE_URL}/auth/v1/authorize?provider=google` +
    `&redirect_to=${encodeURIComponent(redirectTo)}` +
    `&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=s256`;

  const result = await WebBrowser.openAuthSessionAsync(url, redirectTo);
  if (result.type === 'success' && result.url) return finishGoogleSignIn(result.url);
  return { status: 'cancelled' }; // closed, denied, or delivered through the callback route instead
}

/** Idempotent: the first caller consumes the stored verifier, a second call is a no-op. */
export async function finishGoogleSignIn(callbackUrl: string): Promise<GoogleResult> {
  const { queryParams } = Linking.parse(callbackUrl);
  const error = queryParams?.error_description ?? queryParams?.error;
  if (error) throw new ApiError('Google sign-in was cancelled or not allowed.', 400, 'google_denied');

  const code = typeof queryParams?.code === 'string' ? queryParams.code : '';
  const raw = await SecureStore.getItemAsync(PENDING_KEY);
  await SecureStore.deleteItemAsync(PENDING_KEY);
  if (!code || !raw) return { status: 'cancelled' };

  const pending = JSON.parse(raw) as { verifier: string; startedAt: number };
  if (Date.now() - pending.startedAt > PENDING_TTL_MS) return { status: 'cancelled' };

  const session: AuthSession = await exchangeGoogleCode({ code, codeVerifier: pending.verifier });
  await startSession(session, { remember: true });
  return { status: 'signed-in', needsPhone: session.needsPhone === true };
}
```

Implementation notes:
- **Web:** `expo-secure-store` has no web implementation. Reuse the fallback approach in `src/lib/session-storage.ts` (it already handles web), and make sure the redirect origin is in the Supabase allow-list.
- **Android:** Custom Tabs may deliver the redirect to Expo Router as a deep link instead of resolving the promise. That is why the callback route exists and why `finishGoogleSignIn` is idempotent.
- **iOS:** `ASWebAuthenticationSession` resolves the promise with the URL; the app usually never sees a deep link.
- In a dev client the logged `redirectTo` may differ from `gabfix://…`. Add the exact logged value to the Supabase redirect list for testing.
- Check how the existing "Remember me" behaviour should apply; Google sign-in uses `remember: true`.

### 10.4 Screens

**Login and sign-up buttons.** Replace the placeholder alerts with a handler such as:

```ts
const continueWithGoogle = async () => {
  if (loading) return;
  setLoading(true);
  try {
    const result = await signInWithGoogle();
    if (result.status === 'signed-in') {
      router.replace(result.needsPhone ? '/add-phone' : '/welcome-back');
    }
  } catch (error) {
    setErrors((c) => ({ ...c, password: error instanceof ApiError ? error.message : 'Google sign-in failed. Try again.' }));
    shakeCard();
  } finally {
    setLoading(false);
  }
};
```

On `409 account_exists_password` show the server message and focus the password field.

**`/auth/google-callback`** shows the app's loading overlay, calls `finishGoogleSignIn(currentUrl)` **only if** a pending verifier still exists, then routes as above. If the sign-in was already completed by the browser promise (session already `authenticated`), it just routes forward. If neither, it returns to `/login`.

**`/add-phone`** (same visual language as `/otp`):
1. Phone field with the `+256` prefix and D25 validation (reuse `normalisePhone` / `isPhoneOrEmail` from `@/utils/validation`).
2. Calls `POST /me/phone/request`, then shows the existing `CodeInput` (4 digits today) and `POST /me/phone/verify`.
3. On success: `updateSessionUser({ phone })`, then `/home`.
4. A **"Not now"** link when G1 allows it; the booking flow must then check for a phone and send the user back here.
5. Show the dev `debugCode` only when the API returns it, as `/otp` does.

### 10.5 Existing screens that assume a password

A Google-only account has no password. Check and adapt:

| Screen | Problem | Change |
|---|---|---|
| `profile/delete-account.tsx` | Asks for the password to confirm deletion | For `hasPassword === false`, confirm with an SMS code to the verified phone (or by repeating Google sign-in). If no phone is on file, require adding one first. |
| `profile/security/password.tsx` | "Change password" has nothing to change | Show "Set a password" instead, or hide until an endpoint to add a password exists. |
| `profile/security/two-factor.tsx`, `activity.tsx`, `devices.tsx` | May assume phone or password | Verify behaviour with a Google-only, phone-less account. |
| Login "Remember me" prefill | Only stores phone or email typed | No change; Google is not prefilled. |

Persist `hasPassword` and `needsPhone` with the session (`AuthSession` is saved as a whole). Treat `undefined` as "has a password" so existing sessions keep working.

---

## 11. Part E: policies, stores and compliance

1. **Privacy policy.** Add Google sign-in: what is received (name, email address, profile picture URL, a Google account ID), why, and that Gabfix does not access other Google data. The text exists in two places that must stay identical: `client-app/src/config/policies.ts` and `admin-web/src/content/privacy-policy.ts`. Update both, bump the "updated" date, and have legal review.
2. **Google Play Data safety form.** Declare email address, name and user IDs as collected for account management. Re-submit with the release that adds Google.
3. **Apple (iOS).** App Review Guideline 4.8 generally requires an app that offers a third-party login such as Google to also offer an equivalent privacy-preserving login (typically Sign in with Apple), unless it uses only its own account system. This app has an iOS bundle id and a store URL placeholder, so **confirm the current guideline text and decide before the iOS submission** (decision G5).
4. **Google branding.** Use the standard Google "G" (already in `GoogleGlyph`) and approved wording ("Sign in with Google", "Sign up with Google" or "Continue with Google"), and keep the button legible on the green auth background.
5. **Account deletion (D14)** must still work for Google users (§10.5), and the Play deletion URL/policy stays accurate.

---

## 12. Testing

Prerequisites: SMS provider connected (S3) for any phone test that must prove ownership; otherwise accept that phone verification is only a placeholder.

### 12.1 Happy paths

| ID | Case | Expected |
|---|---|---|
| G-1 | New Google user, Android | Browser opens, account chooser, consent, returns to app; new profile with Google name and email, no phone; lands on `/add-phone` |
| G-2 | Same, iOS | Same result via the auth-session sheet |
| G-3 | Add a valid new phone | OTP, verify, phone saved, session user shows phone, home opens |
| G-4 | Returning Google user | Straight to `/welcome-back`; no second profile; same profile id |
| G-5 | Sign-up screen button | Same behaviour as login |
| G-6 | Session refresh after 1 hour | App stays signed in (existing `/auth/refresh`) |
| G-7 | Sign out and back in with Google | Works; login activity records "google" |

### 12.2 Failure and edge cases

| ID | Case | Expected |
|---|---|---|
| G-10 | Close the browser without finishing | Back on the login screen, no error banner, no session |
| G-11 | Deny consent on Google | Friendly message, no session |
| G-12 | Reuse or delay the code (over about 5 minutes) | `google_exchange_failed` message; retry works |
| G-13 | Kill the app while in the browser (Android), then return | Either completes through the callback route or returns cleanly; no crash, no orphan verifier after 10 minutes |
| G-14 | Airplane mode at exchange | "Check your connection" style error; retry works |
| G-15 | Google email equals an existing **password** account | `409 account_exists_password`; the Google identity is removed; password login still works (S1) |
| G-16 | Google email equals a **staff** user's Auth email | Supabase returns 403 from the hook; no session (S2). Also test the direct Supabase `/authorize` URL, not just the app |
| G-17 | Deactivated customer | Refused; session revoked |
| G-18 | Add a phone that belongs to another account | `phone_in_use` message; no change to either account |
| G-19 | Add a phone that is already set | `phone_already_set` |
| G-20 | Skip "Add phone" then try to book | Booking is blocked until a verified phone exists (G1) |
| G-21 | Google-only user opens Change password and Delete account | Behaves per §10.5; no crash |
| G-22 | Tokens or code appear anywhere | Not in logs, crash reports or analytics |
| G-23 | Redirect URL not in the Supabase list | Supabase falls back to the Site URL; confirm the app shows a clear failure, then fix the list |
| G-24 | Existing email/password and SMS-code login | Unchanged; the existing customer contract tests still pass |
| G-25 | Web build (if shipped) | Popup completes; origin allowed; secure context required |

### 12.3 Commands

```bash
cd backend && supabase db reset && npm test            # contract tests incl. new routes
cd client-app && npx tsc --noEmit && npx expo lint && npm test
```

---

## 13. Rollout and rollback

1. Complete the console setup against a **staging** Supabase project with a Google test user.
2. Run the migration, deploy the `api` function, enable the hook and the provider.
3. Ship the app behind a build-time flag (for example `EXPO_PUBLIC_GOOGLE_AUTH_ENABLED=true`) so the button can be hidden if needed.
4. Test every case in §12 on a real Android and a real iOS device.
5. Set the Google publishing status to **In production**.
6. Release; watch the API logs for `google_exchange_failed`, `account_exists_password` and `staff_sign_in`.

**Rollback:** ship a build or setting that hides the button, and disable the Google provider in the Supabase dashboard. Existing Google users keep their accounts but cannot sign in with Google until it is re-enabled; they can use an SMS code only after adding a phone, so tell support to expect these cases. The migration is safe to leave in place.

---

## 14. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Google shows `redirect_uri_mismatch` | The URI in the Google client is not exactly `https://<ref>.supabase.co/auth/v1/callback` | Copy it from the Supabase Google provider page; no trailing slash |
| Google shows "Access blocked" or "app not verified" | Consent screen is in Testing and the user is not a test user, or branding is not verified | Add the test user, or publish to production; finish branding |
| "Unsupported provider: provider is not enabled" | Google is not enabled in Supabase for this project | Enable it and save |
| Browser lands on the Vercel site instead of the app | `redirect_to` is not in the Supabase allow-list, so Supabase used the Site URL | Add the exact `gabfix://auth/google-callback` (and the logged dev URL while testing) |
| `google_exchange_failed` immediately | Code already used, older than a few minutes, or verifier does not match | Retry; confirm the verifier is stored once and sent unchanged |
| "both auth code and code verifier should be non-empty" in logs | Verifier lost (app killed, storage cleared) | Check the pending-verifier storage and its TTL |
| Nothing happens after Google on Android | The browser did not hand the deep link back | Confirm the `gabfix` scheme in the installed build, the callback route exists, and retest on a release build |
| 403 "Staff accounts sign in with their access code…" for a customer | Their profile role is not `customer` | Check `profiles.role` |
| Local Google works on the PC browser but not the phone | Phone's `127.0.0.1` is itself | Use the emulator with `adb reverse`, or the hosted staging project |
| New Google user has a blank or email-prefix name | Google profile had no name, or metadata key missing | The trigger falls back to the email's local part; ask the user to edit the name |
| User ends up with two accounts (Google and phone) | Decision G3 | Support merges, or implement Appendix B |

---

## 15. Appendices

### A. Native Google Sign-In (later upgrade)

Better Android experience (account sheet, no browser). This is the path described in `google.md` Part 2 (install `@react-native-google-signin/google-signin` and add its `app.json` plugin).

Needs:
- a dev/production build with the library's config plugin;
- Google **Android** client (package `com.manuelprhyme.gabfixclientmobile` plus the SHA-1 of every signing key, including the Play App Signing key) and **iOS** client;
- the Web client ID passed to the library;
- the Supabase Google provider's client ID list set to the Web ID first, then the others, comma-separated;
- a backend route `POST /auth/google/token` that calls `signInWithIdToken({ provider: 'google', token })` on the anon client, then applies the same checks as §9.2 (customer, active, S1).

The hook in §9.1 should protect staff on this path too, but ID-token sign-ins may report a different `authentication_method` than `oauth`. Test it, and extend the hook's condition if needed.

If the team chooses Option B later, `google.md` Part 2 becomes active again and this document's §1 should be reworded to mark Option A as completed and Option B as current.

### B. Linking Google to an existing account (phase 2)

Removes decisions G2 and G3. A signed-in customer taps **Profile → Security → Connect Google**; the server links the identity to **that** user after proving they are signed in. Requires turning on Supabase manual linking (`enable_manual_linking`, currently `false`; it is a beta feature) and a server route that starts and completes the link. Review Supabase's advisories on manual linking and unverified emails before enabling. Also fix registration so a typed email is **verified** rather than marked confirmed, which removes the root cause of S1.

### C. Definition of done

- [ ] Google Cloud client created, consent screen configured, publishing status "In production".
- [ ] Supabase Google provider enabled; redirect URLs set exactly; hook enabled.
- [ ] Migration applied; `/auth/google/exchange` and the add-phone routes deployed and tested.
- [ ] S1, S2 and S3 each verified with a test (G-15, G-16, and a real SMS verification).
- [ ] App flow works on real Android and iOS devices; cases G-1 to G-25 pass.
- [ ] Screens that assume a password are handled.
- [ ] Privacy policy, Data safety form and (if applicable) Sign in with Apple handled.
- [ ] Secrets only in Supabase; nothing sensitive logged.
- [ ] `npx expo lint`, `npx tsc --noEmit` and the backend tests pass.

---

## 16. Alignment with `Auth.md`

`Auth.md` (staff access) is separate by design. This Google feature touches customer auth only, and the main linkage is:

- S2 exists specifically so the Google path cannot weaken `Auth.md`'s staff 2FA rule. The custom access token hook is the guard.
- `Auth.md`'s staff sign-in path (access code + phone OTP) stays the only staff path. Google returns `403 staff_sign_in` when a Google identity belongs to a staff profile.
- Do not let the customer Google feature add any shared auth package or change the staff flows.

If `Auth.md` ever changes its session shape, error codes, or redirect rules, revisit §9.2 and §10 here so the Google flow keeps returning the same session contract the app already uses.
