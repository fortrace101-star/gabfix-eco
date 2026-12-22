# Master Watcher Progress

**Created:** 2026-12-18
**Purpose:** Track the implementation of `Master_Watcher_Plan.md`.

## Master Watcher implementation

| Step | Status | Evidence | Notes |
|---|---|---|---|
| Adopted `Master_Watcher_Plan.md` in the repository root | Done | File present at repository root | Plan saved |
| Added method line to `PLAN_CROSSWALK.md` | Done | Top of `PLAN_CROSSWALK.md` references `Master_Watcher_Plan.md` | Adoption step 2 |
| Created this progress document | Done | `Master_Watcher_Progress.md` | Dedicated tracker |
| Add method line to `gabfix-eco-progress.md` | Done | Top of file updated | Adoption step 3 |
| Add method line to `Gabfix_UI_Progress.md` | Done | Top of file updated | Adoption step 3 |
| Add method line to both architecture plan files | Done | Method line added near the top of each plan file | Adoption step 3 |
| Resolve owner decisions D-W1 to D-W6 | Done 2026-12-19 | Recorded in `Master_Watcher_Plan.md` §9.3 | Extended plan active and second register retired; weights kept; S-1 to S-3 approved; S-6 rejected; K2, laundry and medical pilot in release; Android first |
| Wave 0: commit all work by slice | Done | Commits `0a31eae`, `89165a8`, `b6fd53a`, `1261bed`, `a8873cb` pushed to `origin/main` | Push fixed on 2026-12-19 (credential prompt was the hang) |
| Wave 0: rebuild the database from the repository | Done 2026-12-19 | `supabase db reset` applied 99 migrations + seed, exit 0 | Local Supabase stack (Docker Desktop started) |
| Wave 0: first full watcher run | Done 2026-12-19 | `Master_Watcher_Plan.md` §11 run log row | Measured score 51.8% (B0 was 52.6% provisional); A1 E3; S-1 applied |
| Wave 0: close conflicts C-1 to C-12 | Mostly closed | `Master_Watcher_Plan.md` §8 conflict states | Closed: C-3, C-6, C-7, C-8, C-9, C-10, C-11. Open with owner and date: C-1 (owner), C-4 (Wave 2 re-score), C-5 (Wave 1 setup pass), C-12 (legal, before Z1); C-2 partial (one decision table) |
| EAS client preview APK | Done | https://expo.dev/artifacts/eas/Ca1gNjPsHXBSLIcALZXf-t8KoZxIE3SnT_nmczLjmTU.apk | Build finished 2026-12-18. Downloaded to `builds/gabfix-client-preview-2026-12-18.apk` (115 MB, ZIP verified) |
| EAS ERP preview APK | Done | https://expo.dev/artifacts/eas/Yu44B5fEsu4aRkV9_i4g6mys2V11VAhddrdEuwTuF-E.apk | Build 28deb3d0 finished 2026-12-19 01:58. Downloaded to `builds/gabfix-erp-preview-2026-12-19.apk` (114 MB, ZIP verified). Move `android/` out of the folder before a build to cut the archive to 292 MB |
| Push restore (local stack) | Done 2026-12-19 | `backend/scripts/enable-local-push.sql` run; two test notifications reached local `push-dispatch` and Expo | After `db reset`, local notifications posted to the hosted URL with the local secret (401). Client app now asks for permission on first signed-in launch |
| Support page redesign (`support.md` phases 1 and 2) | Done (code + build) 2026-12-19 | Migration `20261219100000_support_ticket_read_state.sql` applied locally + SQL checks, then pushed to hosted `qdnlclphbnsddnixqnkv` 2026-12-19; admin-web typecheck + build pass; filter tabs use the Bookings tab style, sit on one line and the queue is sorted newest first | Not viewed in a browser. Progress kept in `support.md` §11 |
| Wave 1: A2 test logs | Done 2026-12-22 | client `tsc` pass, Jest 30 suites / 205 tests pass; admin `typecheck` + `build` pass; erp `tsc` pass, erp `lint` 0 errors (3 warnings), erp `expo-doctor` 20/20 pass; backend `npm test` 47 tests (b3 + phone-verification + staff-access), 47 pass, 0 fail | Fails: none. T-S1 and T-AUTO-11 pass when the function is served with `supabase/.env.local` (2026-12-22). erp lint/doctor now recorded |
| Wave 1: B1 route map refresh | Done 2026-12-19 | Extended plan §11.5 and §11.5b refreshed: 93 registrations over 85 distinct paths; every route family covered in the table | B1 moved E1 -> E2 |
| Wave 1: B3 role matrix start | Started 2026-12-19 | Matrix below built from `backend/tests/*.test.mjs` | Gaps listed below |
| Wave 1: C-5 setup pass | Closed 2026-12-19 | `Technician_App_Setup_Checklist.md` re-checked: C6, F2, F3 closed; B11, C7, C2 marked partial with notes; counts 34 done, 7 partial, 8 open of 49; `gabfix-eco-progress.md` row updated | F1 blocked on C-1 (`Full_App_Architecture_2.md` missing) |

