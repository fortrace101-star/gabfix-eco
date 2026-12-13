# ERP App Release Readiness Checklist

Scope: what must be true before `erp-app/` (Gabfix Portal) is handed to staff or shipped as an
Android APK. This is the release gate that follows the build-out in
`../Technician_App_Setup_Checklist.md`; it does not repeat setup tasks that are already complete.

Legend: `[x]` done and verified · `[~]` done on web/build only, or partially done · `[ ]` open.

Last updated: 2026-12-13, release cleanup session (`SYSTEM_ALERT_WINDOW` blocked, SDK 58 versions
aligned, doctor 20/20, lint 0/0, web export passes, a Calendar week view added to the jobs page, and
a fresh `versionCode` 14 APK in `builds/`; device run still open). Prior: APK build session (first
installable preview APK produced by EAS; open lint errors fixed; `expo-asset` installed for
`expo-audio`; no device run yet). Prior update: 2026-11-26,
release-crash fix session (`src/lib/env.ts` no longer reads `window.location` on native, which crashed the release APK with `Cannot read property 'hostname' of undefined`; `tsc --noEmit` passes, but the rebuilt APK still needs a phone run to confirm the splash → sign-in path). Prior update: 2026-11-25, quote-request/costs/support session (no ERP code changed: job costs, commission and the support inbox landed in the console and backend, so the ERP still has no cost-entry or commission screen; the client also stopped simulating assignments and completions, so a staff device now only shows work the desk actually dispatched). Prior update: 2026-11-25, inspection video + addenda session (a library video pill next to camera and library photos, and the desk's addenda on the read-only report. Web-build verified; the pickers need a device). Prior update: 2026-11-25, inspection evidence session (photos to the private `inspection-media` bucket through the capture screen with signed-URL previews, measurements on the report, and the desk's dispatch option when confirming in Approvals. Web-build verified; the file picker needs a device). Prior update: 2026-11-25, approvals + inspection session (`inspections/` list and capture screen with checklist, findings, recommended hours/crew and `submit_inspection`, plus a home card; sign-in keeps its fields editable, times out after 20 s and has a show/hide password toggle; completing a job now confirms and returns to the list. Web-build verified only). Prior update: 2026-11-25, later session (Hono auth batch, form-definition negotiation and the 9-test backend contract suite; client media upload cutover. No device verification; SMS OTP delivery still open.) Prior update: 2026-11-25 (backend booking-media contract — `booking_media` + signed upload/complete/refresh/delete and server-side limits — and receipts desk-issue RLS fix landed locally and smoke-tested; staff DB types regenerated and `erp-app` `tsc` passes. No new ERP runtime/release verification this session; client API gap map in the plan §11.5).

---

## 0. Verified baseline

- [x] Launcher icon: `assets/images/icon.png` is 1024×1024, opaque, Gabfix mark on `#118E45`;
      adaptive foreground is transparent and content sits inside the 66% safe zone.
- [x] Splash: brand-green background with `gabfix-logo.png` at 120px width; in-app sign-in uses the
      same mark through `src/components/brand/brand-logo.tsx`.
- [x] App identity: name `Gabfix Portal`, slug `gabfix-portal`, scheme `gabfixportal`,
      Android `ug.gabfix.portal`, iOS `ug.gabfix.portal`, light UI, portrait.
- [x] `npx expo config --type public` parses both app config and assets.
- [x] `npx tsc --noEmit` passes.
- [x] Native release startup no longer touches `window.location` (`env.ts` reads it only when
      `Platform.OS === 'web'`), the crash reported in `portal_fix.md`. Not yet re-run on a device.
- [x] Expo CLI prompt crash fixed: `patches/prompts+2.4.2.patch` plus
      `postinstall: patch-package --error-on-fail`; terminal focus events no longer crash confirms.
- [~] Auth, role tabs, jobs, job detail, schedule, cash and profile were browser-verified against
      the local Supabase stack. None of those screens has had a native device pass.

---

## A. Branding and app configuration

- [~] `version` 1.0.0 and remote `versionCode` 14 (2026-12-13). EAS uses
      `appVersionSource: "remote"`, so each build bumps the code; confirm the number before the first
      store build.
- [ ] Final app display name and role/tab wording approved by the owner.
- [ ] Launcher icon checked after Android adaptive masking on a device (circle, squircle and
      rounded-square if the launcher exposes them).
- [ ] Splash checked cold-start on a physical Android device; no white flash before the brand screen.
- [ ] Web favicon and web title checked in the exported web build.
- [ ] Bundle identifiers confirmed as permanent: changing `ug.gabfix.portal` after release creates a
      new app identity.

## B. Authentication and access control

- [x] Every staff account signs in on the local stack through the same `/staff/login` route the
      apps call (2026-12-13): 7 of 7 correct-surface sign-ins, full suite 113 pass / 0 fail.
      The hosted project has no staff accounts yet, so the hosted part of this row stays open.
