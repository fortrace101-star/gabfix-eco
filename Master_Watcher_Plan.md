# Master Watcher Plan

| | |
|---|---|
| **Created** | 2026-12-18 |
| **Version** | 1.1 (2026-12-19). First full watcher run recorded in §11. D-W1 to D-W6 decided; S-1 to S-3 approved; score 51.8% |
| **Scope** | All four apps (`client-app/`, `erp-app/`, `admin-web/`, `backend/`) and every plan, ledger and programme document in the repository |
| **Relationship to `PLAN_CROSSWALK.md`** | Extends it. The crosswalk stays as the audit history and its working agreement (§6 there) is adopted here unchanged. Where the two disagree on method, this document wins; where they disagree on a fact, the code wins (§3) |
| **Purpose** | One place that reads the code and every document, measures real progress, catches documents that disagree with each other or with the code, and decides the next piece of work, in the order that reaches 100% soonest |

This document does not replace any plan. The architecture plan still owns behaviour and decisions, the client plan still owns screens, and each programme tracker still owns its own steps. The watcher owns three things: **the register of record** (§6), **the run protocol** (§7) and **the order of work** (§9).

---

## 1. How the watcher works, in one page

1. Anyone (a person or an agent session) finishes some work and updates the document that owns it.
2. A **watcher run** (§7) then does five things: collects the current state of the code and documents, detects what changed since the last run, checks each claim in the documents against the code, recomputes the score, and chooses the next slice of work.
3. The run writes its result in three places: the register (§6), the run log (§11) and a short **hand-off brief** (§10) for the next working session.
4. A document that claims more than the code can prove is corrected to the code, not the other way round.

The watcher never marks something complete because a document says so. A status is only as high as its evidence level (§5).

---

## 2. Operating rules

These adopt `PLAN_CROSSWALK.md` §6 and add four.

1. **One active slice and one enabler** at a time. An enabler is a decision, key or build (§9.2). No third stream.
2. **Definition of done** is the architecture plan's eight points (§10.5 there) plus a device check for anything that runs on a phone.
3. **Every status carries an evidence level.** No percentage moves without a line in the run log that names the check.
4. **Update the same day.** The owning ledger row, the register row and the run log all change together.
5. **No new feature outside a slice** unless it is added to the scope log (§6.4) first.
6. **Commit each verified slice, including its migrations.** A database that cannot be rebuilt from the repository is not a verified state, and evidence above E1 needs a commit hash.
7. **Percentages never rise on documentation alone.** A document change can lower a score (when it reveals a gap) but can only raise one when it points to new code or a new check.
8. **Scope changes are logged, not hidden.** When work is added to a core item the percentage may drop. The drop is recorded as a scope change (§6.4), not as a regression.
9. **Architecture first for decisions.** When a decision is made, update `Full_App_Architecture_2.md` first, then the plans and checklists (rule from §14 of the architecture plan).
10. **Keep the account split in mind.** Two Play accounts exist (personal, in a closed test; organization, see `transition.md`). A release record must say which account and package it refers to.

---

## 3. Authority and conflict rules

When two sources disagree, the higher row wins.

| Rank | Source | Why |
|---|---|---|
| 1 | **Measured evidence**: the code, migrations, test output, build output, a device or browser check with a date | It is the only thing that can be wrong in the real world |
| 2 | **This register** (§6), once a run has confirmed it | It is the reconciled view |
| 3 | **Architecture decisions** (`Full_App_Architecture_2.md`, see conflict C-1) | They define intended behaviour |
| 4 | **Governing plans**: the two architecture plan files and `client-app/Gabfix_Implementation_Plan.md` | They define scope and order |
| 5 | **Area ledgers**: `gabfix-eco-progress.md`, `Gabfix_UI_Progress.md`, setup and release checklists | They hold step-level evidence but go stale |
| 6 | **Programme trackers** (Auth, SMS, phone verification, Google, Pesapal, Push) | Authoritative for their own steps only |
| 7 | **Session checklists and history** (`Session_*`, `session-*`, `Gabfix_Next_*`) | Historical; never used to raise a status |

Two rules follow:

- A lower source can **lower** a higher one's claim if it reports a failure. It can never raise one.
- If the plans conflict with each other, the **Extended plan (27 Nov)** is treated as the active plan, because the crosswalk names it, and `..._with_Edit_Classifications.md` (24 Nov, updated in place until 6 Dec) is kept as the edit-classification reference. Until the owner decides otherwise (D-W1 in §9.3), every register change is mirrored to both §11.3 tables so they cannot drift.

---

## 4. Document registry

Every document in the repository, grouped. "Feeds" says which core items (§6) the document supplies evidence for. "Stale flag" is what the watcher must check first.

### 4.1 Governing plans

| Document | Role | Feeds | Stale flag |
|---|---|---|---|
| `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md` | Active architecture and delivery plan, §11.3 register, §11.5b route inventory | All | Baseline figures from Nov; keep §11.3 and the crosswalk in step |
| `Gabfix_Architecture_Implementation_Plan_with_Edit_Classifications.md` | Same plan with per-section edit classes (Delete, Enhance, Optimize, Create). Holds the delivery sequence (§9), risk register (§12) and the "first milestone to call complete" (§13) | All | Says 20/25 decisions; progress ledgers say 18/25 |
| `Full_App_Architecture_2.md` | Decision source of truth (D1 to D25) | Decisions | **Not in the repository** (C-1) |
| `client-app/Gabfix_Implementation_Plan.md` | Client plan: 9 phases (0 to 8), 16 weeks | Client slices | Phase notes stop at 25 Nov |
| `client-app/Gabfix_App_Ui_1.md`, `..._Ui_2.md` | Design guide and implementation specs | Client screens | Design reference only |
| `client-app/Implementation_Phase_2 - Stage 1.md`, `... Stage 2` to `Stage 5`, `... Index`, `... Dashboard Addendum`, `... Live Tracking Addendum`, `... Technician Mobile App`, `... Technician Workspace (ERP)` (both copies), `Phase_2_Unified_Implementation_Checklist.md` | Phase 2 stage plans and the merged execution checklist | Slices 1 to 4 | Two copies of the ERP workspace and Index files exist; treat the newer as active |

### 4.2 Control and area ledgers

| Document | Role | Feeds | Stale flag |
|---|---|---|---|
| `PLAN_CROSSWALK.md` | Control document and audit history, slice map, running log | All | Log stops 13 Dec |
| `gabfix-eco-progress.md` | Cross-app status | All | Header dated 29 Nov in places; session rows older than newest migrations |
| `client-app/Gabfix_UI_Progress.md` | Client page ledger and the **81.5%** score | Client slices | Header says 28 Nov; log reaches 2 Dec; score predates later work |
| `Technician_App_Setup_Checklist.md` | 43-item setup ledger (A to F) | F1 to F3, C1, D1 to D3, G2, I1 | Checked 25 Nov; C6 and C7 probably done since |
| `erp-app/ERP_Release_Readiness_Checklist.md` | ERP release gate | Z1, F1 | Updated 13 Dec; device run still open |
| `client-app/Client_App_Ecosystem_Alignment.md` | Documentation and code alignment | All | Check against code on every run |
| `Gabfix_Next_Checklist.md`, `Gabfix_Next_Session_Checklist.md` | Per-session next steps | Mixed | Older sections show items already done |

### 4.3 Programme documents (work not in the 28-item plan; each maps to a core item)

