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
| Support page redesign (`support.md` phases 1 and 2) | Done (code + build) 2026-12-19 | Migration `20261219100000_support_ticket_read_state.sql` applied locally + SQL checks; admin-web typecheck + build pass | Not viewed in a browser; not pushed to hosted DB yet. Progress kept in `support.md` §11 |

### Hand-off brief

```
HAND-OFF BRIEF  2026-12-19  full
Overall score:  51.8%  (previous 52.6% provisional)
Changed because: A1 moved to E3 (database rebuilt from repository, 99 migrations + seed);
  S-1 approved by D-W3 (E3 falls to E2). No other item level changed.
Active wave / slice:  Wave 1 / Slice 0 (device spine and enablers)
Active enabler:  Preview APKs built and downloaded (client + ERP), not installed on a phone;
  FCM V1 key in EAS still unconfirmed
Next work (in order):
  1. Install both preview APKs on two phones and sign in (cold start check)
  2. Confirm the hosted database state and the FCM V1 key; test one real push on each app
  3. A2/B1/B3: record per-app test logs, refresh the route map (93 routes), start role negative tests
  4. Push the Support migration to the hosted project and do a browser pass of admin-web Support
Documents to update when done:  Master_Watcher_Progress.md and the ledgers named in §7.5
Do not touch:  feature work outside Wave 1 at the same time
Open conflicts:  C-1 (owner), C-2 (partial), C-4 (Wave 2), C-5 (Wave 1), C-12 (legal before Z1)
Decisions waiting for the owner:  D11, D12, D19, D21, D23
Evidence to record:  device install record, push receipt on a phone, test logs with commit,
  browser pass of the Support page
```
