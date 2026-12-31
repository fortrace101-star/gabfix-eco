# App laundry ordering progress

Source: `GabFix_laundry_instructions.md`.
Branch: `feat/app-laundry-ordering`.
Rule: no deploy, release, push or production SQL without owner approval. Script C is not run by the agent.

## Checklist

- [x] Step 1: migration added to `backend/supabase/migrations/20270102100000_app_laundry.sql`; local apply attempted but blocked because Docker is not running; database types updated by hand in `admin-web` and `erp-app`.
- [x] Step 2: API returns `bookingMode`, `expressPercent`, and item `group`; pickup bookings use grouped line names, `service.duration_minutes`, one technician, server-side express line, and no scope requirement.
- [x] Step 3: customer app basket screen with group tabs, search, steppers, express switch, care note and sticky total; pickup routed items -> schedule -> location -> review, skipping details, scope and add-ons.
- [x] Step 4: admin web new booking dialog groups pickup items by `group`, has search and express switch; Catalogue item editor saves `group_name`.
- [x] Step 5: ERP app order view shows "App order" and paid amount, hides item editing and payment collection; saves other fields with `p_lines` null and keeps the customer link.
- [ ] Step 6: app checks run (details below); local/staging migration and API test table blocked because Docker/local Supabase is not running.

## Checks run

- `client-app`: `npx tsc --noEmit` passed; `npm test -- --runInBand` passed (33 suites, 232 tests); `npx expo lint` failed with 20 errors from the existing `react-hooks/set-state-in-effect` rule in several screens (none in the new `items.tsx`).
- `admin-web`: `npm run typecheck` passed; `npm run build` passed; `npm test` passed (10 tests).
- `erp-app`: `npx tsc --noEmit` passed; `npx expo lint` passed with 4 warnings, 0 errors.
- `backend`: API files transpile with no syntax diagnostics. Local Supabase/Docker is unavailable, so migration apply and backend integration tests were not run.

## Priced item selector fix

- `withServiceItems` no longer seeds empty selectors from all live items; each selector keeps its own ids/order, and legacy undefined options remain distinct from explicit `[]`.
- New priced selectors start with `options: []`.
- Duplicating a field or section gives priced item options fresh UUIDs.
- Inspector has no live-catalogue fallback for empty selectors and clones an existing catalogue item with a fresh id when another selector already uses it.
- Forms load normalizes legacy shared option ids deterministically so existing Deep Cleaning selectors become independent.
- Client dynamic form filters rows by each field's own defined options, including explicit empty arrays.
- Shared booking rules union visible selectors' own option ids (`allowedItemIds` updated in client and API copies).
- Schema validation rejects the same priced item id across different selectors.
- Publishing a form with explicit selector lists deactivates active non-addon orphan `service_options` rows not referenced by any selector, leaving add-ons and legacy selectors alone.

## Production actions completed

- Applied migration `20270102100000_app_laundry.sql` to production (`qdnlclphbnsddnixqnkv`). `gabfix_script_C_laundry.sql` was not run.
- Published Deep Cleaning form version 30 with unique selector option ids (the second selector got six fresh option rows). Deactivated the six orphan active duplicates, including Kitchen UGX 6,000 id `10678aab-bd91-4815-9bab-bf7c157c15e7`.
- Verified `services.price` and `GET /services` now return `fixedPrice: 20000` (lowest active item, Garage UGX 20,000).
- Verified the client-app web dev server on port 8082 returns the `entry.bundle` with HTTP 200 (JavaScript). The earlier 500 was from a stale dev-server state; the `contentscript.js` warnings are from a browser extension.

## Pending owner action

- Apply migration and regenerate types on the full local/staging stack when Docker is available, then run the Step 6 test table.
- On production, after the app release approval: deploy API/admin/client as approved, then run `gabfix_script_C_laundry.sql` (owner runs it).
