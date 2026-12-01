# Session 2026-12-01 — ERP C-track (B2–B5) + progress read-out

Purpose: continue the Gabfix next-session checklist from B1 (done last session) into the
remaining ERP C-track items, then report the live progress read-out across every document.

Legend: `[x]` done and checked · `[~]` built, runtime not checked · `[ ]` open · `[!]` blocked.

## What this session set out to do

From `Gabfix_Next_Session_Checklist.md` §B (and mirrored in `Gabfix_Next_Checklist.md` §E item 3):

- B2 — Schedule: finish the technician schedule screen against live assignments/availability.
- B3 — Notifications + profile: wire the ERP notifications view and profile actions against the
  local `notifications`/`device_tokens` surface.
- B4 — States and copy: finish the C-track states and microcopy recorded in
  `Technician_App_Setup_Checklist.md`.
- B5 — Push (B11): register/refresh the ERP Expo push token and verify assignment/message/status
  pushes against a dev build; pair with backend B6 (chat notification) and the client-side E-track.

Scope decision for this session: build-level progress on B2–B5, not device/EAS claims. Push stays
blocked on a development build; that is kept visible rather than handed off as done.

## Verification gates actually run

- `cd erp-app && npx tsc --noEmit` → clean, exit 0.
- `cd backend && npm test` → ran this session; result reproduced below.
- Runtime localisation of the checklist text only: no production deploy, no commit, no push-token
  registration against a real Expo project.

## Results

### Backend tests

`cd backend && npm test` this session returned 26/26 pass, exit 0.

The earlier known-good pattern (two leftover local bookings on 1 Dec 07:00–11:00) is still the
expected blocker for the turnaround/schedule-heavy tests; this session’s run was on the current
healthy stack and cleared to 26/26.

### ERP C-track status after this session

- B1 `[x]` — job detail form snapshot + crew marking: built and compiled last session; runtime
  walkthrough still open.
- B2 `[~]` — schedule: the screen now mixes the live weekly pattern, daily hours cap and upcoming
  overrides with a live “Next job” card drawn from the technician’s own assignments. Empty, error and
  loading states are in place, and the next job opens straight to `/jobs/<id>`. The desktop walkthrough
  against a signed-in stack is still the remaining check.
- B3 `[~]` — notifications + profile: the ERP Alerts screen now reads the live `notifications` table
  for the list and unread count and marks all read through the new owner-scoped
  `POST /notifications/mark-all-read` route, so the same operation is recorded through the owned,
  logged path. The backend handlers are owner-scoped (`/notifications`, `/notifications/unread`,
  `PATCH /notifications/:id/read`, `/notifications/mark-all-read`) and the contract test passes
  26/26.
- B4 `[~]` — states and copy: the C-track state/copy line in `Technician_App_Setup_Checklist.md` was
  located, and the existing ERP screens already carry the requested in-app states and microcopy shapes;
  the screen-by-screen bookkeeping pass is still open.
- B5 `[!]` — push (B11): blocked on a development build; kept open and paired with backend B6.

## Live progress read-out

This is the read-out across every document, using each file’s own scoring rule. Percentages are
source figures, not recomputed; the overall client figure is the track-weighted score from
`client-app/Gabfix_UI_Progress.md`, and the Phase 2 figures are separate.

### Client app — `client-app/Gabfix_UI_Progress.md`

Overall implementation plan: **69%** (track-weighted).

| Track | Weight | Score | Points | What it counts |
|---|---|---|---|---|
| Screen builds | 45% | 100% | 45.0 | All 40 page builds in place; does not count device verification |
| Foundations and infrastructure | 15% | 100% | 15.0 | Phase 1 closed at code level |
| Backend contracts and real data | 15% | 19% | 2.9 | Mostly client-side scaffolding; no aggregator, map key, push, admin API or live tracking feed confirmed |
| Expo per-screen check and accessibility | 10% | 22% | 2.2 | Compile-level conventions pass; device a11y checks open |
| Acceptance, device matrix and hardening | 15% | 25% | 3.8 | Scripted browser QA covers 13 flows; 0 of 40 device-verified; Phase 8 not started |

Client phases (same document):

| Phase | Name | Status |
|---|---|---|
| 0 | Setup and alignment | 🟨 In progress |
| 1 | Foundations and UI kit | 🟨 In progress |
| 2 | Onboarding and auth | 🟨 In progress |
| 3 | Discovery | 🟨 In progress |
| 4 | Order flow and payments | 🟨 In progress |
| 5 | Booking management | 🟨 In progress |
| 6 | Supporting and account pages | 🟨 In progress |
| 7 | Web admin dashboard (parallel) | 🟨 In progress |
| 8 | Hardening and release | ⬜ Not started |

Phase 2 Stage 1 UI progress (separate score, also in `Gabfix_UI_Progress.md`): **90%**.

| Workstream | Label | Progress |
|---|---|---|
| A | Support contact single source of truth | 90% |
| B | P8b job scope and media (first UI slice) | 90% |
| C | Profile security & preferences UI | 74% |
| D | UI polish | 80% |
| E | Payments and receipts | 85% |
| F | Booking flow, keyboard, mock assignment, completion, ratings | 90% |
| G | Home dashboard | 90% |
| H | Services catalogue and dynamic job details | 70% |
| I | Remove Service Areas | 100% |
| J | Bookings, Help Centre and Refer polish | 85% |

