# Transition: building and shipping the client app from a second Play Store account

**Scope:** `client-app/` only. **Goal:** produce a second, fully independent Android app (own package name, own EAS project, own Firebase app, own Play listing) that can be built and uploaded to the **organization** Play account while the **personal-account** app stays in its testing phase, untouched. Later, the personal build is simply built with the default profiles again.

This document was written from the repository as it stands (Expo SDK 58, `client-app/app.json`, `eas.json`, `src/`, and `backend/supabase`). Every value in the "Current state" table was read from the code.

---

## 1. Why the two apps would collide today

| Thing | Current value | Where | Collision |
|---|---|---|---|
| Android package (applicationId) | `com.manuelprhyme.gabfixclientmobile` | `app.json` → `expo.android.package` | **Package names are globally unique on Google Play.** The org account cannot publish this ID while the personal account owns it. This is the one hard blocker. |
| iOS bundle ID | `com.manuelprhyme.gabfixclientmobile` | `app.json` → `expo.ios.bundleIdentifier` | Only matters if iOS is ever built. Changed for consistency. |
| EAS project | projectId `03049ca5-f485-465c-b1c1-032d69e8fbc0`, slug `gabfix-client-mobile` | `app.json` → `expo.slug`, `expo.extra.eas.projectId` | Builds, credentials (keystore, FCM key), remote `versionCode` counter and Expo push tokens all hang off this project. Sharing it mixes the two apps' credentials and version numbers. |
| Firebase Android app | `google-services.json` for package `com.manuelprhyme.gabfixclientmobile` | `google-services.json`, `app.json` → `expo.android.googleServicesFile` | A build whose package does not match the file fails Google Services processing and FCM push breaks. |
| Version code | `versionCode: 2`, `appVersionSource: "remote"`, `autoIncrement: true` | `app.json`, `eas.json` | The new Play app must start its own counter. |
| Store URL used by the force-update gate | hard-coded fallback to the personal listing | `src/config/release.ts` (`ANDROID_STORE_URL`) | An org-build user who is forced to update would be sent to the **personal** listing. Overridable by env var, no code change needed. |
| Deep-link scheme | `gabfix` | `app.json` → `expo.scheme`; `backend/supabase/config.toml` (`additional_redirect_urls`); backend `APP_PAYMENT_RETURN_URL` default `gabfix://payment/return` | Not a Play collision. See §6 for why it is deliberately **kept**. |

Things that are **not** tied to the package name and need no change: the Supabase URL and anon key, `EXPO_PUBLIC_API_BASE_URL`, the Google **web** OAuth client, Google sign-in (browser PKCE through Supabase, no SHA-1 involved), the Pesapal flow, the backend, the admin web app, the ERP app (its scheme is `gabfixportal`).

---

## 2. Strategy: one codebase, a build "variant"