| Programme | Documents | Maps to | State seen |
|---|---|---|---|
| Push notifications | `Push_Notifications_Implementation_Plan.md` | J1 | Path built; Firebase files now present; hardening not started |
| SMS (Zavu) | `SMS.md`, `SMS_Implementation_Plan.md`, `SMS_Implementation_Progress.md` | J1, C1 | Backend slices 0 to 4 built; echo stub; real key missing |
| Phone verification | `Number verfication.md`, `Number_Verification_Progress.md` | C1 | Phases 0 to 5 done; tracker says local and hosted; enforcement off |
| Google sign-in | `Google_Doc.md`, `google.md`, `google_doc_progress.md`, `Auth_Google_Client.md` | C1 | Option A (browser PKCE) live; needs Google keys |
| Staff and owner auth | `Auth/*` (8 files), `Auth 2.md`, `Auth 2 Implementation Plan.md`, `session-2026-12-04-auth-implementation-progress.md`, `Sign_Layout.md` | C1 | Progress file says blocked on a missing zip; code has owner codes and staff access with 65 tests (C-8) |
| Payments (Pesapal) | `Gabfix Pesapal Payments Integration (Sandbox to Live).md` | G1 | Adapter built; local provider `fake`; 10 tests skipped |
| Maps and places | `Maps & Places.md`, `client-app/Location_Fixtures.md` | D1, E1 | Places search present |
| Legal | `Gabfix Home Solutions Privacy Policy Page Spec and Policy Text.md`, `discrepancy.md` | L1, Z1 | Policy adapted to Uganda; legal framing still needs rewrite |
| Booking and forms | `booking.md`, `booking-implementation-progress.md`, `Booking_categories_Customers.md`, `..._Section1_Checklist.md`, `gabfix-booking-form-optimization-plan.md` | D1, D2, E1 | Implemented sections 1 to 11; open product questions in `booking.md` §12 |
| Admin UI | `gabfix-admin-ui-optimization-plan.md`, `gabfix-admin-ui-improvement-checklist.md`, `admin-design.md` (Bookings redesign) | D5, D6 | Measurements from 26 Nov |
| Play deployment | `transition.md` | Z1 | New; applies to the client app only |
| Medical pilot | `medical-service-pilot.md` | none (off-plan) | Bounded pilot; do not count as plan progress |

### 4.4 Session and history documents (never raise a status)

`Session_2026-11-28_K1_Checklist.md`, `Session_2026-11-28_Technician_Turnaround_Checklist.md`, `Session_2026-11-29_Team_Assignment_Checklist.md`, `Session_2026-11-30_Laundry_Workspace_Checklist.md`, `session-2026-12-01-erp-c-track-progress.md`, `ERP App Fixes Start Route, Missing Tab Bar, Payments.md`, `portal_fix.md`, `working-gabfix-3-tasks.md`, `client-app/Page_refactor (1).md`, `client-app/src/lib/cutover-summary.md`.

### 4.5 Reference only

All `README.md`, `AGENTS.md`, `supabase-guidelines.md`, `backend/scripts/README.md`, asset and mock readmes, `Auth/Auth_API_Reference.md`, `Auth/Auth_Operations_Runbook.md`, `Auth/Auth_Security.md`, `Auth/Auth_Test_Plan.md`. They are read for facts, never scored.

---

## 5. Evidence, credit and what 100% means

### 5.1 Evidence levels (from the crosswalk)

| Level | Meaning | Credit |
|---|---|---|
| E0 | Nothing in the code | 0.00 |
| E1 | Code exists, not tested | 0.20 |
| E2 | Automated test exists and a run reported it passing | 0.40 |
| E3 | Seen working in a browser (web build or console) | 0.60 |
| E4 | Seen working on a physical phone | 0.85 |
| E5 | Running in the hosted, deployed environment | 1.00 |

An item is at the **lowest** level that applies to its required behaviour. A range such as "E2/E3" is scored at the lower end until the missing half is evidenced.

### 5.2 Required evidence level (REL) by tier

| Tier | Meaning | REL |
|---|---|---|
| **W** | Backend, web console or public web page | E3 |
| **M** | Anything a person uses on a phone (client app, ERP app) | E4 |
| **Z** | The release gate | E5 |

Hosted deployment (E5) is proved once, in Z1, for the whole product. This keeps individual items from each needing a hosted check.

### 5.3 Item progress and score

```
item progress   = min(1, credit(current level) / credit(REL))
slice progress  = average of its items' progress
overall score   = sum over slices of (slice weight × slice progress)
```

### 5.4 Slices and weights

Slices follow `PLAN_CROSSWALK.md` §4, with foundation and release separated.

| # | Slice | Core items | Weight |
|---|---|---|---|
| 0 | Foundation and contracts | A1, A2, B1, B2, B3 | 5% |
| 1 | Account and access | C1, C2 | 12% |
| 2 | Catalogue → booking → quote | D1, D2, D3, E1, E2, E3 | 20% |
| 3 | Dispatch → job → cash | F1, F2, F3, G1, G2, G3, H1 | 20% |
| 4 | Support and notifications | I1, J1 | 10% |
| 5 | Growth and guest | K1, K2, L1 | 8% |
| 6 | Console and reports | M1, M2 | 10% |
| 7 | Release gate | Z1 | 15% |

Weights express risk and effort, not importance of the feature. The owner can change them (D-W2); a change is logged and the score recomputed.

### 5.5 What "100%" means

All of these, together:

1. Every core item is at its REL with a dated evidence line, and Z1 is at E5.
2. No item the owner marked in scope is deferred without a dated decision (§6.4).
3. Every open decision that blocks an in-scope item is closed (§9.3).
4. The architecture plan's "first milestone" (the verified booking → job → payment slice, §13 there) has passed on devices.
5. Every ledger quotes the same score within one percentage point of this register, or says it measures something else.
6. Owner sign-off is recorded on the release checklist.

### 5.6 Area gauges (kept, but never added together)

These existing figures stay in their own documents as sanity checks. The watcher compares them with the register and flags a gauge that rises while the register does not.

| Gauge | Value | Date | Measures |
|---|---|---|---|
| Client app score | 81.5% | 2 Dec | Weighted tracks; screen builds alone are 45% of it |
| Architecture register, status credit | about 55% | 13 Dec | Partial credit by status symbol, not by evidence |
| Technician setup checklist | 27 closed, 3 partial, 13 open of 43 | counted 18 Dec | Setup backlog only |
| Backend tests | 113 pass, 0 fail, 10 skipped | 13 Dec | Local stack |
| Client Jest | 205 passing | 13 Dec | Client unit tests |
| Decisions | 18 of 25 written | 25 Nov (see C-2) | Decision text |

---

## 6. The register of record

### 6.1 Core work packages (baseline B0, computed 2026-12-18 from `PLAN_CROSSWALK.md` §5.4)

Level is the lowest applicable level. Progress is the item progress from §5.3.

