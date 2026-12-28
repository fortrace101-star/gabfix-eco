# Session 2026-12-28 — Next checklist (close Wave 1, then Wave 2)

Source: `Master_Watcher_Plan.md` §9.4 waves, §10 hand-off brief, §11 run log row 2026-12-28,
and `Session_2026-12-27_Next_Checklist.md`. Score at start: **56.1%** (43.9% left).

Legend: `[x]` done and checked · `[~]` built, runtime not checked · `[ ]` open · `[!]` blocked on
a key, account or a phone.

## 1. Finish the current tree (do first)

- [ ] **T1. Commit the Welcome screen redesign** in `client-app/src/app/welcome.tsx`
      (cartoon removed, technicians wording, Home Solutions eyebrow). Uncommitted code is capped
      at E1 by §7.4 rule 4.
- [ ] **T2. Verify the Welcome screen** on a phone or web build. Check the layout on a small screen,
      the two CTA routes (`/sign-up` and `/login`) and the `check:style` result.
- [ ] **T3. Read and decide the two untracked notes**: `GabFix service cards Justlife card size.md`
      and `GabFix ERP app UI redesign.md`. Commit what is still valid; delete or ignore the rest.
- [ ] **T4. Fix the 6 `check:style` colour violations** in `client-app/src/app/auth/google-callback.tsx`
      and `client-app/src/components/auth/code-input.tsx`. Move the colours into `src/theme/tokens.ts`.
      Done when: `cd client-app && npm run check:style` passes with no violations.

## 2. Wave 1 exit gate — blocked on owner, phones and keys

- [!] **P1. Install both apps on two phones and sign in.** Use client org production build
      `1.0.11` (versionCode 9) and the ERP preview APK. Cold start must land on Home.
      Done when: dated two-phone record (model, build, result) is written in the watcher register.
- [!] **P2. Confirm the FCM V1 key in EAS for each app, then receive one real push on each phone.**
      Done when: push receipt logged from foreground, background and killed state.
- [!] **P3. Get the missing keys:** Zavu SMS (sender ID), Google OAuth client IDs, Pesapal sandbox keys.
      Done when: keys are set as EAS or hosted secrets (not in git), one real SMS and one Google sign-in pass.
- [ ] **R1. Confirm the Play scan of the latest org AAB.** Record account, package, track and version.
      File: `builds/gabfix-org-production-v1.0.11.aab`.
      Done when: the Play warning list is empty (status bar, nav bar, edge-to-edge, resize, orientation).
- [ ] **R2. Confirm the 1.0.10 and 1.0.11 cold start** and that the job list loads (1.0.8 had an R8
      crash on Room/WorkManager). Covered by the P1 record when it includes a cold start and a job list.

## 3. Local work that is not blocked (do after T1 to T4)

- [ ] **B1 to B6. Admin browser pass on the local stack.** `admin-web/.env.local` currently points at
      hosted `https://qdnlclphbnsddnixqnkv.supabase.co`. Point it at the local stack
      (`http://127.0.0.1:54321`) for this pass.
      Seeded staff accounts use password `gabfix2026` from `backend/supabase/seed.sql`.
      Check: Support page (tabs, filters, reply, badge); Guest link drawer (create, copy, revoke, open page);
      New booking form and Approvals queue; Overview (Reviews card, Satisfaction, Cleaners today);
      size-based pricing editor and image-focus picker; admin sign-in link style.
      Done when: one dated note or screenshot per item is kept.
      Effect: moves E3 for tier-W items (E3, D2, L1, M1, D1 visual parts).
- [ ] **C1. Update the extended plan §11.3 register** with the 2026-12-27 and 2026-12-28 evidence rows
      from the watcher run log, then close `Session_2026-12-27_Next_Checklist.md`.
- [ ] **A1. Replay the database from a clean checkout** (`supabase db reset`), attach the log, and record
      the clean-rebuild result in the register.
- [ ] **A2. Run the full check set on the final tree** and keep the logs:
      client `npx tsc --noEmit` + `npx jest`; admin `npm run typecheck` + `npm run build`;
      erp `npx tsc --noEmit` + `npx expo lint`; backend `npm test` with the function served by
      `cd backend && npx supabase functions serve api --env-file supabase/.env.local`.
      Done when: logs exist and the numbers are recorded in the run log.

## 4. Wave 2: Account and access (start after P3 keys)

- [ ] **W2-1. Device pass on two phones:** sign-up, OTP by real SMS, password login, Google sign-in,
      2FA, devices and sessions, account deletion. Target: C1 and C2 at E4 with a dated record.
- [ ] **W2-2. Decide phone verification enforcement**, and staff deactivation and device reset.
- [ ] **W2-3. Google sign-in device pass** when the Google client IDs exist.

## 5. Owner decisions to close

- [ ] **D1. S-8 scope entry:** approve or reject the added work (size-based pricing, image focus,
      form price override, receipt company details, Google Maps, service cards).
- [ ] **D2. D11** payout rail, **D12** written provider choice (Pesapal, Zavu), **D19** legacy data,
      **D21** live tracking scope, **D23** staff GPS trail.
- [ ] **D3. C-1** add `Full_App_Architecture_2.md` or name where it lives; **C-12** privacy policy legal
      text before the Play listing; **C-4** client score re-check (Wave 2).

## 6. Do not touch yet

- Wave 3 bookings and quote polish until Wave 2 device pass.
- Wave 4 money and dispatch device run (needs Pesapal sandbox keys).
- Push plan phases P1 to P5 (Wave 5) until P2 proves real push.

## 7. End of session

- Run a light watcher run (§7.1) and add a row to `Master_Watcher_Plan.md` §11 and
  `Master_Watcher_Progress.md`. No score move without new evidence.
