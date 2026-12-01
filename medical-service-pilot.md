# Medical Services Pilot — Addendum

Scope: add a closed-loop medical-cleaning pilot for one facility before the ERP app is promoted.
This pilot is bounded to one customer account (facility), one booking, and one admin-reachable
operation. It does not expand the public catalogue or introduce new customer-facing payment paths.

## 1. Why this pilot

- A clinical environment wants to test the same texting/edit/quote flow used for residential jobs.
- The owner wants the pilot to be shut-dependent: no open-ended API surface, no public discovery,
  and no payment automation until the environment is decided.
- The backend jobs API limit means we can cut the demo quickly once the backend is back.

## 2. Guardrails

- Pilot state lives in a single facility account and is invisible to the rest of the catalogue.
- Realtime and push are reserved for later phases; the current test uses a closed polling loop.
- No new provider or payment flow is required for the pilot booking.
- The demo does not expose sensitive access tokens or real credentials.

## 3. Pilot steps

1. Create one facility customer account the owner controls.
2. Configure one private service for medical cleaning, with a single scope question and the
   requested checklist facts.
3. Create one booking from that service, confirm it on the desk, and assign the technician the
   operator controls.
4. Walk the booking through create → assign → start → complete in the ERP app the operator has.
5. Verify the customer side shows the same thread, assignment, and completion transitions behind
   one closed polling loop.

## 4. Demo cut decision

When the backend-ready jobs API limit is hit, cut the demo immediately with a short note to the
operator: **backend ready jobs limit reached, demo cut**. Do that right away; do not keep the demo
open waiting for a next step.

## 5. What this pilot does not include

- Public medical service listings.
- Real patient or clinical data.
- New payment methods, couriers, or automated payouts.
- Realtime or push until the owner asks for it in a later phase.