- [ ] Admin, manager, customer relations and technician each sign in on a native build.
- [ ] Session survives app restart; expired/revoked session returns to sign-in with a clear message.
- [ ] Deactivated account is blocked by the UI and by RLS.
- [ ] Every role sees only its allowed tabs and routes; direct/deep links to forbidden routes are
      rejected.
- [ ] Sign-out clears session, cached queries and any pending offline actions.
- [ ] Password reset and invite paths are either implemented or explicitly out of scope for v1.
- [~] Wrong credentials leave the form editable, the request gives up after 20 s instead of hanging,
      and the password field has a show/hide toggle. Web-export verified as `tech1@` (fields stayed
      enabled, “Invalid login credentials” shown, retyping worked, toggle revealed the value); the
      native freeze the owner reported was not reproduced there.

## C. Staff workflows

- [ ] Overview/home KPIs match the database for each role.
- [ ] Bookings list, filters and booking detail render real rows and respect role scope.
- [~] Jobs page has a Calendar view (2026-12-13): week grid with a day column per weekday and one
      block per confirmed booking, placed at its `scheduled_start` and sized by its duration; taps
      open the job. Week back/forward and a Today shortcut; the hour range grows to cover the
      earliest and latest booking. Type-checks, lints and exports for web, but no device or browser
      look yet, and it lists booked-only (`status = 'confirmed'`) work — assigned or in-flight jobs
      stay in the Today and Upcoming lists.
- [ ] Job flow: on the way → in progress → complete, including billed hours and status history.
- [ ] Job photos: camera and library upload, retry after failure, private bucket access.
- [~] Inspection visits: list split into to do / reports sent, capture screen with the desk's brief,
      five-item checklist (fine/issue), findings, measurements (floor area, rooms, ceiling height),
      recommended hours and crew, photos from camera or library plus a library video capped at 90 s
      (all with signed-URL previews), submit, and a read-only view once sent that also lists the
      desk's addenda. Web-export verified as `tech1@` (submit moved the inspection to `submitted`,
      its quote to `inspected`, and the measurements to the report; the read-only report showed
      `1 photo · 1 video`, the video tile and the desk addendum). Still open: playing a video inside
      the app, and clicking the pickers on a device.
- [ ] Cash: record payment, handover, today's total, and duplicate-submit protection.
- [ ] Customers, notifications and profile screens have real empty, loading and error states.
- [ ] Alerts route is reachable from the bell and not exposed as a tab.
- [ ] Push notifications are either working (token registration + deep link) or explicitly disabled
      for the first release.

## D. Data, offline and failure behavior

- [x] `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are set for the build; no local
      loopback URL is baked into a device build. Checked on the 2026-12-13 APK: the JS bundle holds
      `https://qdnlclphbnsddnixqnkv.supabase.co` and the publishable key, with zero hits for
      `localhost:54321`, `192.168`, `10.0.2.2` or a `eyJ…` JWT. The one `127.0.0.1` hit is the
      `LOOPBACK` set in `src/lib/env.ts`, which is a rewrite rule, not an endpoint.
- [ ] RLS verified for every role against the hosted/staging project, not only local Supabase.
- [ ] Offline banner, cached reads and queued actions replay correctly after reconnect.
- [ ] Failed RPCs show actionable messages; no silent failure and no raw Supabase error text.
- [ ] Slow network and Supabase timeout produce a retry path instead of a blank screen.
- [x] No service-role key, test credential or seeded demo account ships in the app bundle
      (2026-12-13 APK): no `sb_secret_[…]` key value, no `demo@`, `tech1@`, `Password123` or
      `Test1234` string. The `sb_secret__internal…` hit is minified string-table noise, and
      `name@gabfix.ug` is the same. Firebase config is merged (`google_app_id` and
      `gcm_defaultSenderId` are in `resources.arsc`), so an FCM token can be issued.

## E. Quality gates

- [x] `npx expo-doctor` 20/20, no issues (2026-12-13). `expo-asset` was installed for `expo-audio`
      and the SDK 58 version drift was cleared with `npx expo install --fix`: `@expo/ui` 58.1.2,
      `expo` 58.1.3, `expo-location` 58.0.24, `expo-notifications` 58.1.11, `expo-router` 58.1.0,
      `expo-status-bar` 58.0.6, `expo-task-manager` 58.0.15, `react-native` 0.88.2,
      `react-native-screens` 4.31.0. The fix also added `expo-status-bar` to the config plugins.
- [x] `npx tsc --noEmit` passes (2026-12-13).
- [x] `npx eslint src`: 0 errors, 0 warnings (2026-12-13). Lint errors fixed earlier: the
      object-ref branch in `components/ui/keyboard-screen.tsx` (callback-ref prop only) and the
      draft-seeding effect in `inspections/[id].tsx` (seeds once per inspection during render). The
      two `chat/[bookingId].tsx` warnings are closed: `profile?.id` joined the realtime effect deps
      and the read-receipt effect now reads the thread id into a local value.
