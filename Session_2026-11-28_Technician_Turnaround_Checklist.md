# Session 2026-11-28 — Technician turnaround rule (30 minutes)

Legend: `[x]` built and checked · `[~]` built, runtime not checked · `[ ]` open.

## Scope

A technician may only take a job when they have no assignment in that window, or when the previous
job's expected completion is at least 30 minutes before the new start (and the next job starts at
least 30 minutes after the new finish). The desk assigns through `assign_technician`, so that RPC is
the authoritative gate; the customer schedule (`GET /availability`) and fixed-price booking creation
mirror the same buffer so a customer cannot pick a slot the desk would have to refuse.

## Build

- [x] **Schema/rule.** `20261128200000_technician_turnaround.sql`: a
      `technician_turnaround_interval()` constant (30 minutes) and a
      `technician_schedule_conflict()` reader that ignores removed assignments and cancelled
      bookings, then `assign_technician` raises a readable conflict error before writing.
- [x] **Availability API.** `GET /availability` drops a slot when an existing assignment is within
      30 minutes of it; removed assignments and cancelled bookings do not block.
- [x] **Booking capacity.** Fixed-price `POST /bookings` uses the same buffered count, so a
      sold-out turnaround window answers `slot_unavailable` instead of confirming an impossible job.
- [x] **Tests.** `backend/tests/api-contract.test.mjs`: assignment inside the buffer is refused with
      the existing reference, exactly 30 minutes later is accepted, the closest slot is unavailable
      and the next slot is bookable, and `POST /bookings` refuses the buffered slot. Probe rows are
      deleted afterwards.
- [x] **Docs.** This checklist, `Gabfix_Next_Checklist.md`, `gabfix-eco-progress.md`, and the
      architecture plan's dispatch notes record the rule and its checked boundaries.

## Verification

- [x] Applied with `psql -f` (exit 0; functions and grant created).
- [x] `cd backend && npm test` — **20/20** pass, including the new turnaround case (the focused run
      also passed before the full suite).
- [x] `GET /health` — 200 while the edited function served the new test.
- [x] Symmetric "before" case covered: a staff booking ending 10 minutes before an existing
      09:15 start is refused, so the buffer applies on both sides of a job.

## Still open

- [ ] The ERP Schedule screen shows assignments, not availability; it does not need the buffer today.
- [ ] A configurable turnaround (per skill or per technician) is not in scope; 30 minutes is a
      single constant on both sides.
- [ ] Seed data contains historical back-to-back assignments; they are left untouched because the
      rule is enforced on new assignments.