### B3 role-by-role negative matrix (closed 2026-12-22)

Evidence: automated tests in `backend/tests/` and RLS/policy names. Gaps closed with `backend/tests/b3-negative-matrix.test.mjs` (4 new tests, all passing).

| Object / route | Customer vs other customer | Customer vs staff | Staff role limits | Technician limits | Anon | Evidence |
|---|---|---|---|---|---|---|
| Bookings and media | Denied | Owner or desk only | Manager/admin dispatch RPCs | Own assigned jobs only | Denied | `api-contract` RLS tests 699+, booking media tests |
| Receipts | Wrong customer 403 | Owner or desk | Desk-issued only to booking customer | No | Denied | `api-contract` receipts test 714 |
| Payments / intents / wallet | Own intents and numbers only | Booking owner or desk | Refund/reconcile gated | No | Webhook needs HMAC | `api-contract` wallet + payments tests |
| Support tickets / chats | Own threads only | Own or desk | Desk writes reply and status | No | Denied | `api-contract` support tests 752+ |
| Notifications / device tokens | Own rows only | Own rows only | Own rows only | Own rows only | Denied | `api-contract` notifications + sessions tests |
| Audit, desk settings, rate card | Denied | Denied | Owner/admin only; manager writes rate card | No | Denied | `api-contract` audit / settings / rate card tests |
| Technician actions (status, cash, inspections) | No | Desk RPCs | Manager/admin assign | Capability-gated RPCs | Denied | `api-contract` technician actions + `multi-role-e2e.sql` |
| Staff auth / owner codes | n/a | Staff cannot use customer routes | Owner-only code issue and member list | Invite-bound sign-up | Anon denied | `staff-access` tests; T-AUTO-11 passing |
| Phone verification | n/a | Own number only | Desk verification | Own number only | Anon denied | `phone-verification.http.test.mjs` (T-S1 passing) |
| Guest links | Token scoped to one booking | Desk issues only | Desk issues only | No | 404 for wrong token | `b3-negative-matrix.test.mjs` |
| Promo codes | Denied write | Desk writes | Owner/manager writes | No | Denied | `b3-negative-matrix.test.mjs` |
| Direct table reads (profiles, payments, addresses) | Own rows only | Role-scoped | Role-scoped | Role-scoped | Denied | `b3-negative-matrix.test.mjs` |
| Staff RPCs (assign, set active, verify) | Denied | Capability-gated | Capability-gated | Capability-gated | Denied | `b3-negative-matrix.test.mjs` |

**B3 gaps closed:** guest link token scoping, promo writes by customer, direct table reads per role, customer attempt on staff RPCs matrix. T-S1 and T-AUTO-11 both pass (function must be served with `supabase/.env.local`).

### Hand-off brief

```
HAND-OFF BRIEF  2026-12-22  light
Overall score:  52.3%  (previous 52.3%)
Changed because: B3 gaps closed (4 new tests in b3-negative-matrix.test.mjs, all pass);
  T-S1 and T-AUTO-11 now pass when the function is served with supabase/.env.local.
Active wave / slice:  Wave 1 / Slice 0 (device spine and enablers)
Active enabler:  Preview APKs built and downloaded (client + ERP), not installed on a phone;
  FCM V1 key in EAS still unconfirmed
Next work (in order):
  1. Install both preview APKs on two phones and sign in (cold start check)
  2. Confirm the FCM V1 key in EAS; test one real push on each app
  3. Get Zavu SMS, Google OAuth client IDs and Pesapal sandbox keys (close C-3 checks)
  4. Browser pass of admin Support (hosted migration applied; tabs, sorting, read state, realtime)
Documents to update when done:  Master_Watcher_Progress.md and the ledgers named in §7.5
Do not touch:  feature work outside Wave 1 at the same time
Open conflicts:  C-1 (owner), C-2 (partial), C-4 (Wave 2), C-12 (legal before Z1)
Decisions waiting for the owner:  D11, D12, D19, D21, D23
Evidence to record:  device install record, push receipt on a phone, browser pass of the Support page
```
