# Session 2026-12-27 — Next checklist (Wave 1 gate and after)

Source: `Master_Watcher_Plan.md` §11 run log row 2026-12-27, `Master_Watcher_Progress.md` hand-off
brief 2026-12-27, keep rules in `Master_Watcher_Plan.md` §9.4 (waves) and §11 (red flags).

Legend: `[x]` done and checked · `[~]` built, runtime not checked · `[ ]` open · `[!]` blocked on a key,
account or a phone.

Score at start: **56.1%** (last register change 2026-12-22, M1 E1 -> E2). No level moved on 2026-12-27.

## 1. Wave 1 gate (do these first)

- [!] **P1. Install both apps on two phones and sign in.** Use the current org production build
      (client `1.0.11` / versionCode 9) and the ERP preview APK. Cold start must land on Home and
      sign-in must pass.
      Done when: a dated two-phone record (model, build, result) is written here and in the watcher register.
- [!] **P2. Confirm the FCM V1 key in EAS for each app, then receive one real push on each phone.**
      Done when: push receipt logged from foreground, background and killed state.
- [!] **P3. Get the missing keys:** Zavu SMS (sender ID), Google OAuth client IDs, Pesapal sandbox keys.
      Done when: keys are set as EAS/hosted secrets (not in git), one real SMS and one Google sign-in pass.

## 2. Release checks (Z1)

- [ ] **R1. Confirm the Play scan of the latest org AAB.** Record account, package, track and version.
      File: `builds/gabfix-org-production-v1.0.11.aab`.
      Done when: the Play warning list is empty (status bar, nav bar, edge-to-edge, resize and orientation warnings).
- [ ] **R2. Confirm the 1.0.10 and 1.0.11 cold start.** The 1.0.8 build had an R8 crash on Room/WorkManager;
      check that the fix holds on a phone.
      Done when: P1 record covers a cold start and a job list load.

## 3. Browser pass (admin web)

- [ ] **B1. Support page** (`admin-web/src/pages/Support.tsx`): Tickets/Inbox tabs, filters, thread reply, badge.
      Done when: one ticket open, replied and resolved in the browser; a screenshot or note is kept.
- [ ] **B2. Guest link drawer** in `BookingDetailsDialog.tsx`: create, copy, revoke; link opens the guest page.
- [ ] **B3. New booking form** (`NewBookingDialog.tsx`) and the Approvals queue.
- [ ] **B4. Overview cards**: Reviews card, Satisfaction from both rating sources, Cleaners today.
- [ ] **B5. Size-based pricing editor** (`Catalogue.tsx`, `ServicePreview.tsx`) and the image-focus picker.
      Done when: a service with items and an image focus is saved and shows correctly on the client.
- [ ] **B6. Sign-in link style** (plain text links, no border/fill) on the admin login page.

## 4. Clean-up and evidence

- [x] **C1a. Commit `admin-web/src/styles/theme.css`** (sign-in link style). Done 2026-12-28, commit `b027407`.
- [ ] **C1b. Decide on the untracked card-size note** `GabFix service cards Justlife card size.md`.
- [x] **C2. Run backend tests on a running local stack.** Done 2026-12-28: 164 tests, 154 pass, 0 fail,
      10 skipped (`builds/backend-test-2026-12-28c.log`). Needs Docker running and the function served
      with `cd backend && npx supabase functions serve api --env-file supabase/.env.local`. The missing
      local migration `20261226100000_service_image_focus.sql` was applied first.
- [x] **C3. Refresh the route inventory** in the extended plan §11.5b. Done 2026-12-27: 95 registrations over 86 paths (was 93 over 85); added `GET /geocode/reverse` and `DELETE /bookings/:id/guest-link`.
- [x] **C4. Update the extended plan §11.3 register** with the 2026-12-27 evidence row, then close this checklist. Done 2026-12-28: 2026-12-27 and 2026-12-28 snapshot added to §11.3; remaining open items move to `Session_2026-12-28_Next_Checklist.md`.

## 5. Decisions waiting on the owner

- [ ] **D1.** S-8 scope entry: approve or reject the added work (size-based pricing, image focus,
      form price override, receipt company details, Google Maps, service cards).
- [ ] **D2.** D11 payout rail (tips/promos/referrals), D12 written provider choice (Pesapal, Zavu),
      D19 legacy data, D21 live tracking scope, D23 staff GPS trail.
- [ ] **D3.** C-1 add `Full_App_Architecture_2.md` or name where it lives; C-12 privacy policy legal text
      before the Play listing; C-4 client score re-check (Wave 2).

## 6. Do not touch yet

- Wave 2 device passes (sign-up, OTP, Google, 2FA, devices, account deletion) after P3 keys exist.
- Wave 4 money and dispatch device run (needs Pesapal sandbox keys).
- Push plan phases P1 to P5 (Wave 5).
