# Admin Bookings redesign — progress

Tracking the implementation of `admin-design.md` (Bookings page redesign in `admin-web`).

## Status

| Section | Scope | Status |
|---|---|---|
| 1 | Header, summary strip, tabs | Done |
| 2.1 | Tabs (Confirmed default, counts, arrow keys) | Done |
| 2.2 | Search in the tab row | Done |
| 2.3 | Needs technician toggle | Done |
| 2.4 | Peek sections on Confirmed | Done |
| 2.5 | Sorting per tab | Done |
| 2.6 | 25-row limit + "Show 25 more" | Done |
| 2.7 | Date filter options | Done |
| 2.8 | Empty states per tab | Done |
| 2.9 | Header actions (CSV filename, Review pending) | Done |
| 3 | State, derived data, components, styles | Done |
| 5 | Types / props unchanged (`App.tsx` untouched) | Done |
| 6 | Acceptance checklist | Code done; visual check pending |

## Files changed

- `admin-web/src/pages/Bookings.tsx`
  - Replaced the old `View` dropdown (`VIEWS`, `DEFAULT_VIEW`) with tabs: Confirmed (default), In progress, Completed, Pending, Cancelled, All.
  - Tabs use `role="tablist"` / `role="tab"` / `role="tabpanel"`, show scoped counts, and support ArrowLeft / ArrowRight / Home / End with roving `tabIndex`.
  - Summary strip uses buttons for the first three cards; the cards read the unscoped list. "Value in view" sums the rows now shown.
  - `scoped` (search + date), `counts`, `tabRows`, `rows` (sliced on Completed / Cancelled / All), `inProgressPeek`, `completedPeek` follow §3.1.
  - Extracted `BookingsTable({ rows, cleaners, onOpen, density })` and added `PeekSection`.
  - Added Yesterday and Last 7 days date options.
  - Empty states added per §2.8 with "Reset filters" (keeps the tab).
  - Export CSV covers the whole active tab, filename `gabfix-bookings-<tab>-<TODAY>.csv`.
  - "Review pending" switches to the Pending tab and shows the count when above 0.
  - Row markup, dialogs and component props unchanged; `App.tsx` not edited.
- `admin-web/src/styles.css`
  - Inactive tab count badge; `.stat-strip > button` styled like the stat cells with hover and focus states.
  - Styles for `.filter-toggle`, `.bookings-count-note`, `.bookings-panel`, `.bookings-more`, `.peek-section`, `.peek-head`, `.peek-chevron`, `.peek-body`, `.peek-foot`.
  - Responsive stat-strip border rules extended to buttons; `.tab-row` scrolls horizontally on the mobile breakpoint.

## Decisions

- Clicking a summary card also sets the date filter so the list matches the card value: In progress and Needs technician use "All dates"; Completed today uses "Today". Search text is not cleared. Needs technician also turns the toggle on.
- "Show 25 more" adds 25 rows and labels the button with the real number added (25 or the remainder).
- Peek sections sit inside the same `SectionCard` below the main table. In progress starts open; Recently completed starts closed, shows 5 rows, and has a "View all completed" button that switches to the Completed tab. Both hide when the toggle is on or when empty.
- Compact peek table hides the Payment column and installment breakdown, but keeps Total / Balance and opens the same details dialog.
- Confirmed + needs-technician toggle uses the scoped count (search + date), while the summary card uses the unscoped count (all dates, no search).

## Checks

- `admin-web`: `npx tsc -b --pretty false` passed.
- `client-app`: `npx tsc --noEmit` passed (also covers the offline banner change).
- No browser render check was done. Verify visually: tab row wrapping/scroll at desktop and mobile widths, summary card hover/focus, peek expand/collapse, and empty states on a live build (`admin-web` must be rebuilt/reloaded for the change).

## Follow-up changes after the first pass