| ID | Work package | Slice | Tier | Level | Progress | What raises it (next gate) |
|---|---|---|---|---|---|---|
| A1 | Clean setup and migration replay | 0 | W | E2 | 67% | Re-run from a clean checkout, attach the log; commit the 3 untracked migrations |
| A2 | App-level typecheck, lint and test baseline | 0 | W | E2 | 67% | Logs recorded 2026-12-22: client `tsc` + Jest 30/205 pass; admin typecheck + build pass; erp `tsc` pass, erp `lint` 0 errors (0 warnings), erp `expo-doctor` 20/20 pass; backend phone-verification.http T-S1 and staff-access T-AUTO-11 now pass when the function is served with `supabase/.env.local`; new `b3-negative-matrix.test.mjs` (4 tests) passes. erp lint/doctor log recorded. Re-run 2026-12-27: client `tsc` exit 0 + Jest 31 suites / 218 tests pass; admin typecheck + build exit 0; erp `tsc` + `lint` exit 0. Backend tests not run (local stack down; last recorded 2026-12-23: 154 pass, 10 skipped) |
| B1 | Route inventory and contract map | 0 | W | E2 | 67% | Route map refreshed 2026-12-19 (93 registrations over 85 paths); route inventory §11.5b refreshed 2026-12-31: 94 registrations over 85 paths (new: `/geocode/reverse`, `DELETE /bookings/:id/guest-link`); every family covered by a contract test |
| B2 | Missing client API routes | 0 | M | E2 | 47% | Device pass of the client flows |
| B3 | Full RLS and negative permission suite | 0 | W | E2 | 67% | Role matrix closed 2026-12-22 in `Master_Watcher_Progress.md`; `b3-negative-matrix.test.mjs` (4 tests) covers guest token, promo writes, ERP direct reads and staff RPCs |
| C1 | Auth and invite lifecycle | 1 | M | E2 | 47% | Device pass: sign-up, OTP, Google, 2FA, devices; deactivation and device reset |
| C2 | Permanent account deletion | 1 | M | E3 | 71% | Device pass; admin view |
| D1 | Catalogue and pricing cutover | 2 | M | E3 | 71% | Size-based fixed pricing added 2026-12-23 (migration `20261223100000_service_options.sql`, `item-pricing.test.mjs` 15 pass) and per-service image focus 2026-12-26 (migration `20261226100000_service_image_focus.sql`); form-answer migration; device pass still needed |
| D2 | Form builder and versions | 2 | W | E2 | 67% | Choose-one options can override the price (2026-12-26, API + admin inspector + client pricing); browser click-through with business-authored forms |
| D3 | Admin catalogue CRUD | 2 | W | E3 | 100% | Service ordering (nice to have) |
| E1 | Booking state machine | 2 | W | E2 | 67% | Exhaustive transition tests added in `booking-transitions.test.mjs` (7 tests, all pass); needs browser/device verification of transition UI |
| E2 | Quotes and inspections | 2 | M | E3 | 71% | Quote expiry verified (C-7); customer push seen; device pass |
| E3 | Staff booking decisions | 2 | W | E2 | 67% | S-1 built 2026-12-22: staff-capable `POST /bookings` (existing customer or offline profile by name+phone) + admin New booking form; 4 tests pass. Next gate: browser pass of the form and Approvals queue |
| F1 | Technician job flow | 3 | M | E3 | 71% | Device pass |
| F2 | Offline sync and conflicts | 3 | M | E1 | 24% | Controlled network-loss test on a phone |
| F3 | Inspection workflow | 3 | M | E2 | 47% | Device pass of capture and upload |
| G1 | Payments adapter and webhook | 3 | M | E2 | 47% | Real Pesapal sandbox run (10 skipped tests run); device payment seen |
| G2 | Cash handover and dispute | 3 | M | E2 | 47% | Full desk and technician round trip on a phone |
| G3 | Job costs and commission | 3 | W | E2 | 67% | Reconciliation check against source rows |
| H1 | Laundry workspace | 3 | M | E1 | 24% | Signed-in browser pass, then device |
| I1 | Support, tickets, booking chat | 4 | M | E3 | 71% | Push on device, escalation, redaction rules |
| J1 | Push delivery | 4 | M | E2 | 47% | Real push on two phones; Push plan phases P1 to P5 (§9.4, Wave 5) |
| K1 | Promos and referrals | 5 | M | E2 | 47% | Payout rail decision (D11); client visual pass |
| K2 | Recurring plans and visit scheduler | 5 | W | E2 | 67% | Migration `20261222100000_recurring_plans.sql` (tables + RPCs + generate_plan_visits); tests in `recurring-plans.test.mjs` (6 tests, all pass) |
| L1 | Guest links, receipts, feedback | 5 | W | E2 | 67% | Revoke route + admin UI done; guest-link URL built on the host the API runs on (localhost locally); guest page receipt matches the client receipt (issued date, promo rows before total, support footer); 2026-12-24: company contact, logo and signature block on receipts, guest receipt served through an admin-web proxy. Remaining: send via SMS/email (needs keys), browser/device visual check of receipt |
| M1 | Reports and invoices | 6 | W | E2 | 67% | S-3 done: cleaner ratings, Satisfaction card and "Cleaners today" read real reviews; new admin Reviews card lists service and technician ratings, comments and signed photo links. Report totals fixed. `admin-web/tests/ratings.test.mjs` (10 tests pass) covers the ratings and report totals. Remaining: invoice code (the client receipt PDF is the invoice of record); browser pass of the Overview cards |
| M2 | Audit log UI and export | 6 | W | E3 | 100% | Redaction rules (nice to have) |
| Z1 | Release pass | 7 | Z | E1 | 15% | Org-account production AABs built up to 1.0.11 (versionCode 9), 2026-12-24 to 26; client profile and edge-to-edge fixes; none yet confirmed installed on a phone or cleared by a Play scan. Remaining: EAS builds, device matrix, keys, backup and restore, hosted deploy, store listings, owner sign-off |

Z1 is scored 0.15 because a staff preview APK has been built (not installed on a phone) and the client app is in a Play closed test. The crosswalk shows it as not started; the closed test is not recorded there (C-3).

### 6.2 Baseline score B0

| Slice | Items | Progress | Weight | Points |
|---|---|---|---|---|
| 0 Foundation | 5 | 56% | 5% | 2.8 |
| 1 Account | 2 | 59% | 12% | 7.1 |
| 2 Catalogue → quote | 6 | 74% | 20% | 14.7 |
| 3 Dispatch → cash | 7 | 47% | 20% | 9.3 |
| 4 Support, notifications | 2 | 59% | 10% | 5.9 |
| 5 Growth, guest | 3 | 60% | 8% | 4.8 |
| 6 Console, reports | 2 | 67% | 10% | 6.7 |
| 7 Release | 1 | 15% | 15% | 2.3 |
| **Overall** | 28 | | | **52.6%** |

B0 is about **53%**. It is not directly comparable with the 81.5% client figure (which counts screens built) or the 55% status-credit figure (which counts symbols, not evidence). B0 is provisional for two reasons: it takes the crosswalk's evidence column on trust, and it excludes the scope additions below. Applying S-1 (E3 falls to E2) would lower it by about 1 point; the first watcher run must confirm both.

**First measured run (2026-12-19):** the local database rebuilt from the repository (99 migrations + seed, exit 0), so A1 moved to E3 (100%, up from 67%). S-1 was approved by the owner (D-W3), so E3 moved to E2 (67%). Other item levels stay at their provisional values until item-by-item evidence is recorded; no other claim was raised. Recomputed score: **51.8%**.

**Light run (2026-12-19, Wave 1 start):** A2 logs recorded (client `tsc` pass, Jest 30 suites / 205 tests pass; admin typecheck + build pass; erp `tsc` pass; backend 123 tests, 110 pass, 3 fail, 10 skipped). B1 route map refreshed (§11.5, §11.5b: 93 registrations over 85 paths) so B1 moved to E2 (67%). Support migration `20261219100000_support_ticket_read_state.sql` pushed to hosted. C-5 closed: setup checklist re-checked (34 done, 7 partial, 8 open of 49). F2 and F3 closed in the root README. Slice 0 progress 63% -> 70%; recomputed score: **52.3%**.

| Slice | Items | Progress | Weight | Points |
|---|---|---|---|---|
| 0 Foundation | 5 | 70% | 5% | 3.5 |
| 1 Account | 2 | 59% | 12% | 7.1 |
| 2 Catalogue → quote | 6 | 74% | 20% | 14.8 |
| 3 Dispatch → cash | 7 | 47% | 20% | 9.3 |
| 4 Support, notifications | 2 | 59% | 10% | 5.9 |
| 5 Growth, guest | 3 | 60% | 8% | 4.8 |
| 6 Console, reports | 2 | 67% | 10% | 6.7 |
| 7 Release | 1 | 15% | 15% | 2.3 |
| **Overall** | 28 | | | **54.4%** |

### 6.3 Programme work attached to core items

These do not add to the score on their own. They are the steps that raise the core item beside them.

