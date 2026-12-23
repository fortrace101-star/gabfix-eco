# GabFix booking flow: item-based fixed pricing

Proposed change for review · 23 December 2026

## Summary

Any fixed-price service can have a list of **priced items**, and the items make up the price. The customer picks items and quantities, and the total updates with each one. You can set this up for a new service or an existing one from the admin web, without a code change or app release.

An item is whatever a service is priced by: a size, a type of object, a unit of work or a package. You define the items for each service.

Add-ons stay separate, as optional extras charged once per booking. Hourly and quote services are unchanged, and so are fixed services with no items.

## How the price is built

**Total = (each item price × quantity) + add-ons − promo**

There is no base price on a service with items. The customer must pick at least one.

Example with placeholder prices, for mattress cleaning:

| Item | Price (UGX) | Duration |
| --- | --- | --- |
| Single | 30,000 | 45 min |
| Double | 45,000 | 60 min |
| King | 60,000 | 75 min |

Two Singles and one King cost UGX 120,000.

## What happens today

- Each service has one `price` and one `duration_minutes`. A fixed booking charges that price, plus any add-ons from the service form.
- Questions in the form builder can change the time or flag the job for a quote, but cannot change the price.
- Only add-ons add money, and they are presented as extras rather than part of the service.

## Rules

1. Items apply to **fixed** services only.
2. A service with at least one active item is priced by its items. Its single service price is no longer charged.
3. Each item has its own price, duration and maximum quantity (10 unless you change it).
4. Add-ons are charged once per booking.
5. The visit length is each item duration times its quantity, added up, plus add-on time.
6. Service cards show **From UGX** and the cheapest active item.
7. A booking keeps the item names and prices it was made with. Later price changes do not touch it.
8. Items are deactivated, never deleted, once a booking has used them.

## Booking flow

**Customer app**

1. The customer opens the service and sees the starting price.
2. A new items step lists each item with its price and a quantity counter. A running total stays on screen.
3. Job questions, add-ons, schedule and location follow as now.
4. Review shows one line per item, add-ons, discount and total.

You set the step title for each service, for example **Choose your mattress size**.

**Admin web (Catalogue, service editor)**

An **Items** section appears when pricing mode is Fixed. You set the step title, and add, rename, reorder, price and deactivate items. Each item also takes an optional description. Once a service has items, its single price field is filled in for you.

## Changes needed

### Database

- A new `service_options` table holds the items: `id`, `service_id`, `name`, `description`, `price`, `duration_minutes`, `max_quantity`, `display_order`, `active`.
- `services` gains `items_title`. For a service with items, `price` is kept equal to the cheapest active item so older screens stay sensible.
- `booking_items` gains `option_id` and `option_name`. Its existing `price` holds the unit price and `quantity` the count.

### API (`POST /bookings` and the catalogue)

- The catalogue returns each service’s active items.
- The app sends item IDs and quantities only. The server checks them and takes every price from the database.
- Total and end time follow the rules above. Today the end time uses the longest single service, ignoring quantity.
- Several lines for one service must save **one** form snapshot and count add-ons **once**. The current loops run once per line, so they would double count, and the second snapshot would be rejected as a duplicate.

### Apps and screens

| Where | Change |
| --- | --- |
| Customer app | Items step, live price for items and quantities, saved drafts, rebooking |
| Admin web | Items editor, items shown on booking details |
| ERP app | Items and quantities on job and dispatch screens, so the crew brings the right equipment |
| Receipts (app and guest link) | One line per item |
| Staff-made bookings | Same item picker and server pricing wherever staff choose a service |

Rebooking an item that has since been deactivated asks the customer to choose again.

## Rollout

1. Add the table and columns. Nothing changes for users.
2. Update the API to accept items.
3. Release the customer app, ERP app and admin web with item support.
4. Only then add items to live services.

The order matters: an older app cannot send items. The API would refuse its booking for a service with items, and should ask the customer to update.

Existing services need no data conversion. Open one, add its items and save. Past bookings stay as they were.

## Testing

- A service without items books at the same price as before.
- Mixed items and quantities give the right total and visit length.
- Add-ons are charged once, and the promo is applied once.
- A booking with no item, a deactivated item, another service’s item or a quantity over the limit is refused.
- Changing a price leaves old bookings and receipts unchanged.

## To confirm

- Do any hourly or quote services need an item list for information only? This proposal leaves them out.
