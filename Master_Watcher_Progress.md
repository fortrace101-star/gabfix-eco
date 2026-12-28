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
| Light watcher run 2026-12-27 | Done 2026-12-27 | `Master_Watcher_Plan.md` §11 run log row | No register level changed; score stays 56.1%. Checks: client `tsc` 0, Jest 31/218 pass; admin typecheck + build 0; erp `tsc` + `lint` 0; backend not run (stack down) |
| Light watcher run 2026-12-28 | Done 2026-12-28 | `Master_Watcher_Plan.md` §11 run log row | Backend tests on the local stack: 164 tests, 154 pass, 0 fail, 10 skipped (`builds/backend-test-2026-12-28c.log`). Route inventory §11.5b refreshed (95 / 86 paths). `theme.css` committed `b027407`; two env-dependent test fixes. Score stays 56.1% |
| Checklist pass 2026-12-28 | Done 2026-12-28 | `Session_2026-12-28_Next_Checklist.md`; `Master_Watcher_Plan.md` §11 run log row | Welcome screen redesign committed `52eb79a`; verify-phone subtext reduced to 14/20; `check:style` passes; `supabase db reset` exit 0; client Jest 31/218, admin typecheck + build, erp tsc + lint and backend 154 pass / 0 fail / 10 skipped all pass. Admin local browser pass: guest link, New booking dialog, Approvals, Overview cards, pricing/image focus, plain sign-in links; Support reply/resolve not exercised (no seed tickets). ERP redesign proposal S-9 pending approval. Score stays 56.1% |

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

### Wave work since 2026-12-22 (E1, K2, L1, M1, A2)

| Item | What landed | Evidence | Status |
|---|---|---|---|
| E1 | `backend/tests/booking-transitions.test.mjs` — 7 tests: happy path plus invalid-transition guards for confirm, cancel, on_the_way, start_job, complete_job and terminal refusal. All pass against the local stack | 7/7 pass | E1 now E2 (67%) |
| K2 | Migration `20261222100000_recurring_plans.sql` (plan_frequency/plan_status, recurring_plans, plan_visits, RLS, RPCs create/pause/resume/end/skip/generate, idempotent and weekday-aware) plus `backend/tests/recurring-plans.test.mjs` (6 tests, all pass) | 6/6 pass | K2 now E2 (67%) |
| L1 revoke | Migration `20261222110000_guest_link_revoke.sql` (`guest_link_revoke` RPC, idempotent) and `DELETE /bookings/:id/guest-link` in the API (desk-only, 404 when no link); `backend/tests/guest-link-revoke.test.mjs` (5 tests: create, revoke, idempotent, 404, 403) all pass | 5/5 pass | L1 now E2 (67%) |
| L1 admin UI | `admin-web/src/lib/staff-api.ts` gained `createGuestLink`/`revokeGuestLink`; `admin-web/src/components/BookingDetailsDialog.tsx` gained a Guest link section (create/copy/revoke, hidden for cancelled bookings); admin-web typecheck passed | `npm run typecheck` pass | L1 now E2 (67%) |
| M1 ratings | `admin-web/src/lib/queries.ts` fetches `reviews` (`target_type='technician'`) and computes per-technician average rating, falling back to `3.8 + priority_rating*0.2` when no reviews; admin-web typecheck passed | `npm run typecheck` pass | M1 ratings gate met |
| M1 totals | `admin-web/src/pages/Reports.tsx` uses the real per-day booking count in the revenue CSV and guards completion-rate divide-by-zero; admin-web typecheck passed | `npm run typecheck` pass | M1 totals gate met |
| A2 | `erp-app/src/app/(app)/support/index.tsx` removed unused `profile`/`useAuth`; `erp-app/src/features/generic/home.tsx` removed unused `StatDivider`; `erp-app/src/lib/notifications.tsx` memoised `rows`/`unread` and fixed deps. `npx expo lint` now 0 errors, 0 warnings | `npx expo lint` 0/0 | A2 lint gate met |

| S-1 staff bookings | `backend/supabase/functions/api/index.ts`: `POST /bookings` accepts staff with `create_bookings` (admin, manager, customer_relations, sales_operator). They pass `customerId` for an existing customer, or `customerName` + `customerPhone` to find/create an offline customer profile (no auth user). Staff bookings get source `staff`/`sales`, status `requested`, `created_by` set, and `customer_name`/`customer_phone` frozen on the row (Approvals reads them directly). Admin: `NewBookingDialog.tsx` + "New booking" button on Bookings page + `staffApi.createBooking`; App passes `onCreated={refresh}` and `notify` | `backend/tests/staff-booking.test.mjs` (4 tests pass); admin-web typecheck pass | E3 stays E2 (needs browser pass) |
| L1 guest-link host | `POST /bookings/:id/guest-link` now returns `url` built from the host the API runs on (`PUBLIC_STACK_URL` = `http://127.0.0.1:54321` locally, project URL hosted; `GUEST_BASE_URL` overrides). Admin `BookingDetailsDialog` fallback uses `staffApiBase`, not `gabfix.ug` | `guest-link-revoke.test.mjs` asserts the url starts with the local stack host, never contains `gabfix.ug`, and the generated URL returns the guest page with the booking reference (5 pass) | L1 stays E2 |

