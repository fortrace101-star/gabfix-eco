# Session 2026-11-30 — Laundry operator workspace (H1 / D18)

Legend: `[x]` built and checked · `[~]` built, runtime not checked · `[ ]` open · `[!]` blocked in this environment.

## Scope

Close the last unbuilt workstream in the plan register: the laundry operator workspace, exactly as
**D18** confirmed it (walk-in only, no app-customer laundry, no guest link, no VAT, no commission or
job costs). The base schema already exists (`laundry_orders`, `equipment`, `machine_logs`, the
`payments.laundry_order_id` link and `is_laundry_staff()` RLS); this session extends it with order
lines, a shop price list, an independent `LDY-00001` reference, derived totals and a ticket, then
builds the ERP screens the operator uses all day.

Architecture precedence: `Gabfix_Architecture_Implementation_Plan_with_Edit_Classifications.md`
§6 Workstream H, §7 laundry home, §9 phase 9, §11.3 H1, and the Extended addendum §15.5 (D18).
Where this checklist and the architecture disagree, the architecture wins and this file is corrected.

Working invariants:

- The Client App gets **no** laundry-order list, entry point or status pushes. The at-home
  “Laundry and ironing” booking add-on stays untouched.
- The laundry operator writes; manager and admin are **read-only** for laundry data.
- Order number `LDY-00001` is separate from booking references (`GBX-…`) and starts at 1.
- Paid and balance are derived from payment rows; payment never changes the order stage.
- Saved line prices are immutable for that order; a price-list change affects new orders only.
- No inventory, stock, purchasing or tool checkout (D24).
- Laundry cash is excluded from technician cash handover and commission.

## Recon (do first, record findings)

- [x] **R1.** Confirm the live shape of `laundry_orders`, `equipment`, `machine_logs`, the laundry
      payment policy and `is_laundry_staff()` in the local database; note which D18 fields are missing
      (expected: reference, notes, promised time, weight, piece count, ready stamp, lines, price list,
      stage history).
- [x] **R2.** Confirm there is no Client App laundry route or store; grep `client-app` for
      `laundry` and record that only category copy/add-on references exist.
- [x] **R3.** Confirm the seeded operator account (`laundry@gabfix.ug` / `gabfix2026`) signs in to the
      ERP and which tabs it currently sees (Home/Profile only).
- [x] **R4.** Confirm the local edge function is healthy (`GET /functions/v1/api/health` 200) and the
      stack is up before any migration is applied.

## Build — backend

- [x] **B1. Schema and numbering.**
      `backend/supabase/migrations/20261130100000_laundry_workspace.sql`:
      - `laundry_orders` gains `reference text unique not null`, `notes`, `promised_at`,
        `weight_kg`, `piece_count`, `ready_notified_at` (keep `picked_up_at`/`delivered_at`).
      - `laundry_order_lines`: order FK (cascade), description, quantity > 0, unit (`kg`/`item`),
        unit price ≥ 0, amount ≥ 0, position, timestamps.
      - `laundry_price_list`: name, unit, unit price, active, sort order; seed a few shop items for
        local/dev use only.
      - `laundry_order_events`: order FK, `laundry_status`, note, actor, created_at, so stage history
        is traceable.
      - `laundry_order_ref_seq` + `new_laundry_reference()` returning
        `'LDY-' || lpad(nextval(...)::text, 5, '0')`; set it as the column default and backfill any
        existing rows without reusing numbers.
      - Tighten write policies to `laundry_operator` only on orders, lines, price list, events and
        machine logs; manager/admin (and the existing desk read) keep `select`. Payments for laundry:
        insert by the operator, read by operator + desk. Leave the linked-customer read policy alone
        because no client surface uses it.
      - Regenerate `erp-app/src/lib/database.types.ts` (and `admin-web` only if its read path changes).
- [x] **B2. Server operations (security definer, role-checked).**
      `laundry_order_summary` view/function returning total, paid, balance, part-paid flag, customer
      label and promised time from lines and payment rows; and:
      - `laundry_create_order(walk-in name/phone or customer, notes, promised_at, weight_kg,
        piece_count, lines)` → creates the order, snapshots each line, returns the reference and
        totals.
      - `laundry_update_order(order, lines, …)` → replaces lines only while the order is not
        `delivered`; recomputes totals server-side.
      - `laundry_set_stage(order, status, note)` → forward-only through
        received → washing → drying → ready → delivered (delivered terminal), appends an event.
      - `laundry_record_payment(order, amount, method, note)` → writes a `payments` row linked to the
        laundry order, refuses over-balance, leaves the stage unchanged.
      - `laundry_ticket(order)` → the ticket payload (shop name/phone, reference, customer, lines,
        total, paid, balance, promised time, part-paid state). No VAT, no technician, no guest token.
      Totals are never accepted from the client.
- [x] **B3. Receipt core.** Add one receipt renderer used by the ticket (HTML → PDF), structured so
      the booking receipt work in L1 can share it next session; laundry output carries no VAT line
      and no booking fields.

## Build — ERP app

- [x] **A1. Data layer.** `erp-app/src/lib/laundry.ts`: typed reads for orders, summaries, price list
      and equipment, plus the RPC calls. A `laundry` tab is visible to `laundry_operator`; manager and
      admin reach the same screens read-only. Keep the six-tab density rule (A10) in mind — the
      laundry role should see Home, Laundry, Profile (Machines and Prices live inside Laundry).