Do **not** hand-edit `app.json` and revert it later. Keep `app.json` exactly as it is (it is the personal app's configuration) and add a small `app.config.ts` that overrides identity fields only when `APP_VARIANT=org`. New EAS profiles set that variable. Result:

- Existing profiles (`development`, `preview`, `production`) keep producing the personal app, byte-for-byte the same config as today.
- New profiles (`org-preview`, `org-production`) produce the organization app.
- "Redeploying back to the personal account" later needs no change at all: just use `production`.

---

## 3. Values (package and slug are decided; the rest are still open)

| Placeholder | What to choose | Notes |
|---|---|---|
| Android package | **Decided:** `com.manuelprhyme.gabfixorgapp` | Differs from the personal one. **Permanent** once the first AAB is uploaded to Play. |
| Expo slug | **Decided:** `gabfix-org` | Must match the new EAS project's slug when you run `eas init`. |
| `<ORG_EXPO_OWNER>` | The Expo account/organization that will own the org builds | Needed only if it differs from the account that owns the current EAS project. Recommended: use the organization's Expo account so builds and credentials belong to the company. |
| `<ORG_PROJECT_ID>` | Created in step 5.1 | New EAS project UUID. |

---

## 4. Code and config changes (the part to hand to the other agent)

### 4.1 New file: `client-app/app.config.ts`

```ts
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json is the personal-account app and is returned untouched unless
 * APP_VARIANT=org. The org variant overrides only the fields that identify the
 * app to Google Play, EAS and Firebase, so the two apps never collide.
 */
const IS_ORG = process.env.APP_VARIANT === 'org';

export default ({ config }: ConfigContext): ExpoConfig => {
  if (!IS_ORG) return config as ExpoConfig;

  return {
    ...config,
    slug: 'gabfix-org',
    owner: '<ORG_EXPO_OWNER>', // remove this line if the same Expo account owns both projects
    version: config.version, // keep in step with the personal app unless you decide otherwise
    ios: {
      ...config.ios,
      bundleIdentifier: 'com.manuelprhyme.gabfixorgapp',
    },
    android: {
      ...config.android,
      package: 'com.manuelprhyme.gabfixorgapp',
      googleServicesFile: './google-services.org.json',
      versionCode: 1, // new Play app starts its own counter
    },
    extra: {
      ...config.extra,
      eas: { projectId: '<ORG_PROJECT_ID>' },
    },
  } as ExpoConfig;
};
```

Notes for the implementer:
- Do not change `name`, `scheme`, icons, permissions or plugins; the org app is the same product.
- `app.json` stays as is. Expo passes it in as `config`.
- Do not hard-code secrets here. Nothing in this file is secret.

### 4.2 New file: `client-app/google-services.org.json`

Downloaded from Firebase (step 5.2) for the new package. Commit it next to the existing `google-services.json` (the repo already commits that one; these files hold public client identifiers, not secrets).

### 4.3 Edit: `client-app/eas.json`

Add two profiles under `build` and one under `submit`. Do not touch the existing profiles. `extends` reuses the existing env block (Supabase URL, anon key, Google client IDs); only the new keys are added.

```jsonc
"build": {
  // ...existing development / preview / production unchanged...

  "org-preview": {
    "extends": "preview",
    "env": {
      "APP_VARIANT": "org",
      "EXPO_PUBLIC_ANDROID_STORE_URL": "https://play.google.com/store/apps/details?id=com.manuelprhyme.gabfixorgapp"
    }
  },
  "org-production": {
    "extends": "production",
    "env": {
      "APP_VARIANT": "org",
      "EXPO_PUBLIC_ANDROID_STORE_URL": "https://play.google.com/store/apps/details?id=com.manuelprhyme.gabfixorgapp"
    }
  }
},
"submit": {
  "production": {},
  "org-production": {
    "android": {
      "serviceAccountKeyPath": "./play-org-service-account.json",
      "track": "internal"
    }
  }
}
```

Notes:
- `EXPO_PUBLIC_ANDROID_STORE_URL` is already read by `src/config/release.ts`, so the force-update screen points at the org listing with **no source change**.
- If EAS does not merge `env` as expected with `extends` in the installed `eas-cli`, copy the full env block from `production` into the new profiles instead.
- The `production` profile builds an AAB (Play's required format); `preview` builds an APK for direct install testing.
- `serviceAccountKeyPath` is optional. It is only for `eas submit` after the **first** release exists (see 5.5).

### 4.4 Edit: `client-app/.gitignore`

Add:

```
play-org-service-account.json
```

(`*.jks` is already ignored, which covers any exported keystore.)

### 4.5 Files that must NOT change

`app.json`, `google-services.json`, `src/**`, `package.json`, `backend/**`. If the agent wants to edit any of these, stop and re-read §6.

---

## 5. Manual steps (accounts and consoles; cannot be done in code)

### 5.1 New EAS project

1. `eas login` as the account that should own the org app.
2. With the variable set, from `client-app/`: `APP_VARIANT=org eas init` (Windows PowerShell: `$env:APP_VARIANT="org"; eas init`).
3. Because the config is now dynamic, the CLI cannot write the ID for you. Copy the printed project ID into `app.config.ts` as `<ORG_PROJECT_ID>`.

### 5.2 New Firebase Android app

1. Firebase console → the existing project `gabfix-home-solutions` → add an **Android app** with package `com.manuelprhyme.gabfixorgapp`. A new app inside the same Firebase project is fine; no new project is needed.
2. Download its `google-services.json`, save as `client-app/google-services.org.json`.
3. Leave the SHA-1 field empty: Google sign-in here is the browser PKCE flow and FCM does not need it.

### 5.3 Push notifications (FCM V1) for the new EAS project

The FCM credential is stored per EAS project, so the new project has none yet. In `client-app/` with the variant set: `APP_VARIANT=org eas credentials` → Android → the org build profile → Google Service Account → FCM V1 → upload the service account JSON key of the Firebase project (the same key used for the personal project can be reused). Without this, the org app builds and runs but gets no push notifications.

### 5.4 First org build

```bash
APP_VARIANT=org eas build --platform android --profile org-production
```

Let EAS generate a **new** upload keystore when asked (do not reuse the personal one), and back it up via `eas credentials`. In the Play Console, enroll the org app in Play App Signing.

### 5.5 Play Console (organization account)

1. Create the app with package `com.manuelprhyme.gabfixorgapp`. The **first AAB must be uploaded manually** in the Console (internal testing track is the quickest). After that, `eas submit --profile org-production` can be used with a service account.
2. Complete the listing requirements again for this app; nothing carries over from the personal account: privacy policy URL, Data safety form, content rating, target audience, app access (reviewers need login credentials because the app requires sign-in), permission declarations (location, camera, microphone, notifications), and the account-deletion URL.
3. Organization accounts are not subject to the closed-testing requirement that personal accounts have, so the production release path is shorter here.

### 5.6 Only if a native maps key is configured

`EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is not set in any `eas.json` profile today, so the tracking screen uses its schematic fallback. If you add a key later and restrict it to Android apps, add `com.manuelprhyme.gabfixorgapp` with the SHA-1 of the org app's **Play App Signing** certificate (Play Console → App signing) in addition to the personal entry.

---

## 6. The deep-link scheme is deliberately kept as `gabfix`

The scheme is not a Play Store identifier, so it does not cause a store collision. Changing it would require backend changes, because these are single-valued today:

- `backend/supabase/functions/api/index.ts` returns the customer from Pesapal to `APP_PAYMENT_RETURN_URL` (default `gabfix://payment/return`).
- `backend/supabase/config.toml` allow-lists `gabfix://auth/google-callback` for Google sign-in.

One backend can only send the payment return to one scheme, so a second scheme would break payments for one of the two apps. Keeping `gabfix` means both apps work against the same backend with zero backend change.

**Consequence:** if both apps are installed on the **same phone**, Android may show an "open with" chooser for `gabfix://` links (Google sign-in callback, payment return, shared service links). Testers normally have only one installed. On your own device, install only one at a time, or accept the chooser.

If you later need both installed side by side with reliable routing, that is a separate piece of work: a second scheme in `app.config.ts`, the new redirect URL added to Supabase Auth's allow-list, and the payment return URL made per-app (for example a query parameter on the payment-intent request). Do not start it as part of this transition.

---

## 7. Verification checklist

Run from `client-app/` after the changes:

1. `npx expo config --type public` (no variable) → `slug` is `gabfix-client-mobile`, package `com.manuelprhyme.gabfixclientmobile`, projectId `03049ca5-…`. **The personal app is unchanged.**
2. `APP_VARIANT=org npx expo config --type public` → `slug` `gabfix-org`, `android.package` `com.manuelprhyme.gabfixorgapp`, `googleServicesFile` `./google-services.org.json`, `extra.eas.projectId` `<ORG_PROJECT_ID>`, `extra.router` still present.
3. Open `google-services.org.json` and confirm its `package_name` equals `com.manuelprhyme.gabfixorgapp`.
4. `npx expo-doctor` and `npx tsc --noEmit` pass.
5. `APP_VARIANT=org eas build --platform android --profile org-preview` → install the APK. Check: app opens, login works, Google sign-in returns to the app, a push token registers, and the force-update screen (if forced by raising `EXPO_PUBLIC_MIN_SUPPORTED_VERSION`) opens the **org** listing.
6. Confirm the personal pipeline still works: `eas build --platform android --profile production` (or `preview`) produces a build whose package is the personal one.

---

## 8. Rollback and going back to the personal account

- To stop shipping the org app, stop using the `org-*` profiles. Nothing in the personal build depends on them.
- To "redeploy here" after the testing phase ends, build with the normal `production` profile and submit to the personal account as before. No file in this transition needs reverting.
- The two Play apps are separate products with separate packages, user bases, reviews and install counts. Plan which one becomes the long-term public listing before either is promoted to production; Google Play also has an app transfer feature between developer accounts, which keeps the package and its users, if you ever want to consolidate.
- Keep the version numbers in step on purpose: `version` comes from `app.json` for both, while `versionCode` is counted independently by each EAS project.

---

## 9. Summary of files touched

| File | Action |
|---|---|
| `client-app/app.config.ts` | **Create** (variant overrides) |
| `client-app/google-services.org.json` | **Add** (from Firebase, new package) |
| `client-app/eas.json` | **Edit**: add `org-preview`, `org-production`, `submit.org-production` |
| `client-app/.gitignore` | **Edit**: ignore `play-org-service-account.json` |
| `client-app/app.json`, `google-services.json`, `src/**`, `backend/**` | **No change** |
