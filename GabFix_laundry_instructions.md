# GabFix: laundry ordering in the app

Instructions for a coding agent working in `gabfix-eco-main`. Do this **after** the booking-rules work (`GabFix_booking_rules_instructions.md`) is merged.

## Goal

Customers pick laundry items with +/- buttons, choose a pickup time and address, optionally pay +20% for same-day express, and pay like any other booking. The order appears in the laundry operator's workspace (`erp-app`).

This reverses decision D18 (laundry was walk-in only). The owner has approved it.

## Rules for the agent

- Work on a new branch. Do not deploy, release, push or run SQL on production without the owner's approval.
- Do not run `gabfix_script_C_laundry.sql` on production. The owner runs it after the app release. Use it on a local or staging copy to test.
- These notes come from reading the code. None of the app or API changes have been written or run. The migration and Script C were tested only against a simplified local copy of the tables, so re-test them against the full schema.

## Step 1. Migration

Add the provided `20270102100000_app_laundry.sql` to `backend/supabase/migrations/`, apply it locally, and regenerate database types. It provides:

- `services.booking_mode` (`'visit'` or `'pickup'`) and `services.express_percent`
- `service_options.group_name` (the six tabs)
- `laundry_orders.booking_id`, filled by a trigger when a pickup booking's items are inserted
- guards: app order items cannot be edited in the workshop, and no second payment can be recorded on the laundry order
- `laundry_order_summary.paid` includes payments made on the booking

## Step 2. API (`backend/supabase/functions/api/index.ts`)

- Return `bookingMode` and `expressPercent` on services, and `group` (from `group_name`) on items, in both the list and detail endpoints.
- `POST /bookings`, for a `pickup` service:
  - Line names include the group, for example `Trouser (Men's Wear)`, because names repeat across groups.
  - The visit lasts `service.duration_minutes`, **not** the sum of item minutes.
  - If `details.express === true` and `express_percent > 0`, add one more line: name `Express same day (+20%)`, quantity 1, price = items total x percent / 100, rounded. Compute it on the server only. Insert it as a normal `booking_items` row so it reaches the receipt and the workshop.
  - Technicians stay 1.
- Do not require scope answers for pickup services.

## Step 3. App (`client-app/src`)

- `lib/pricing.ts`: add `express?: boolean` to `BookingDetails`; `price()` adds the same express amount for pickup services. Keep the key in `store/booking.ts`.
- Turn `app/book/[slug]/items.tsx` into the basket screen for `bookingMode === 'pickup'` (today it redirects to `scope`; keep that for other services):
  - tabs from `group`, in item order
  - search across all groups
  - +/- stepper per item, using `maxQuantity`
  - "Express same day (+20%)" switch
  - optional "Stains or special care" note, saved as the booking note
  - sticky total with item count; at least one item required
- Route pickup services straight to `items`, then schedule, location, review. Skip details, scope and add-ons. Update `lib/booking-stages.ts` and draft resume to match.
- On the schedule screen say "Pickup time". On review, list the items and the express line.

## Step 4. Admin web

- `components/NewBookingDialog.tsx`: group items by `group`, add search and the express switch.
- Catalogue item editor: allow setting `group_name`, so new items land in a tab.

## Step 5. Operator workspace (`erp-app`)

- For orders with `booking_id`: show "App order" and the amount paid; hide item editing and payment collection. When saving other fields, send `p_lines` as null.
- Stage changes (received, washing, drying, ready, delivered) work as before.
- Read `erp-app/AGENTS.md` first.

## Step 6. Checks

Typecheck, lint and test each app, and report real results. Then on a local or staging copy:

| Case | Expected |
| --- | --- |
| 3 men's shirts | UGX 18,000 |
| 3 men's shirts, express | UGX 21,600 |
| Paid app order in the workshop | Shows paid, balance 0, items locked |
| Cancel before washing | Order leaves the workshop |
| 40 items | Pickup visit still 60 minutes |
| Older app opens Laundry | Cannot book; no crash |
| Walk-in order | Works as before |

## Decide with the owner, do not assume

- Delivery time: the app books the pickup only. The desk arranges the return.
- "Free pickup and delivery in Kampala": no area limit is enforced.