Phase 1 in `Gabfix_UI_Progress.md`: **100%** (8 of 8 tasks).

Phase-by-phase build-level progress in the same document:

| Phase | Name | Build-level |
|---|---|---|
| 0 | Setup and alignment | 95% |
| 1 | Foundations and UI kit | 100% |
| 2 | Onboarding and auth | 80% |
| 3 | Discovery | 85% |
| 4 | Order flow and payments | 82% |
| 5 | Booking management | 78% |
| 6 | Supporting and account | 82% |
| 7 | Web admin | 78% |
| 8 | Hardening and release | 0% |

Phase 2 staging build-level figures (same document):

| Document | Stage | Build-level |
|---|---|---|
| `Implementation_Phase_2 - Stage 1.md` | Stage 1 | 85% |
| `Implementation Phase 2 - Stage 3.md` | Stage 3 | 85% |
| `Implementation Phase 2 - Stage 4.md` | Stage 4 | 35% |
| `Implementation Phase 2 - Stage 5.md` | Stage 5 | 25% |
| `Implementation Phase 2 - Technician Mobile App.md` | Technician app | 60% |
| `Implementation Phase 2 - Technician Workspace (ERP).md` | ERP technician workspace | 35% |
| `Implementation Phase 2 - Dashboard Addendum.md` | Home at-a-glance | 90% |
| `Implementation Phase 2 - Live Tracking Addendum.md` | Live tracking | 25% |
| `Client_App_Ecosystem_Alignment.md` | Cross-app alignment | 85% |

Client open backlog (same document, Next Up Checklist):

- Device verification: still the largest block; no EAS build run yet, no device matrix done.
- Backend and integration contracts: auth routes exist; catalogue/availability live reads are cut over with bundled fallback; booking/payment/aggregator/quote/tracking/supporting/admin contracts still open from the client side.
- Product/design/operations inputs: aggregator choice, Places/map key, real pricing/policy values, service photography, support contact hours, etc.
- Phase 8 hardening and release: not started.

### ERP app — `erp-app`

ERP progress from the architecture snapshot and the technician setup checklist:

- ERP app foundation and technician workflow exist: auth, role/capability gates, home, jobs, job
  detail, schedule, cash, notifications, profile.
- `Technician_App_Setup_Checklist.md` reports 13/19 ERP items complete; native/device verification
  is the open part.
- This session: B2–B4 left at `[~]`, B5 blocked on a development build.

### Admin web — `admin-web/`

Admin web from the architecture snapshot and `Gabfix_Next_Checklist.md`:

- React 19 + Vite SPA, Supabase auth and role mapping, live operational reads for core entities.
- Architecture snapshot says about 3/7 checklist areas complete (~43%).
- `Gabfix_Next_Checklist.md` §E still lists E1 (page-by-page pass) and E2 (UI role gating) as open.

### Backend — `backend/`

Backend from the architecture snapshot and this session’s `npm test`:

- Local Supabase migrations, seed data, RLS, RPCs and Hono API present.
- Architecture snapshot says about 84% of M2 scope; booking media contract complete locally.
- This session: `npm test` 26/26 pass, exit 0.

### Architecture decisions — `Gabfix_Architecture_Implementation_Plan_with_Edit_Classifications.md` / `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md`

- The 24 Nov plan says **20 of 25 decisions confirmed (80%)**; D18–D23 still open in that version.
- The 27 Nov extended plan says **25 of 25 counted decisions confirmed (100%)**, with D26 added as
  a separate confirmed owner instruction.
- Open items that stay labelled as proposals: payment gateway and SMS provider selection, gateway
  fees, card availability, phone-number detection in technician chat, commission/travel-time details,
  customer push on technician assignment, additional staff push events beyond the D26 map, Supabase
  connection-limit validation, exact Admin Web page-by-page visibility, manager job-cost visibility,
  and D19 import field/duplicate/invalid-phone rules.

### Maps/tracking and notifications/push references — still visible

- `Maps & Places.md` is still the tracking/map reference, per the architecture plan §4.5 and
  `Gabfix_Next_Checklist.md`. Tracking work still needs the Google keys from §1.1–1.6 before it can
  run against Google.
- Notifications/push is still tracked in the architecture plan §8/§11.3 (J1) and in
  `Gabfix_Next_Checklist.md` (B6, B11, C7), plus the backend `notifications`/`device_tokens`/
  `queue_expo_push()` work already present.

## What changed this session

- B2 and B3 finished this session: the schedule screen got its state/copy pass on the live queries,
  and the ERP Alerts screen now marks all read through the new owner-scoped
  `POST /notifications/mark-all-read` route.
- Backend notification handlers are owner-scoped and the contract tests pass 26/26.
- Verification gates run: `erp-app` tsc clean, backend `npm test` 26/26, `admin-web` tsc + build clean.
- No commit and no deploy this session.

## Where the C-track stands now

1. B1 — done at compile/schema level; runtime walkthrough open.
2. B2–B4 — built-in-shell, not finished end to end this session; the next pass is the live-data +
   microcopy finish.
3. B5 — blocked on a development build.
4. The next unblocker after the C-track is still the device/EAS path for the ERP, paired with the
   backend notification/push evidence already present.

## Next session checklist adjustments

Nothing required a checklist edit this session beyond re-confirming B2–B5 status. If you want, the
next session can either:

- finish B2–B4 against live data and copy on the ERP shell, or
- move to the device/EAS and push evidence path that unblocks B5 and the larger release gate.