| L1 guest page parity | `backend/supabase/functions/api/guest.ts`: guest receipt now matches the client receipt: title `Gabfix receipt <reference>`, `Issued` date in the meta block, payment reference line, promo and adjustment rows inside the Charges table before the Total, and a support footer. `api-contract.test.mjs` guest test asserts the title, issued date, footer and promo row order | `guest-link-revoke.test.mjs` + `api-contract.test.mjs` 48 tests pass, 0 fail | L1 stays E2 |
| S-3 reviews on dashboard | `admin-web/src/lib/ratings.ts` (Satisfaction combines guest-link feedback and app service reviews, one rating per booking; cleaner score from real technician reviews with priority fallback); Overview Satisfaction card reads both sources, "Cleaners today" shows each cleaner's rating, new `ReviewsCard` lists the latest app reviews with stars, comment and signed photo links; `admin-web/src/lib/report-totals.ts` holds the report totals; migration `20261222120000_review_media_desk_read.sql` lets the desk sign review photo links | `admin-web/tests/ratings.test.mjs` 10 tests pass, 0 fail; admin-web typecheck pass; Reviews select ran on the local stack with no error | M1 now E2 (67%) |

**Decisions recorded (M1):** no new admin invoice page is built; the client receipt PDF (`client-app/src/lib/receipt-export.ts`) is the invoice of record. L1 "send guest link by SMS/email" stays blocked on Zavu/keys.

### Work since 2026-12-22, second pass (2026-12-23 to 2026-12-26)

| Item | What landed | Evidence | Status |
|---|---|---|---|
| D1 | Size-based fixed pricing: migration `20261223100000_service_options.sql`, `item-pricing.test.mjs` 15/15, client Jest 218/218 (tracker `Size_Based_Fixed_Pricing_Progress.md`) | 2026-12-23 records: backend 154 pass, 10 skipped; client/admin/erp checks pass | D1 stays E3 (device pass needed) |
| D1 | Per-service image focus (top/center/bottom): migration `20261226100000_service_image_focus.sql`, admin picker, API field, card crop | Commit `0f10895` | D1 stays E3 |
| D2 | Choose-one options can set a price that replaces the service price: form builder, app preview, booking API | Commit `6a7b217` | D2 stays E2 (browser pass needed) |
| L1 | Company name, contact and signature block plus Gabfix logo on receipts; guest receipt served through an admin-web proxy function | Commits `cde0fac`, `5e2514f`, `e25deba`, `134d3a3`, `f2cb4e1` | L1 stays E2 (browser/device visual check needed) |
| E2 / tracking | Live tracking lookup by booking reference; route progress and ETA derived; real map when the native module is present; Google Maps/Places/geocoding | Commits `64b47e7`, `2ea617b`, `91c905c`, `89404e7` | No register change (D21 scope still open) |
| D1 | Justlife-style service cards: shared 1.96:1 card, sideways category rows, two-column popular grid | Commits `162661e`, `291ffe7`, `96be5d2` | No register change |
| Z1 | Org-account production AABs built up to 1.0.11 (versionCode 9), plus earlier 1.0.4 to 1.0.10; session-expired modal hidden on public screens; Room/WorkManager R8 crash fix | `builds/gabfix-org-production-v1.0.11.aab` and sibling files; commits `4b56bf5`, `765402c` | Z1 stays E1; no phone install or Play scan record |
| A2 | Re-run 2026-12-27: client `tsc` 0, Jest 31 suites / 218 tests pass; admin typecheck + build 0; erp `tsc` + `lint` 0 | Local run 2026-12-27 | A2 stays E2; backend not run (local stack down) |

Open notes: route inventory §11.5b refreshed 2026-12-27 (95 registrations over 86 paths; new: `/geocode/reverse`, `DELETE /bookings/:id/guest-link`). `admin-web/src/styles/theme.css` committed 2026-12-28 (`b027407`). Card-size note `GabFix service cards Justlife card size.md` is still untracked. Backend suite green 2026-12-28: 154 pass, 0 fail, 10 skipped; needs the function served with `--env-file supabase/.env.local`.

### Hand-off brief

```
HAND-OFF BRIEF  2026-12-27  light
Overall score:  56.1%  (no change)
Changed because: no register level moved. Post-2026-12-22 work recorded: size-based fixed
  pricing (+15 tests, 2026-12-23), image focus, choose-one price override, live tracking by
  reference, company details and logo on receipts, guest receipt proxy, org production AABs
  up to 1.0.11, Justlife-style service cards. Checks 2026-12-27: client tsc 0 + Jest 31/218
  pass; admin typecheck + build 0; erp tsc + lint 0. Backend not run (local stack down).
Active wave / slice:  Wave 1 / Slice 0 (device spine and enablers); code work in Waves 3/5/6 done
Active enabler:  Org production AABs built (up to 1.0.11), none recorded as installed on a
  phone; FCM V1 key in EAS still unconfirmed; Zavu/Google/Pesapal keys still missing
Next work (in order):
  1. Install both apps on two phones and sign in (cold start check) — still the Wave 1 gate
  2. Confirm the FCM V1 key in EAS; test one real push on each app
  3. Get Zavu SMS, Google OAuth client IDs and Pesapal sandbox keys (close C-3 checks)
  4. Confirm the Play scan of the current org AAB and record the track, package and version
  5. Browser pass of admin Support, Guest link drawer, New booking form, Overview cards and the size-based pricing editor
  6. Commit the uncommitted admin-web theme.css change and the untracked card-size note
  7. Backend tests on a running local stack (last recorded 2026-12-23: 154 pass, 10 skipped)
  8. Refresh the route inventory §11.5b (95 registrations, was 93)
Documents to update when done:  Master_Watcher_Plan.md run log row (added), Master_Watcher_Progress.md (this file), extended plan §11.5b route inventory
Do not touch:  feature work outside the active wave at the same time
Open conflicts:  C-1 (owner), C-2 (partial), C-4 (Wave 2), C-12 (legal before Z1)
Decisions waiting for the owner:  D11, D12, D19, D21, D23; S-8 scope entry pending approval
Evidence to record:  device install record, push receipt on a phone, Play scan record, browser pass
```