- **List order**: every tab now lists the newest booking first and the oldest last (by `createdAt`, then schedule date/time). The peek sections use the same order.
- **Beacons**: rows show a green "New" pill (pulsing dot) when `createdAt` is under 30 minutes old, and a red "Overdue" pill when an active booking has no cleaner after 2 hours. A 30-second timer clears both when their time runs out.
- **Reschedule and cancel**: the booking details drawer has a collapsible "Manage booking" section for admin and manager roles only (not support). Reschedule calls `PATCH /bookings/:id/schedule` on the staff API; cancel uses the existing `cancel_booking` RPC. Both refresh the list and show a toast.
- **Completed jobs**: the Technicians section in the drawer is read-only (no picker, no Save team), and the footer hides Save/Assign team. Migration `20261218090000_completed_job_technician_release.sql` marks all crew assignments `done` on completion and stops completed/done work from blocking technician availability and the daily hours cap.
- **Live notification popup**: `useServerNotifications` exposes the newest inserted notification; `App.tsx` shows a top-right popup for 6 seconds (or until dismissed/opened). Opening it marks it read and navigates to the right page, like the mobile banner.
- **Collapsed sidebar badge**: `.nav` and `.nav-group` fill the rail so the `.nav-badge` sits at the top-right of each icon instead of over the icon.
- **Styles**: `theme.css` (collapsed rail), `styles.css` (beacons, manage section, notification popup).
- **Quote modal inspection layout**: the Inspection section in the Quotes modal now has a clean summary grid (state, inspector, scheduled, recommendation), a two-column schedule form with one action row, and a report card with labelled checklist, measurements and media groups. `styles.css` only; functionality unchanged.
- **Payment alerts**: migration `20261218090100_payment_notifications_all_statuses.sql` notifies admin and manager on every payment status: pending, paid, failed and refunded. Pending and refunded use the new `payment_pending` and `payment_refunded` types. Payment alerts show in the dashboard popup.
- **New beacon in quotes and inspections**: the same green "New" pill (booking created under 30 minutes ago) now shows on the Quotes & inspections queue rows, in the quote modal summary, and in the Inspection section. The helper moved to `lib/booking-beacons.ts`; `QuoteBooking` now reads `createdAt` from `bookings.created_at`. A 30-second timer clears it.
- **Cancel from booking drawer**: the drawer passed the booking reference (for example `GBX-...`) to `cancel_booking`, which expects the row UUID. `cancelStaffBooking` now looks up the UUID by reference first when needed.
- **Notifications popover**: read server alerts are removed from the popover list instead of staying as dimmed rows; the list shows only unread alerts.
- **All-day booking hours**: bookable start times run hourly from 00:00 to 23:00 in the API, client local slots, schedule/reschedule defaults and help text. The API contract test now expects 24 slots.
- **Post-booking redirect**: after a booking confirmation in the client app, Close and "Back to bookings" open Bookings. Fixed-price bookings open the Upcoming segment; quote and hourly requests open Requests.
- **Quote details**: a sent quote can be opened from the Requests card ("Open quote") to read the price, coverage, schedule, location, expiry and status before Accept or Decline.
- **ERP inspection evidence**: added the CAMERA permission and expo-image-picker plugin config to the portal app; the Photos & video section now has Camera, Library, Record video and Video library actions.
- **Technician release backfill**: the completed-job migration now also marks existing assignments on completed bookings as `done`, so old completed jobs no longer hold technicians.
- **Cancelled bookings on the client app**: `syncBookingsFromServer` now moves a local booking to `cancelled` when the server says it was cancelled, keeps the cancel reason (now returned by `GET /bookings`), stops its assignment reminder, and clears it from Upcoming. Booking notifications open `/booking/<reference>` so the row resolves locally. `client-app` typecheck and `sync-from-server.test.ts` (10/10) pass.
- Not viewed in a browser or on a device; rebuild `admin-web` and the apps, and apply the new SQL migrations to test.

## Not done / follow-ups

- Visual check in a browser at desktop and mobile sizes.
- Production build / deploy of `admin-web` (not requested here).