- [x] **A2. Laundry home.** `src/app/(app)/laundry/index.tsx`: orders grouped by stage with counts,
      search by reference/customer/phone, today's promised orders and a Ready queue. Home gains a
      “Shop laundry” card for the operator with the same counts.
- [x] **A3. New/edit order.** `laundry/new.tsx` (+ edit path): walk-in name and phone (or linked
      customer for phone orders), notes, promised time, weight/pieces, line editor with quantity,
      unit, price-list picker and custom line, live total; save through the RPC and show the
      server-assigned `LDY-` reference.
- [x] **A4. Order detail.** `laundry/[id].tsx`: identity, reference, promised time, lines, derived
      total/paid/balance (part-paid label), payment history and a record-payment action, stage
      stepper with sequential actions, notes, and the ticket action.
- [x] **A5. Price list + machines.** `laundry/prices.tsx` for operator CRUD (name, unit, price,
      active); `laundry/machines.tsx` lists equipment with status/service-due and start/stop actions
      writing `machine_logs`. Manager/admin see both read-only.
- [x] **A6. Ticket and Ready message.** Ticket renders the shared receipt HTML and shares/prints a
      PDF (`expo-print` + `expo-sharing` added to `erp-app`, matching the client pattern; web opens a
      print view). When the stage becomes Ready, “Send ready message” opens WhatsApp/SMS with shop
      name, reference, balance and opening hours prefilled; mark it sent only after the operator
      taps, and never show it as automatically delivered.

## Verification

- [x] **V1.** `cd backend && npm test` — new laundry case(s): walk-in order with several lines gets
      a server total, price override is stored, a part payment updates paid/balance and leaves the
      stage, skipped/backward stage is refused, delivered is terminal, `LDY-` format and uniqueness,
      over-balance payment refused, ticket payload has no VAT/technician/guest fields, manager insert
      refused (403) while manager read succeeds, customer create refused. Probe rows deleted after.
- [x] **V2.** `cd erp-app && npx tsc --noEmit` and `npx expo lint` on the touched files — clean.
- [ ] **V3.** (not run — needs a signed-in browser) ERP web build as `laundry@gabfix.ug`: create a multi-line walk-in order, record a
      partial payment, advance received → washing → drying → ready, open the ticket (print preview),
      open the Ready message link, then deliver. No console errors.
- [ ] **V4.** (not run — needs a signed-in browser) ERP web build as `admin@gabfix.ug` (and `manager` if seeded): the laundry screens open,
      counts read correctly, and every write control is absent/disabled. Attempting a write through
      the RPC directly returns a permission error.
- [x] **V5.** Confirm the Client App still has no laundry route and no laundry notification is queued.

## Docs to update before the session ends

- [x] `Gabfix_Architecture_Implementation_Plan_with_Edit_Classifications.md` §11.3 H1 (⬜ → 🟨/🟦 with
      evidence), §11.4 new session row, §11.5 any new table/route, §13 tick the plan and set the next
      one.
- [x] `Gabfix_Next_Checklist.md` §E item 9 (D18 laundry) and this checklist's status.
- [x] `gabfix-eco-progress.md` area table rows that moved, with the evidence.
- [x] `Supabase` migration list / local apply note (`psql -f`, because the CLI ledger is stale).

## Explicitly deferred (not this session)

- Client App laundry ordering, order list or status pushes (D18 forbids them).
- Guest laundry link (D18 forbids it) and any VAT or commission on laundry.
- Pickup/delivery routing, driver assignment and fees beyond the promised time and delivered stage.
- Booking receipt/guest page parity (Workstream L1) — next session, reusing the receipt core.
- Live tracking (D21, blocked on Google keys in `Maps & Places.md`) and push delivery (J1, needs a
  development build).
- Runtime evidence still owed from earlier sessions: client Messages badge/booking beacons and the
  team avatar row on a device; those stay listed in §11 until a device pass exists.

## Session result (2026-11-30)

- **Recon findings.** `laundry_orders` had only identity/stage/timestamps; no reference, notes, promised
  time, weight, pieces, lines, price list or history. `client-app` has only category/add-on copy
  (`laundry` appears in add-ons, pricing and copy) and no route or store. `laundry@gabfix.ug` maps to
  `laundry_operator`. API health returned 200; Docker Desktop's host port then wedged, so the
  migration and probes were run with `docker exec supabase_db_backend psql`, and restarting only
  `supabase_db_backend` restored 54322.
- **Applied:** `20261130100000_laundry_workspace.sql` (all statements succeeded; six seeded price items).
- **Backend evidence:** `cd backend && npm test` — both laundry tests pass. The suite is 16/26 because
  ten booking/promo/support cases fail on `slot_unavailable` from leftover local bookings; that is a
  pre-existing local-calendar problem, not a laundry regression. Direct DB probe as
  `laundry@gabfix.ug`: `LDY-00001`, total 23,500, paid 10,000 after a part payment (stage still
  `received`), ticket with no VAT/technician/guest keys.
- **ERP evidence:** `npx tsc --noEmit` clean; `npx expo lint` has only the pre-existing inspections
  `set-state-in-effect` error; `npx expo export --platform web` succeeds with `laundry/index`, `new`,
  `prices` and `machines` chunks.
- **Not run:** V3/V4 signed-in browser walkthrough and the web print dialog (no browser session was
  driven this turn). These stay open as the only H1 runtime evidence gap.
- **Docker note for the next session:** if 54322 hangs, check `docker ps` / `pg_isready` inside the
  container before assuming Postgres is down; restarting the db container restored the proxy.