- [x] `npx expo export --platform web` succeeds (2026-12-13, `dist/`, gitignored).
- [ ] No unresolved `TODO`, `FIXME`, placeholder copy or mock data on release screens.
- [ ] Accessibility pass: labels on icon-only buttons, 48dp touch targets, readable contrast,
      screen-reader order on the main flows.

## F. APK and device verification

- [~] EAS preview build attempted 2026-11-24. Project, remote credentials and keystore resolved,
      but the build was rejected because the free-plan Android build quota for the month is used
      (resets 2026-12-01). No APK was produced. The attempt incremented the remote Android
      `versionCode` from 4 to 5.
- [x] `eas build --platform android --profile preview` produces an installable APK (2026-12-13).
      Build `1b23bd84-fed3-4d6d-869a-401000973e69`, version 1.0.0, remote `versionCode` 11,
      keystore `mXNp6c8AWH`, preview env pointing at `qdnlclphbnsddnixqnkv.supabase.co`.
      The 114 MB APK is saved in the repository root at `builds/gabfix-portal-1.0.0-v11-preview.apk`
      (gitignored) and the
      download link is
      https://expo.dev/accounts/prhyme/projects/gabfix-portal/builds/1b23bd84-fed3-4d6d-869a-401000973e69.
      The archive holds `AndroidManifest.xml`, `classes.dex` and arm64 libs, so it is a real APK, not
      an error page. Two earlier attempts were cancelled before the worker started so the artifact
      would carry the same-session fixes; nothing was installed or launched on a phone.
- [x] `SYSTEM_ALERT_WINDOW` removed (2026-12-13). The permission only comes from React Native's
      debug manifest and the app never draws over other apps, so `android.blockedPermissions` in
      `app.json` now strips it from the manifest.
- [ ] APK installs on a clean device (no previous build, no Expo Go).
- [ ] Cold start reaches sign-in without a development menu or redbox.
- [ ] Launcher icon, splash, status bar and orientation behave as configured.
- [ ] Camera, photo library, network detection and any secure storage work on device.
- [ ] Back button, predictive back setting and Android keyboard insets behave correctly.
- [x] Release build points at production/staging Supabase, never localhost (2026-12-13 APK, see
      §D). Manifest check with `aapt2 dump badging`: package `ug.gabfix.portal`, versionCode 11,
      versionName 1.0.0, minSdk 24, targetSdk 36, label `Gabfix Portal`, launcher
      `ug.gabfix.portal.MainActivity`, and the expected camera, fine/background location, foreground
      service and `POST_NOTIFICATIONS` permissions.
- [ ] Build artifact and install result recorded in the release notes.
- [x] Staff login checked on the local stack (2026-12-13). Every staff account signs in through
      the `/staff/login` route and its OTP step, on the surface that should accept it (7 of 7).
      The `api-contract` suite went from 70 pass / 43 fail to 113 pass / 0 fail. Three seeded
      accounts (`sales@`, `laundry@`, `tech2@`) had a stale password hash and could not log in by
      password; their hashes were reset to the seed password. The apps themselves were never broken.
      Not tested on a phone, and the hosted project still has no staff accounts, so hosted login
      is not yet proven (see the note below).
- [ ] Hosted project login. `qdnlclphbnsddnixqnkv` has no staff accounts and empty `profiles` and
      `bookings`, so every login there returns `invalid_credentials`, the same answer as a
      nonsense email. This needs the schema and seed data pushed first, not an app fix.
- [x] Rebuilt APK after the release cleanup and the Calendar view (2026-12-13). Build
      `75a83b8f-7fb1-45de-8a28-0207187e767c`, version 1.0.0, remote `versionCode` 14, saved as
      `builds/gabfix-portal-1.0.0-v14-preview.apk`. Manifest check: package `ug.gabfix.portal`,
      target SDK 36, and `SYSTEM_ALERT_WINDOW` is gone. The JS bundle holds the Calendar strings and
      the hosted Supabase URL. Not installed on a device yet.

## G. Store/release hand-off

- [ ] Release keystore owned by the organization and backed up; EAS credentials access confirmed.
- [ ] Privacy policy, support contact and account-deletion path ready if the app is published.
- [ ] Version notes and known limitations written for the staff rollout.
- [ ] Rollback plan: previous APK retained and backend changes are backward compatible.

---

## Done when

The preview APK installs on a clean Android device, all four roles complete their primary workflow
against staging, `expo-doctor`/tsc/lint pass on the release commit, and no local-only configuration
or mock data remains in the bundle.

## Suggested order

1. A (freeze identity and version) and D (point at staging, verify RLS).
2. B and C native-device pass.
3. E quality gates.
4. F cloud APK build and clean-device install.
5. G credentials and hand-off.
