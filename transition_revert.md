# transition_revert.md

This file records the changes made to implement `transition.md` in the client app. Use it to revert those changes later.

## Files changed

### Created

- `client-app/app.config.ts`
  - Dynamic Expo config. Returns `app.json` unchanged unless `APP_VARIANT=org`.
  - Org variant overrides slug, owner, iOS bundle ID, Android package, `googleServicesFile`, `versionCode`, and EAS project ID.

### Edited

- `client-app/eas.json`
  - Added build profiles: `org-preview`, `org-production`.
  - Added submit profile: `org-production`.
  - Existing profiles were not changed.

- `client-app/.gitignore`
  - Added `play-org-service-account.json`.

### Not created by code (manual step still required)

- `client-app/google-services.org.json`
  - Must be downloaded from Firebase for package `com.manuelprhyme.gabfixorgapp`.
  - The org build will fail until this file exists.

## Revert steps

1. Delete `client-app/app.config.ts`.
2. Remove `org-preview`, `org-production` from `client-app/eas.json` → `build`.
3. Remove `org-production` from `client-app/eas.json` → `submit`.
4. Remove `play-org-service-account.json` from `client-app/.gitignore`.
5. Delete `client-app/google-services.org.json` if it was added later.
6. Keep `app.json`, `google-services.json`, `src/**`, and backend files unchanged.

## Placeholders to replace before use

- `<ORG_EXPO_OWNER>` in `client-app/app.config.ts`
- `<ORG_PROJECT_ID>` in `client-app/app.config.ts`
- EAS project ID and org Expo owner from manual steps in `transition.md` section 5.