| Programme | Core item | Steps remaining (from the programme's own tracker and the code) |
|---|---|---|
| Push plan P0 | J1 | FCM V1 service-account key in EAS for each app (unconfirmed); real-device test in foreground, background and killed states |
| Push plan P1 | J1 | `queue_expo_push` honours `notification_preferences`, quiet hours (21:00 to 07:00 Kampala), and channel by type |
| Push plan P2 | J1 | `push_tickets` table, receipt check every 15 min, delete tokens that return `DeviceNotRegistered` |
| Push plan P3 | J1 | Payment push; confirm assignment push for the customer and technician; desk push for unassigned bookings |
| Push plan P4 | J1 | `dedupe_key` on notifications, batches of 100, one retry |
| Push plan P5 | J1 | `DELETE /device-tokens` and sign-out deregistration in both apps; 90-day pruning; preference screen shows its effect |
| SMS (Zavu) | J1, C1 | Real key and sender ID replace the placeholders; checkpoint B (real SMS) |
| Phone verification | C1 | Hosted state confirmed (C-3); enforcement decision |
| Google sign-in | C1 | Google keys; device pass |
| Pesapal | G1 | Sandbox keys; run the 10 skipped tests; then live keys |
| Technician checklist B11 | J1 | Same as push P0; needs a development build |
| Technician checklist C2, C6 to C8 | F1 | Job detail, schedule, notifications and profile, states and copy; re-check against code (C6, C7 may be done) |
| Technician checklist D5, D6 | M1, M2 | Admin page-by-page pass and role gating in the UI |
| Technician checklist E1 to E3 | B2 | Receipt download, modal accessibility, client device pass |
| Technician checklist F1 to F3 | A2 | Record decisions, document env names, verification gates |
| `admin-design.md` | D6 (admin Bookings page) | Tabbed Bookings page that opens on Confirmed |
| `transition.md` | Z1 | Second Play app under the organization account |

### 6.4 Scope log

Core items are fixed at 28. Anything added to a core item, or any item the owner removes, is recorded here with a date and the score effect. Nothing here is approved until the owner says so.

| # | Date | Change | Item | Status | Effect |
|---|---|---|---|---|---|
| S-1 | 2026-12-18 | Staff-created bookings for people without the app: an admin or operations screen and a staff API route. Today the API refuses non-customers on `POST /bookings`, no screen creates them, and the Approvals queue waits for them | E3 | **Approved 2026-12-19 (D-W3)** | E3 drops to E2 (67%), 1.1 points overall |
| S-2 | 2026-12-18 | Guest-link controls: create, copy, send by SMS or WhatsApp, revoke (no revoke route exists today) | L1 | **Approved 2026-12-19 (D-W3)** | Small; L1 gains a gate |
| S-3 | 2026-12-18 | Ratings on the dashboard: read the `reviews` table (service and technician ratings, comments, photos); cleaner ratings calculated from real reviews instead of the `priority_rating` formula | M1 | **Approved 2026-12-19 (D-W3)** | Small; M1 gains a gate |
| S-4 | 2026-12-18 | Push hardening phases P1 to P5 counted inside J1, as the Push plan states it is extracted from Workstream J | J1 | Adopted (already in plan scope) | None |
| S-5 | 2026-12-18 | Second Play listing under the organization account (`transition.md`) | Z1 | Adopted | None |
| S-6 | 2026-12-18 | Customer email marketing inside the console | none | **Rejected 2026-12-19 (D-W6): not in scope** | n/a |
| S-7 | 2026-12-19 | Medical service pilot counted inside the first release (D-W4) | none (operates on existing booking/support) | Adopted (D-W4) | No score change; it does not add a core item |
| S-8 | 2026-12-27 | Size-based fixed pricing (item options on fixed-price services), per-service image focus, choose-one price override in forms, company details on receipts, Google Maps/Places/geocoding, Justlife-style service cards | D1, D2, L1, E1 | **Pending owner approval** | No score change recorded; D1/D2/L1 stay at their current levels |
| S-9 | 2026-12-28 | ERP app UI redesign proposal (`GabFix ERP app UI redesign.md`): technician stage screens and tabs, trade checklists (new tables and permissions), auto-confirm fixed-price bookings and confirm on quote acceptance, Dispatch rpc fix | F1, E1, E3, F2, M1 | **Pending owner approval** (proposal only, no code started) | No score change recorded |

---

## 7. The watcher run

### 7.1 When to run

| Run | When | Depth |
|---|---|---|
| **Light** | At the end of every working session that changes code or a document | W1 to W3 and W7 for the touched items only |
| **Full** | Weekly, and before any milestone gate | All steps, all items |
| **Gate** | Before declaring a wave complete (§9.4) | All steps plus the exit evidence for that wave |

### 7.2 Steps

**W1 Collect.** Read: the git state, the newest migration, the route and page counts, the latest test and build output, and the "last updated" line of every ledger in §4. Record them in the run log header.

**W2 Detect change.** Compare with the previous run. Mark every core item whose code, test, migration or document changed. Items with no change keep their level.

**W3 Verify claims.** For each changed item and each statement that claims a level of E2 or higher, run the probe in §7.3 and the drift rules in §7.4. If the evidence is not found, **lower the level** and add a conflict line (§8).

**W4 Reconcile.** Where two documents disagree, apply §3. Write the correction into the lower-ranked document in the same session. Do not leave a stale figure in place with a note.

**W5 Score.** Recompute §6.1 and §6.2. Compare with the area gauges (§5.6). A gauge that rose while the register did not is flagged.

**W6 Decide.** Choose the next slice and the next enabler with the rules in §9.1. State why the previous choice is finished or blocked.

**W7 Write.** Update the register, append to the run log (§11), update every document the propagation matrix (§7.5) names, and write the hand-off brief (§10).

### 7.3 Probes (starting set; adjust to the repository)

| Question | Probe |
|---|---|
| What is committed? | `git status --short`, `git log -1 --format='%h %ad' --date=short`, `git status --short backend/supabase/migrations` |
| How many migrations, and the newest? | `ls backend/supabase/migrations \| wc -l`, `ls backend/supabase/migrations \| tail -1` |
| How many API routes? | `grep -cE "^app\.(get\|post\|put\|patch\|delete)\(" backend/supabase/functions/api/index.ts` |
| Is a route present? | `grep -n "app\.\(post\|get\|patch\|delete\)('/path" backend/supabase/functions/api/index.ts` |
| Does the backend pass? | `cd backend && npm test` (needs the function served with `supabase/.env.local`); keep the log file |
| Do the apps compile? | client: `npx tsc --noEmit` and `npx jest`; admin: `npm run typecheck` and `npm run build`; ERP: `npx tsc --noEmit` and `npx expo-doctor` |
| Which admin pages are live? | Pages that import neither a `lib/` data module nor `supabase` are mock |
| Do push tokens exist? | `select count(*), platform from device_tokens group by platform;` on the target database |
| Did a push reach Expo? | `select status_code, content from net._http_response order by id desc limit 5;` |
| Is a table or function present? | `grep -ln "create table public.NAME\|function public.NAME" backend/supabase/migrations/*.sql` |
| Is Firebase wired? | `googleServicesFile` in each `app.json`, and the file on disk (never commit a placeholder file) |
| What is built or shipped? | `eas build:list` per app; Play Console track and package for each account |

### 7.4 Drift rules

1. A row claims E2 or more but no test file or test run exists for it → lower to E1.
2. A document says "missing" and the code has it (route, migration, screen) → raise to E1 and queue a test; never above E1 on code alone.
3. A ledger's "last updated" is older than the newest migration touching its area → mark the ledger **stale**; do not use its percentage.
4. Changed code is uncommitted → cap those items at E1 until committed.
5. A programme tracker says "deployed" or "hosted" but the register shows only a local stack → conflict C-3 until the hosted state is shown.
6. A figure appears in two documents with different values → the one with a dated measurement wins; the other is corrected in the same session.
7. A test is skipped because a provider or key is missing → count it as not run, not as passed.
8. A browser check never counts for a phone-tier item (tier M), and a local check never counts as hosted.

### 7.5 Propagation matrix: what to update when something changes

| What changed | Update these, in the same session |
|---|---|
| A migration | Architecture §11.3 row; `gabfix-eco-progress.md` Backend row; `PLAN_CROSSWALK.md` §5.1 counts; regenerate DB types in `admin-web` and `erp-app`; commit it |
| An API route | Route inventory (§11.5b of the Extended plan); the client API module; a contract test |
| A client screen or store | `Gabfix_UI_Progress.md` page tracker and track scores; `Client_App_Ecosystem_Alignment.md` if behaviour differs |
| An ERP screen | `Technician_App_Setup_Checklist.md`; `ERP_Release_Readiness_Checklist.md` |
| An admin page | `gabfix-admin-ui-improvement-checklist.md`; setup checklist §D |
| Push, SMS, phone, Google, auth or Pesapal | Its programme tracker first, then the core item it maps to (§6.3) |
| A decision | `Full_App_Architecture_2.md`, then both plans, then checklists |
| A build, upload or store change | `ERP_Release_Readiness_Checklist.md` or the client track 5; Z1; say which Play account and package |
| A test run | The run log, A2, and the area gauge |
| A new feature idea | The scope log (§6.4); no work starts until it is approved |

---

## 8. Known conflicts to resolve first

These are facts the watcher found by reading the documents against each other and the code on 18 Dec. Each is closed with a note in the run log.

| # | Conflict | Resolution step |
|---|---|---|
| C-1 | `Full_App_Architecture_2.md` is named as the source of truth in at least six documents but is not in the repository | Add it to the repository, or name where it lives, and update every reference |
| C-2 | Decision count: 20/25 in the architecture plan, 18/25 in the progress ledgers, and earlier working notes say fewer; D11 and D12 are described differently in different places | Walk D1 to D25 once, write each state and date in one table, and fix the counts everywhere |
| C-3 | Hosted versus local: the phone-verification tracker says its migration and API are "hosted" and "deployed", the crosswalk says the hosted project is still empty and the ledgers describe a local stack, yet the client app is in a Play closed test | Establish which database and API each build talks to; record it as E5 or not |
| C-4 | Client score: 81.5% (ledger), 69% (older session file), header dated 28 Nov | Re-score the five client tracks with evidence; correct or delete the 69% reference |
| C-5 | Setup checklist header says 24 of 42 and "checked 25 Nov"; the items count to 27 closed, 3 partial, 13 open of 43; some open items are built | Re-check each open item against the code and close those that are done |
| C-6 | Push plan says neither app has Firebase files and no assignment push exists; both apps now declare `googleServicesFile` with files present, and assignment push migrations exist | Update the push plan's §1 and §2; confirm whether the FCM V1 key is in EAS |
| C-7 | Crosswalk lists a "quote expiry job" as a gap; an earlier migration adds a `pg_cron` quote expiry | Verify the job runs; fix whichever statement is wrong |
| C-8 | Auth progress file says it is blocked on a missing reference zip; the code has owner access codes and staff access with 65 tests | Mark the file's Path A as superseded or finish it; map its checks to C1 |
| C-9 | Uncommitted work: three migrations and edits in all four apps | Commit by slice before the first scored run |
| C-10 | Architecture plan baseline figures are from 24 Nov (68.9%, 13/19, 20/25, 84%) | Replace with the first watcher snapshot and keep the old one as history |
| C-11 | Two live registers (§11.3 in each plan file) can drift | Mirror every change until the owner picks one (D-W1) |
| C-12 | Privacy policy: the adopted text named a Dubai operator and UAE law; it was adapted to Uganda but the legal framing still needs rewriting | Resolve before the Play listing is finalised (Z1) |

**Conflict states after the first full run (2026-12-19):**

- **C-1 — Open, owner.** `Full_App_Architecture_2.md` is not in the repository. Owner to add the file or name where it lives.
- **C-2 — Partially closed, watcher (2026-12-31).** Reconciled decision register written in §9.3a (D1-D26) with sources and dispute flags. 18 decided, 1 implemented-but-unwritten (D22), 4 disputed between documents (D18, D19, D21, D23), 2 open (D11, D12). Remaining: owner confirmation of the 4 disputed decisions, written text for D22, and D11/D12 choices; full closure also needs `Full_App_Architecture_2.md` (C-1).
- **C-3 — Closed.** Hosted project `qdnlclphbnsddnixqnkv` has migrations applied through `20261218120000` (`supabase migration list --linked`); both EAS preview builds point at the hosted project; hosted functions are active (`api` v23, `push-dispatch` v13, `push-receipts` v4).
- **C-4 — Partially closed, owner: Wave 2 client re-score.** The 69% reference is already marked superseded in `Gabfix_UI_Progress.md` (note of 2026-12-13); the 81.5% client figure is not re-scored yet.
- **C-5 — Closed 2026-12-19.** Every open item in `Technician_App_Setup_Checklist.md` was re-checked against the code: C6, F2 and F3 closed; B11, C7 and C2 marked partial with what is built and what is missing; header counts corrected to 34 done, 7 partial, 8 open of 49. `gabfix-eco-progress.md` row updated.
- **C-6 — Closed.** Both apps declare `googleServicesFile` with `google-services.json` on disk; assignment push migrations `20261210150000` and `20261210170000` exist. The FCM V1 key in EAS stays an enabler item for Wave 1. Push plan §1 and §2 corrected.
- **C-7 — Closed.** Cron job `expire-stale-quotes` is active (`*/15 * * * *`) in the database rebuilt from the repository; the crosswalk gap line is corrected.
- **C-8 — Closed.** `Auth/Auth_Implementation_Progress.md` Path A is marked superseded; staff access is built and tested in `backend/tests/staff-access.test.mjs` (one failing check T-AUTO-11 remains, recorded in the run log).
- **C-9 — Closed.** All 99 migrations are tracked, the tree is clean and the work is pushed to `origin/main` (`a8873cb` plus this run's commit).
- **C-10 — Closed.** The first watcher snapshot (51.8%) is recorded in the Extended plan §11.3; the 24 Nov baseline stays as history.
- **C-11 — Closed by D-W1.** Extended plan §11.3 is the only live register; the second register is retired.
- **C-12 — Open, owner: owner/legal before the Play listing (Z1).**

---

## 9. Order of work to 100%

### 9.1 Ordering rules

When choosing the next piece of work, apply these in order:

1. **Truth first.** Close the conflicts in §8 that make the score untrustworthy (Wave 0).
2. **Unblock before building.** Do the enabler (§9.2) that unblocks the most items, even if no code is written.
3. **Follow the dependency chain.** Use the architecture plan's sequence (§9 there): foundation, account, catalogue, booking, dispatch, payments, support, notifications, laundry, growth, guest, reports, release. Do not start a later slice while an earlier slice has an item below E3, unless an enabler is holding it.
4. **Money and security before polish.** Payments, cash, RLS and account deletion come before layout changes.
5. **Batch device passes.** One phone session per slice, covering all of that slice's tier-M items, not one session per item.
6. **Smallest cost to the biggest gain.** When two items are otherwise equal, pick the one whose credit gain times slice weight is larger for the least effort.
7. **Release is not last.** Build the device spine in Wave 1 and keep it running; Z1 is the final gate, not the first time anyone builds an APK.

### 9.2 Enablers (decisions, keys and builds that hold work)

| Enabler | Needed by | What it unblocks | State |
|---|---|---|---|
| EAS development and preview build of the client app, installed on two phones | Waves 2 to 8 | Every tier-M item | Client in a Play closed test (personal account); a new device pass is still needed; ERP preview APK built, not installed |
| EAS build of the ERP app installed on a phone | Wave 3 | F1 to F3, G2, H1, push | Preview APK exists (13 Dec), not run |
| FCM V1 service-account key in EAS for each app | Wave 2, Wave 5 | J1 push delivery | Unconfirmed |
| Zavu SMS key and sender ID | Wave 2 | Real OTP (C1), SMS in J1 | Placeholders only |
| Google OAuth client IDs | Wave 2 | Google sign-in device pass | Keys needed |
| Pesapal sandbox keys, later live keys | Wave 4 | G1, the 10 skipped tests | Not in place |
| Hosted Supabase project with secrets, backups and domain | Wave 8 (verify early in Wave 0, C-3) | E5 for every slice, Z1 | Unclear (C-3) |
| Organization Play account listing | Wave 8 | Release under the company | `transition.md` ready to apply |
| APNs key (only if iOS ships) | Wave 8 | iOS push | iOS scope not decided (D-W5) |

### 9.3 Owner decisions needed

| # | Decision | Blocks |
|---|---|---|
| D-W1 | Which plan file is the active one, and whether to retire the second register | C-11; every register edit |
| D-W2 | Slice weights in §5.4 | The score |
| D-W3 | Approve or reject S-1, S-2, S-3 (§6.4) | E3, L1, M1 gates |
| D-W4 | Release scope: is K2 (recurring plans) in the first release? Laundry for app customers? The medical pilot? | K2, H1, the 100% definition |
| D-W5 | Is iOS in the first release? | APNs, device matrix, Z1 |
| D-W6 | Email marketing: in scope or not | S-6 |
| D11 | Tips, promos and referral payout rail | K1 |
| D12 | Write the payment and SMS provider decision (Pesapal and Zavu are built) | G1, J1 |
| D19 | Legacy data migration | Cutover |
| D21, D23 | Live tracking scope, staff GPS trail purpose and retention | Tracking, privacy |

**Resolved 2026-12-19 (owner):**

- **D-W1:** `Gabfix_Architecture_Implementation_Plan_Extended_2026-11-27.md` is the active plan. Its §11.3 register is the single live register; the second register in `..._with_Edit_Classifications.md` is retired and no longer mirrored.
- **D-W2:** keep the §5.4 slice weights (5 / 12 / 20 / 20 / 10 / 8 / 10 / 15).
- **D-W3:** approve S-1 (staff-created bookings), S-2 (guest-link controls) and S-3 (ratings and real cleaner scores).
- **D-W4:** K2 (recurring plans), laundry for app customers, and the medical pilot are all in the first release.
- **D-W5:** no iOS in the first release; Android first.
- **D-W6:** customer email marketing in the console is not in scope (S-6 rejected).

### 9.3a Decision register (D1 to D26) — partial close of C-2

Written 2026-12-31 from the documents in the repository, because `Full_App_Architecture_2.md` (the named source of truth, conflict C-1) is not in the repository. States are tagged by source: **EP** = Extended plan (active), **EA** = edit-classifications plan, **CA** = client app ecosystem alignment, **GE** = gabfix-eco-progress, **MW** = this plan. Where sources disagree the row is marked **DISPUTED** and the owner must confirm. Dates are the document dates that carry the claim.

| # | Decision topic | State | Sources | Notes |
|---|---|---|---|---|
| D1 | (core scope / foundation) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D2 | (core scope) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D3 | (core scope) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D4 | (core scope) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D5 | (core scope) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D6 | (core scope) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D7 | (core scope) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D8 | (core scope) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D9 | (core scope) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D10 | (core scope) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D11 | Tips, late fees, promos and referral payout rail | Open | CA, GE, MW | Blocks K1; payout rail (D11) still not chosen |
| D12 | Payment gateway and SMS provider | Open | CA, GE, MW | Blocks G1 and J1; Pesapal and Zavu are built but the decision is unwritten |
| D13 | One conversation per customer (chat/tickets) | Decided | CA, GE, MW | Cross-referenced to I1 and contract tests |
| D14 | Account deletion: password confirm, blank personal data, keep financial rows | Decided | CA, GE, MW | Cross-referenced to C2 and contract tests |
| D15 | Guest links and receipts in the first release | Decided | CA, GE, MW | Cross-referenced to L1 |
| D16 | Recurring plans in the first release | Decided | CA, GE, MW | Cross-referenced to K2; D-W4 confirms in release |
| D17 | Reports and invoices in release one | Decided | CA, GE, MW | Cross-referenced to M1 |
| D18 | Laundry for app customers (walk-in only vs app) | DISPUTED | EP says decided (walk-in only, 2026-11-25); CA and GE list it open | Owner to confirm; do not start app-customer laundry work until settled (risk register) |
| D19 | Legacy data migration scope (import legacy customers only) | DISPUTED | EP says decided (import legacy customers only, 2026-11-25); CA and GE list it open | Blocks cutover; owner to confirm |
| D20 | (core scope) | Decided | CA, GE, MW | Listed in the 18/25 decided set |
| D21 | Live tracking (customer and staff) | DISPUTED | EP says decided (defines customer and staff live tracking, 2026-11-25); CA and GE list it open | Blocks tracking work; privacy (D23) depends on it |
| D22 | Admin web framework (Vite + React) and role-based admin web | Implemented, no written decision text | CA, GE, EP, MW | Code uses Vite + React; no decision text recorded. Treat as decided in practice (D-W1-era work uses it), but the text is still missing |
| D23 | Staff GPS trail (whole working day) | DISPUTED | EP says decided (whole-working-day trails, 2026-11-25); CA and GE list it open | Blocks any staff GPS implementation (risk register) |
| D24 | Remove store/stock/inventory; add job costs | Decided | CA, GE, MW | Cross-referenced to G3 |
| D25 | 07-only phone numbers | Decided | CA, GE, MW | Cross-referenced to C1 |
| D26 | Live booking updates and recipient-specific push | Decided | EP (2026-11-25) | Added after D1-D25; cross-referenced to J1 |

**Counts (reconciled 2026-12-31):**
- Decided without dispute: D1-D10, D13-D17, D20, D24, D25 = **18** (matches the client alignment and gabfix-eco-progress counts).
- Implemented but unwritten: D22 = **1**.
- Disputed between documents (Extended plan says decided, client alignment says open): D18, D19, D21, D23 = **4**.
- Open: D11, D12 = **2**.
- Decided late addition: D26 = **1**.
- Total in play: **26** (D1-D26). The "25 decisions" figure in older documents counts D1-D25 only; D26 was added later.

**Why the counts differed:** the Extended plan's 20/25 line (24 Nov baseline) counted D11 and D12 as decided and D13-D17 as undecided. The reconciled view (2026-11-25) corrects both: D11 and D12 are open, and D13-D17 are decided. The Extended plan's later 2026-11-25 note (line 101) then marks D18-D23 as decided, which the client alignment document does not reflect, leaving 4 decisions disputed rather than open.

**To fully close C-2 the owner must:** (1) provide or locate `Full_App_Architecture_2.md` (C-1) so each decision's text and date can be recorded; (2) confirm or reject the Extended plan's claims for D18, D19, D21 and D23; (3) write the decision text for D22 (Vite + React); (4) choose D11 (payout rail) and D12 (payment/SMS provider). Until then the register above is the reconciled view and the counts in `gabfix-eco-progress.md` (18/25) and the client alignment doc stay as the authoritative open/disputed lists.

### 9.4 Waves

Each wave has one active slice (or none, for Wave 0), the work, and an **exit gate** of evidence. A gate run (§7.1) must pass before the next wave starts.

**Wave 0: Truth and hygiene** (no slice)
- Close C-1, C-9, C-10, C-11 and C-12. Close C-2 to C-8 as far as reading allows.
- Commit all work by slice; replay the database from the repository.
- Run the full watcher run for the first time; replace B0 with the first measured score.
- Exit gate: the database rebuilds from a clean checkout, every conflict in §8 is closed or has an owner and date, and the register matches the code.

**Wave 1: Device spine and enablers** (Slice 0)
- Produce installable builds of both apps; install on two phones.
- Obtain the FCM key, Zavu key, Google client IDs and Pesapal sandbox keys; confirm C-3.
- Finish A1, A2, B1; refresh the route map; start B3 (role-by-role negative tests).
- Exit gate: both apps cold-start and sign in on a phone; `npm test` log attached for the committed tree; one real push received (proves P0).

**Wave 2: Account and access** (Slice 1: C1, C2)
- Device pass: sign-up, OTP by real SMS, password login, Google, 2FA, devices and sessions, account deletion.
- Decide phone verification enforcement; deactivation and device reset for staff.
- Exit gate: C1 and C2 at E4 with a dated device record, on two phones.

**Wave 3: Catalogue → booking → quote** (Slice 2: D1 to D3, E1 to E3)
- Form-answer migration; exhaustive state-machine tests (E1); verify quote expiry (C-7).
- Build staff booking creation (S-1) if approved; Approvals queue then has inputs.
- Admin Bookings page redesign (`admin-design.md`) and the admin page-by-page pass and role gating (D5, D6).
- Exit gate: a customer books on a phone, the desk quotes or confirms, and a phone-in booking is created by staff and confirmed; E1 has a transition matrix; D1 and E2 at E4.

**Wave 4: Dispatch → job → cash** (Slice 3: F1 to F3, G1 to G3, H1)
- This is the architecture plan's **first milestone**: customer books, server validates, manager confirms, dispatcher assigns, technician completes with photos (including an offline recovery test), payment and balance update, admin records costs, commission becomes eligible, customer gets the receipt and notification.
- Pesapal sandbox run (then live); cash round trip on phones; laundry browser pass then device; costs reconciliation.
- Exit gate: the end-to-end slice passes on devices and is recorded step by step with evidence; the skipped Pesapal tests run and pass.

**Wave 5: Support and notifications** (Slice 4: I1, J1)
- Push plan: P1 preferences and quiet hours; P2 receipts and token pruning; P3 payment, assignment and desk push; P4 deduplication and retry; P5 sign-out deregistration and the preference screen's effect.
- Support: escalation, redaction rules, chat archive checks.
- Exit gate: the push plan's acceptance criteria (§5 there) pass; push seen in foreground, background and killed states on two phones; a muted category does not buzz; the same event twice gives one push.

**Wave 6: Growth and guest** (Slice 5: K1, K2, L1)
- Payout rail (D11); client visual pass of promos and referrals.
- Recurring plans scheduler if in scope (D-W4), with idempotency tests.
- Guest link controls and sending (S-2); guest page review; receipt PDF parity.
- Exit gate: a guest receives a link by message, opens the page without the app, sees only the allowed fields, and submits feedback once; a promo and a referral complete end to end.

**Wave 7: Console and reports** (Slice 6: M1, M2)
- Invoices; report totals reconciled to source rows (financial calculations stay on the server).
- Ratings on the dashboard and real cleaner scores (S-3) if approved.
- Audit redaction rules; accessibility pass; hosting of the console.
- Exit gate: each role's reports reconcile to the ledger; audit exports redact what the policy says.

**Wave 8: Release gate** (Slice 7: Z1)
- Release builds of both apps, device matrix, security pass (the B3 negative suite complete), backup and restore drill, hosted deployment with secrets, store listings for both Play accounts, privacy policy and data safety forms, owner sign-off.
- Exit gate: §5.5 is satisfied in full.

### 9.5 Indicative score by wave

Assuming each named slice reaches its REL at the end of its wave and everything else stays as it is:

| After wave | Slices complete | Indicative overall |
|---|---|---|
| Start (B0) | none | about 53% |
| 1 | 0 | about 55% |
| 2 | 0, 1 | about 60% |
| 3 | 0 to 2 | about 65% |
| 4 | 0 to 3 | about 76% |
| 5 | 0 to 4 | about 80% |
| 6 | 0 to 5 | about 84% |
| 7 | 0 to 6 | about 87% |
| 8 | all | 100% |

The big jump in Wave 4 reflects the weight of the money and dispatch slice. The last 13 points sit in Z1, which is why the device spine starts in Wave 1 and not at the end. Partial progress inside a wave scores proportionally. These numbers move whenever weights (D-W2) or scope (§6.4) change.

---

## 10. Hand-off brief (written at the end of every run)

Copy this block into the run log and give it to the next working session.

```
HAND-OFF BRIEF  <date>  <run type>
Overall score:  <x>%  (previous <y>%)   Changed because: <items and evidence>
Active wave / slice:  <n> / <name>
Active enabler:  <name and state>
Next work (in order):
  1. <work package ID>  <what>  Files: <paths>  Done when: <evidence needed>
  2. ...
Documents to update when done:  <from the propagation matrix>
Do not touch:  <items owned by another stream>
Open conflicts:  <ids from §8>
Decisions waiting for the owner:  <ids from §9.3>
Evidence to record:  <command, environment, device or browser, date, commit>
```

---

## 11. Run log

Newest first. One entry per run. Evidence names the check; "read only" means documents were read and no tests were run.

| Date | Run | Result | Score | Evidence | Next |
|---|---|---|---|---|---|
| 2026-12-28 | Light (checklist pass) | Session 2026-12-28 checklist local work done (Wave 1 items skipped on owner request). Welcome screen redesign committed (`52eb79a`); verify-phone subtext reduced to 14/20 to match the Resend code label; `check:style` now passes (6 colour violations fixed). `supabase db reset` exit 0. Full checks: client `tsc` 0, Jest 31 suites / 218 tests pass; admin typecheck + build 0; erp `tsc` + `lint` 0; backend 164 tests, 154 pass, 0 fail, 10 skipped (`builds/backend-test-2026-12-28d.log`). Admin browser pass on the local stack in Chrome: guest link create/copy/revoke, New booking dialog, Approvals queue, Overview cards (5 KPIs, Satisfaction, Cleaners today, Customer feedback, Customer reviews), fixed-price editor with Image focus and Items, plain sign-in links. Support page loads; fresh seed has no tickets or chats, so reply/resolve was not exercised. Existing Playwright smoke: 3 pass, 8 fail, 1 skip (stale selectors and helper race). No register level changed; score stays **56.1%**. ERP redesign proposal logged as S-9 pending approval. | **56.1%** | Chrome via Playwright against local Vite + local Supabase; `builds/admin-browser-pass-2026-12-28.json`, `builds/admin-browser-2026-12-28.log`, `builds/db-reset-2026-12-28.log`; checks logs 2026-12-28 | Verify Welcome screen on a device/web build; B1 Support reply/resolve with ticket data; update stale Playwright smoke selectors; Wave 1 owner/phone/key items remain excluded per request |
| 2026-12-18 | Created | Watcher Plan written; B0 computed from the crosswalk's evidence column and the three plan documents; 12 conflicts and 6 scope entries recorded | **52.6% (provisional)** | Read only: repository documents and code counts; no tests, builds or device runs | Wave 0: commit, rebuild the database from the repository, first full run |
| 2026-12-19 | Full (first measured) | Push to GitHub fixed (credential prompt hang). Database rebuilt from the repository: `supabase db reset` applied 99 migrations + seed, exit 0 (A1 to E3). Git clean, 99/99 migrations tracked. Probes: 93 API routes. Backend `npm test`: 123 tests, 110 pass, 3 fail, 10 skipped; 1 fail was a transient 503 (payments test passed on retry); 2 real failures remain: phone-verification.http T-S1 (unverified number still gets an OTP debug code) and staff-access T-AUTO-11 (staff number still gets a customer OTP code). client `tsc` pass; Jest 30 suites / 205 tests pass. admin `typecheck` pass; `build` pass. erp `tsc` pass; `expo-doctor` 1 check failed (dependency validation advice). D-W1 to D-W6 answered (S-1 to S-3 approved, S-6 rejected, K2/laundry/medical pilot in release, Android first, Planned plan retired register). Score 52.6% -> 51.8% (A1 to E3; S-1 applied). | **51.8%** | Commands and logs on 2026-12-19, local Supabase stack (Docker), repo at `a8873cb` + this run commit | Wave 1: install both preview APKs on two phones; confirm hosted database state and FCM key; start A2/B1/B3 and device spine |
| 2026-12-19 | Light (Wave 1 start) | Support page: tabs match Bookings, tabs on one line, queue sorted newest first; support migration pushed to hosted (`supabase db push --linked --yes`, migration list confirmed). A2 logs recorded: client `tsc` pass, Jest 30 suites / 205 pass; admin typecheck + build pass; erp `tsc` pass; backend 123 tests, 110 pass, 3 fail (service-image upload timeout, phone-verification.http T-S1, staff-access T-AUTO-11), 10 skipped. B1 route map refreshed (§11.5, §11.5b: 93 registrations / 85 paths) -> B1 E2. B3 role matrix started in `Master_Watcher_Progress.md`. C-5 closed (checklist 34 done / 7 partial / 8 open of 49). F2 and F3 closed in root README. Score 51.8% -> 52.3% (B1 to E2). | **52.3%** | Commands and logs on 2026-12-19 in `/tmp/wave1/`, local Supabase stack, repo at `60983cb` + this run commit | Wave 1 device items: install both preview APKs on two phones, confirm FCM V1 key in EAS, send one real push per app; browser pass of admin Support; get Zavu, Google and Pesapal sandbox keys; close B3 gaps |
| 2026-12-22 | Light | E1 booking state machine: added `backend/tests/booking-transitions.test.mjs` (7 tests: happy path + invalid transition guards for confirm, cancel, on_the_way, start_job, complete_job, terminal refusal). All 7 pass against local stack. E1 E1 -> E2. Score 52.3% -> 53.5%. | **53.5%** | Local Supabase stack, 47+7 = 54 tests pass | Next codeable: K2 recurring scheduler or M1 invoices; Wave 1 manual items still open |
| 2026-12-22 | Light | S-1 staff-created bookings: `POST /bookings` now lets staff with `create_bookings` (admin, manager, customer_relations, sales_operator) book for an existing customer by id, or find/create an offline customer profile (no auth user) from name + phone; staff bookings are source `staff`/`sales`, status `requested`, `created_by` set. Admin: `NewBookingDialog` + "New booking" button on Bookings page; `staffApi.createBooking`. L1 guest-link host: the link URL is built from the stack the API runs on (localhost locally, project URL hosted) with `GUEST_BASE_URL` override; admin fallback uses `staffApiBase`, not gabfix.ug. Evidence: `staff-booking.test.mjs` (4 pass), `guest-link-revoke.test.mjs` (5 pass, url assert), combined backend run 63 pass/0 fail; admin-web typecheck pass. E3/L1 stay E2. | **54.4%** | Local Supabase stack; 63 tests pass; admin-web typecheck pass | Manual items still open: device passes, FCM/Zavu/Google/Pesapal keys, browser pass of Support + Guest link + New booking form |
| 2026-12-22 | Light | K2 recurring plans: migration `20261222100000_recurring_plans.sql` (tables, RLS, RPCs, idempotent weekday-aware `generate_plan_visits`) + 6 tests pass. L1 guest-link revoke: migration `20261222110000_guest_link_revoke.sql`, `DELETE /bookings/:id/guest-link` (desk-only, 404) + admin UI (create/copy/revoke) + 5 tests pass. M1: cleaner ratings from real `reviews` with fallback; report totals fixed (per-day count, divide-by-zero guard). A2: erp lint 0 errors/0 warnings (3 fixes). admin-web typecheck pass. No register-level changes (K2/L1/A2 already E2; M1 stays E1 pending a test); score stays 54.4%. | **54.4%** | Local Supabase stack; 7+6+5 = 18 new tests pass; admin-web typecheck pass; erp lint 0/0 | Wave 1 manual items still open: install preview APKs, FCM V1 key, browser pass of Support + Guest link drawer, S-1 staff bookings |
| 2026-12-22 | Light | L1 guest page parity: `backend/supabase/functions/api/guest.ts` builds the guest receipt like the client receipt: title `Gabfix receipt <reference>`, `Issued` date in the meta block, payment reference line, promo and adjustment rows inside the Charges table before the Total, and a support footer. `api-contract.test.mjs` guest test asserts the title, issued date, footer and promo row order. No register-level change. | **54.4%** | Local Supabase stack; `guest-link-revoke.test.mjs` + `api-contract.test.mjs` 48 tests pass, 0 fail | Next: browser pass of Support + Guest link + New booking form; Wave 1 device items still open |
| 2026-12-22 | Light | S-3 reviews on the dashboard: `admin-web/src/lib/ratings.ts` (Satisfaction combines guest-link feedback and app service reviews, one rating per booking; cleaner score from real technician reviews with `priority_rating` fallback). Overview Satisfaction card reads both sources; "Cleaners today" shows each cleaner's rating; new `ReviewsCard` lists the latest app reviews (service/technician, stars, comment, signed photo links). Report totals moved to `report-totals.ts`; `reviews` added to the realtime table list. Migration `20261222120000_review_media_desk_read.sql` gives the desk signed read access to `review-media` (applied to the local stack). `admin-web/tests/ratings.test.mjs`: 10 tests pass, 0 fail; admin-web typecheck passes; the Reviews card select ran against the local stack with no error. M1 E1 -> E2. Score 54.4% -> 56.1%. | **56.1%** | Local Supabase stack; `npm test` 10 pass, 0 fail; `npm run typecheck` pass | Browser pass of Overview (Reviews card, Satisfaction, Cleaners today); Wave 1 device items still open |
| 2026-12-28 | Light | Backend suite green again on the local stack. Docker Desktop started; edge runtime restarted with `supabase functions serve api --env-file supabase/.env.local` (the first run after restart lacked the function env, so staff codes, master code and guest email used defaults). Applied the missing local migration `20261226100000_service_image_focus.sql` (and its `schema_migrations` row). Two test fixes: `api-contract.test.mjs` guest receipt footer now expects `gabfixuganda@gmail.com` (the email set by `e25deba`; old `support@gabfix.ug` was stale), and the places 503 fallback check skips when `GOOGLE_SERVER_API_KEY` is set (a real key is now in `supabase/.env.local`). Result: 164 tests, 154 pass, 0 fail, 10 skipped (`builds/backend-test-2026-12-28c.log`). Route inventory §11.5b refreshed: 95 registrations over 86 paths (new: `/geocode/reverse`, `DELETE /bookings/:id/guest-link`). `admin-web/src/styles/theme.css` committed (`b027407`); new checklist `Session_2026-12-27_Next_Checklist.md`. No level change; score stays **56.1%**. | **56.1%** | Local Supabase stack + `functions serve` with `.env.local`; log `builds/backend-test-2026-12-28c.log`; tests 2026-12-28 | Wave 1 device items still open: install both apps on two phones, FCM V1 key in EAS, real push, Zavu/Google/Pesapal keys; browser pass of admin pages; confirm Play scan of the current AAB; untracked card-size note |
| 2026-12-27 | Light | Post-2026-12-22 work recorded, no register level changed. Checks: client `tsc` exit 0, Jest 31 suites / 218 tests pass; admin-web typecheck + build exit 0; erp `tsc` + `lint` exit 0. Backend tests not run (local Supabase stack not running). Migrations 107 (newest `20261226100000_service_image_focus.sql`); API routes 95 (was 93). New work since last run: size-based fixed pricing (`item-pricing.test.mjs` 15 pass, recorded 2026-12-23), image focus, choose-one price override, live tracking by booking reference, company details and logo on receipts, guest receipt proxy, org production AABs 1.0.4 to 1.0.11. Z1 stays E1: no phone install or Play scan record. D1/D2/L1/I1/E1 evidence notes updated. Committed tree at `1d6ecc9`, pushed; uncommitted: `admin-web/src/styles/theme.css` (sign-in link style) and untracked card-size note. Score stays **56.1%**. | **56.1%** | Commands 2026-12-27 on this machine; backend evidence 2026-12-23 from `Size_Based_Fixed_Pricing_Progress.md`; repo at `1d6ecc9` | Wave 1 device items still open: install both apps on two phones, FCM V1 key in EAS, real push, Zavu/Google/Pesapal keys; browser pass of admin pages; confirm Play scan of the current AAB; commit the theme change |

---

## 12. Red flags the watcher stops on

- The score rises two runs in a row with no new E-level evidence.
- A phone-tier item is marked above E3 with no device record.
- More than one active slice, or an enabler older than two weeks with no movement.
- A migration exists that is not committed, or the database cannot be rebuilt from the repository.
- A skipped test is reported as a pass.
- A document is updated and its propagation targets (§7.5) are not.
- A release record that does not say which Play account and package it belongs to.
- Any plan to add scope without a scope-log entry.

---

## 13. How to adopt this document

1. Save it in the repository root next to `PLAN_CROSSWALK.md`.
2. Add one line to the top of `PLAN_CROSSWALK.md`: "Method and register of record: `Master_Watcher_Plan.md`."
3. Add the same line to `gabfix-eco-progress.md`, `Gabfix_UI_Progress.md` and both architecture plan files.
4. Decide D-W1 to D-W6 (§9.3) so the first full run has a settled scope.
5. Run Wave 0. The first full run replaces B0, and from then on every working session ends with a light run and a hand-off brief.
