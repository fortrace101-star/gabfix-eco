# Support page: re-layout and redesign (admin app)

Status: proposal, ready to build
Scope: `admin-web` Support page, plus the small backend and notification changes it needs
Based on: reading `admin-web/src/pages/Support.tsx`, `lib/support.ts`, `lib/tickets.ts`, `lib/nav-badges.ts`, `lib/live.ts`, `lib/notification-routes.ts`, `components/Sidebar.tsx`, `styles.css` (support section), the ticket and notification migrations in `backend/supabase/migrations`, and the ERP app support screen. The app was not run; findings below come from the code.

---

## 1. Goal

A desk person who opens Support must see, in the first second and without scrolling:

1. **Is there a new ticket?** (and how many)
2. **Is there a new Inbox message?** (and how many)
3. **Which one do I answer first?**

Everything else (history, resolved work, filters) is secondary.

---

## 2. How the page works today

Two separate work areas are stacked in one scrolling page:

| Order | Area | Source table | Notes |
|---|---|---|---|
| 1 | Four KPI cards | chats only | Open threads, Waiting on customer, Unread, All conversations. Tickets are not counted. |
| 2 | **Tickets** card (`GBT-` help-centre requests) | `support_tickets`, `support_ticket_messages` | Own list pane and thread pane |
| 3 | **Inbox** card (one chat thread per customer) | `support_conversations`, `support_messages` | Own list pane and thread pane |

Both areas reuse the same grid: list 260 to 340 px on the left, thread on the right, list capped at 560 px high.

---

## 3. Problems found

### Layout and visibility

| # | Problem | Where |
|---|---|---|
| L1 | The Inbox is below the Tickets card. With a ticket list plus an open thread (about 560 px) the Inbox starts below the fold. A new chat is invisible until the user scrolls. | `Support.tsx` |
| L2 | The KPI strip only describes chats. A new ticket changes no number on the page. | `Support.tsx` |
| L3 | "New" is a small pill (`.support-unread`) inside the metadata row, at the end of the line. Unread rows are not bold and have no dot. | `Support.tsx`, `styles.css` |
| L4 | Tickets have **no unread state at all**. `support_tickets` has no `last_read_by_staff_at`, so a brand-new ticket looks the same as one answered yesterday. | `tickets.ts`, migration `20261202100000` |
| L5 | Lists are sorted by recency only. A resolved item from today sits above an unanswered one from yesterday. Resolved items are never separated. | `loadTickets`, `loadSupportQueue` |
| L6 | No filter, no search. The user cannot say "show only what needs a reply". | `Support.tsx` |
| L7 | The two thread panes are about 150 lines of near-identical JSX each. Any improvement has to be made twice and will drift. | `Support.tsx` |
| L8 | Below 980 px the grid becomes one column with the list capped at 260 px, so the thread is pushed far down the page. | `styles.css` |
| L9 | Both lists auto-select their first item on load. For chats this opens a thread without marking it read, so the screen shows an open conversation while the badge still says unread. | `Support.tsx` |

### Counting and alerts

| # | Problem | Where |
|---|---|---|
| C1 | The sidebar badge is `unread chats + tickets in status open or in_progress`. A ticket the desk already replied to (`in_progress`) still adds to the badge, so the number never means "needs me now". | `nav-badges.ts` |
| C2 | Tickets are not in the realtime list. A new ticket does not refresh the page or the badge until a manual Reload or a chat event. | `lib/live.ts` TABLES, migration `20261125202000` |
| C3 | The notification for a new ticket carries `ticketId`, but the click handler only returns a page id, so it opens Support with nothing selected. | `notification-routes.ts`, `App.tsx` |
| C4 | The category labels in the UI do not match the database. The ticket check constraint allows `general, booking, payments, account, cleaner, app`. The UI map knows `booking, payment, service, account, other`. `general`, `payments`, `cleaner` and `app` show as raw text. | `Support.tsx` `categoryLabels`, migration `20261202100000` |

### Cost

| # | Problem | Where |
|---|---|---|
| P1 | `loadSupportQueue` and `loadTickets` each download **all profiles and all messages** just to find the last message and the customer name. `loadTicketMessages` and `loadSupportMessages` download all profiles again to resolve one sender name. | `support.ts`, `tickets.ts` |
| P2 | Each realtime event triggers a full console reload in `App.tsx` (`refresh()` reloads bookings, customers and the rest). Adding ticket events (fix C2) multiplies this. | `App.tsx` |

---

## 4. Proposed layout

### 4.1 Page structure (desktop, 1024 px and wider)

```
Support                                                  [Live ●]  [Reload]
Replies reach the app immediately.

┌───────────────────┐ ┌───────────────────┐ ┌─────────────┐ ┌─────────────┐
│ NEW TICKETS       │ │ NEW INBOX         │ │ Waiting on  │ │ Resolved    │
│  3        ● red   │ │  5        ● red   │ │ customer  7 │ │ today    12 │
│ 1 over 2h         │ │ oldest 14 min     │ │             │ │             │
└───────────────────┘ └───────────────────┘ └─────────────┘ └─────────────┘
   (click: opens that tab, "Needs reply" filter, first item selected)

[ Tickets  3 ] [ Inbox  5 ]                                  [ Search…      ]
( Needs reply 8 ) ( Waiting 7 ) ( Resolved ) ( All )

┌─ Queue (360 px) ──────────────┐ ┌─ Thread ──────────────────────────────┐
│ ● Amina K.            10:42   │ │ Amina K.  · 0772… · GBT-4F2A1C        │
│   Cleaner did not arrive      │ │ Booking GB-1183  [Open booking]       │
│   [NEW] Open · Booking        │ │ [Needs reply]                         │
│   waiting 14 min              │ ├───────────────────────────────────────┤
│ ─────────────────────────     │ │  messages …                           │
│ ● Brian O.            09:15   │ │                                       │
│   Payment shows twice         │ ├───────────────────────────────────────┤
│   [UNREAD] In progress        │ │ [ reply box ]                         │
│   waiting 1 h 20 min          │ │ [Mark in progress] [Resolve]  [Send]  │
│ ─────────────────────────     │ └───────────────────────────────────────┘
│   Grace N.            Yest.   │
│   Thanks, fixed               │
│   Waiting on customer         │
└───────────────────────────────┘
```

Key changes against today:

1. **Attention strip first.** Two accent tiles, "New tickets" and "New Inbox", always the first things on the page. They show a count, the age of the oldest waiting item, and are clickable.
2. **One workspace, two tabs** (`Tickets`, `Inbox`) instead of two stacked cards. Each tab carries its own "needs attention" count. The user never scrolls to find the second queue.
3. **One shared queue + thread component** used by both tabs.
4. **Queue filters** replace the long mixed list. Default filter is **Needs reply**.
5. **Fixed-height workspace** (fills the viewport under the strip). The queue and the message area scroll inside themselves, the page does not.

### 4.2 Which tab opens by default

On page load, in order:

1. If opened from a notification or the Customers page, open the target item (see 5.4).
2. Otherwise open the tab with more items in "New". Tie goes to **Tickets**.
3. If both are zero, open **Inbox** with filter **All**.

The tab the user picks last is remembered for the session only (React state), not stored.

### 4.3 Attention tiles

| Tile | Number | Sub-line | Click |
|---|---|---|---|
| New tickets | Tickets with `last_read_by_staff_at is null` (never opened by anyone on the desk) | "oldest 2 h" or "none waiting" | Tickets tab, filter Needs reply |
| New Inbox | Chats whose last customer message is newer than `last_read_by_staff_at` | "oldest 14 min" | Inbox tab, filter Needs reply |
| Waiting on customer | Tickets and chats where the desk replied last and status is not resolved | none | Open the combined filter list, Waiting |
| Resolved today | Threads resolved since 00:00 local | none | Resolved filter |

Tile rules:
- The first two use the warning style (existing `tone="yellow"` or rose) only when the number is above zero. At zero they are neutral and say "All caught up".
- Counts are always visible text; colour is never the only signal.
- The old "All conversations" tile is dropped. It carried no action.

### 4.4 Queue row

Each row shows, top to bottom:

- Line 1: unread dot (8 px, left), customer name (bold when unread, regular otherwise), time on the right (today: `10:42`, earlier: `Yest.` or date).
- Line 2: subject (tickets) or last message (Inbox), one line, ellipsis.
- Line 3: **badge** (`NEW` for a never-opened ticket, `UNREAD` for new customer messages on an opened thread), status chip, reference and category.
- Line 4 (only when Needs reply): **waiting age**, for example `waiting 14 min`.

Waiting age colours (constants in one place, easy to change):

| Age | Style |
|---|---|
| under 1 h | neutral text |
| 1 h to 24 h | amber text |
| over 24 h | red text, plus `Overdue` word so it is not colour-only |

These thresholds are defaults to confirm with the desk (see section 10).

### 4.5 Sorting

Inside each filter:

| Filter | Sort |
|---|---|
| Needs reply | **Oldest waiting first** (the one that has waited longest is at the top). Never-opened items are marked `NEW` and sit above opened ones when ages are within the same hour. |
| Waiting | Oldest desk reply first (nudge candidates) |
| Resolved | Newest resolved first |
| All | Needs reply first (as above), then everything else by last activity |

### 4.6 Thread pane

Same content as today, with these additions:

- Header: customer name, phone as a `tel:` link, reference, status chip, and a **Needs reply / Waiting / Resolved** state line.
- Tickets: booking reference becomes a button that opens the existing booking details dialog (`BookingDetailsDialog`). The data is already loaded (`bookingReference`).
- Both: link "Open customer" (Customers page). This already exists in the other direction through `supportFocus`.
- A **Mark unread** action, so someone can park a thread without answering.
- `Ctrl+Enter` sends the reply. The send button stays as it is.
- The thread scrolls to the newest message when opened or when a message arrives.
- Ticket attachments keep the existing signed-link behaviour.

Status actions (kept, but made consistent):

| Type | Buttons shown |
|---|---|
| Ticket open | Mark in progress, Resolve |
| Ticket in progress | Resolve |
| Ticket resolved | Reopen |
| Chat open | Waiting on customer, Mark resolved |
| Chat waiting | Mark resolved |
| Chat resolved | Reopen |

### 4.7 Opening a thread and "read"

- Selecting a row (click, Enter, or arrow key then Enter) marks the thread read. This already exists for chats and is added for tickets.
- **Auto-selecting the first item on load must not mark it read.** On load, if there is a first item, show it in the thread pane in a "preview" state with a small banner "Not opened yet. Click to mark as read", or simply leave the thread pane empty with the empty-state text. Recommended: leave it empty on first load, so no new item loses its marker by accident (fixes L9).
- Sending a reply also marks read (already true for chats; for tickets see 5.1).

### 4.8 Tablet and narrow screens (under 980 px)

Replace the current stacked layout with drill-in:

1. Queue fills the screen (tabs, filters and rows stay).
2. Tapping a row replaces the queue with the thread, with a `← Back to queue` button at the top.
3. The attention tiles collapse to a single row of two compact tiles (new tickets, new Inbox).

This removes the 260 px list cap and the long scroll to reach the thread.

### 4.9 Empty and error states

| Case | Text |
|---|---|
| Tickets tab, Needs reply, zero | "No tickets need a reply." + sub-line "N waiting on customers" |
| Inbox tab, Needs reply, zero | "No new messages." |
| Search with no match | "No match for “…”" + clear button |
| Load failure | Existing red `restricted` card with Try again. A failure on one tab must not block the other tab. |

### 4.10 Accessibility

Follow `admin-design.md`:

- Tab row: `role="tablist"`, each tab `role="tab"` with `aria-selected`, panel `role="tabpanel"`; Left, Right, Home, End move between tabs (the `admin-design-progress.md` file says this behaviour is already implemented for other pages; reuse it).
- Queue: a `listbox`-style list or keep `ul` of `button`s with `aria-current`. Each row gets an `aria-label` that includes the state, for example "Amina K., new ticket, waiting 14 minutes".
- Thread messages keep `aria-live="polite"`.
- Do not rely on colour alone: dot + word badge + age text.
- Keyboard: `j` / `k` (or Up / Down) move through the queue, `Enter` opens, `r` focuses the reply box. Optional in phase 3.

---

## 5. Required changes by layer

### 5.1 Database (backend): ticket read state

Tickets need the same read marker chats already have (`support_conversations.last_read_by_staff_at`, migration `20261124120000`).

New migration (suggested name `20261219100000_support_ticket_read_state.sql`):

```sql
-- 1. Read marker for the desk
alter table public.support_tickets
  add column if not exists last_read_by_staff_at timestamptz;

-- 2. Backfill so old tickets do not all light up as "new".
--    Resolved tickets, and tickets whose last message came from staff, count as read.
--    A ticket whose last message is from the customer stays null (shows NEW).
update public.support_tickets t
   set last_read_by_staff_at = t.last_message_at
 where t.status = 'resolved'
    or (select m.sender_id <> t.customer_id
          from public.support_ticket_messages m
         where m.ticket_id = t.id
         order by m.created_at desc
         limit 1) is true;

-- 3. A desk reply counts as read (same behaviour as the chat reply in support.ts)
create or replace function public.touch_support_ticket()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.support_tickets
     set last_message_at = new.created_at,
         status = case
           when public.is_desk() then 'in_progress'
           when status = 'resolved' then 'open'
           else status
         end,
         last_read_by_staff_at = case
           when public.is_desk() then new.created_at
           else last_read_by_staff_at
         end,
         updated_at = now()
   where id = new.ticket_id;
  return new;
end;
$$;

-- 4. Only the desk may move the marker. The existing RLS update policy lets a
--    customer update their own ticket row, which would let them clear the desk's
--    "new" flag. Reset it for non-desk updates.
create or replace function public.guard_ticket_read_marker()
returns trigger
language plpgsql
as $$
begin
  if not public.is_desk() then
    new.last_read_by_staff_at := old.last_read_by_staff_at;
  end if;
  return new;
end;
$$;

drop trigger if exists support_tickets_guard_read_marker on public.support_tickets;
create trigger support_tickets_guard_read_marker
  before update on public.support_tickets
  for each row execute function public.guard_ticket_read_marker();
```

Notes:
- The `touch_support_ticket` body above is the current function from migration `20261202100000` with only the `last_read_by_staff_at` line added. Check there is no later migration that replaced it before applying.
- `support_conversations.last_read_by_staff_at` has the same customer-writable weakness if its RLS policy matches the ticket one. Not checked in this pass; add the same guard if so.
- A ticket row with no messages yet is treated as read by the backfill (the sub-select returns null). If tickets can exist without a first message, change the rule to treat them as new.

### 5.2 Database (backend): realtime

Add the two ticket tables to the realtime publication, with the same pattern as migration `20261125202000`:

```sql
alter table public.support_tickets replica identity full;
alter table public.support_ticket_messages replica identity full;
alter publication supabase_realtime add table public.support_tickets;
alter publication supabase_realtime add table public.support_ticket_messages;
```

Wrap each `add table` in the same `if not exists (select 1 from pg_publication_tables ...)` check the existing migration uses, so it can be re-run.

### 5.3 Admin web: data layer

**Shared model.** Create `lib/support-queue.ts` with one type used by both tabs:

```ts
type QueueKind = 'ticket' | 'chat';
type QueueItem = {
  kind: QueueKind;
  id: string;
  reference: string;
  customerId: string;
  customerName: string;
  phone: string;
  subject: string | null;
  category: string;            // raw value, label resolved by one shared map
  status: 'open' | 'in_progress' | 'waiting_on_customer' | 'resolved';
  bookingReference: string | null;   // tickets only
  lastMessageAt: string;
  lastMessage: string;
  lastSender: 'customer' | 'staff';
  lastReadByStaffAt: string | null;
  isNew: boolean;        // never opened (tickets: last_read is null)
  needsReply: boolean;   // not resolved and lastSender is customer
  waitingSince: string | null;   // timestamp of the first unanswered customer message
};
```

Definitions (one function, tested, used by tiles, badges, filters and the ERP app later):

| Term | Rule |
|---|---|
| Needs reply | status is not `resolved` and the last message was sent by the customer |
| Waiting on customer | status is not `resolved` and the last message was sent by staff |
| New | Ticket: `last_read_by_staff_at` is null. Chat: no staff read yet, i.e. `last_read_by_staff_at` is null |
| Unread | `last_message_at` is after `last_read_by_staff_at` (or the marker is null) |
| Waiting age | now minus the timestamp of the earliest customer message after the last staff message |

`lastSender` is read from the first message per thread when messages are sorted newest first. Both loaders already iterate messages that way; they only need to keep `sender_id` next to `body`, and compare it with `customer_id`.

**Category labels.** One shared map that covers the union of both tables, with a fallback that title-cases an unknown value:

| Value | Label |
|---|---|
| general | General |
| booking | Booking |
| payment, payments | Payment |
| service | Service |
| cleaner | Cleaner |
| account | Account |
| app | App |
| other | Other |

(The chat category check constraint was not read in this pass; the list above covers the chat values used by the TypeScript type and the ticket values from the SQL constraint.)

**Ticket read marker.** Add `markTicketRead(ticketId)` in `tickets.ts` (update `last_read_by_staff_at`), mirroring `markSupportRead`. Add `last_read_by_staff_at` to the `loadTickets` select. Regenerate `database.types.ts` after the migration.

**Query cost (P1), phase 2.** Replace the "download everything" loaders with one database view or RPC, for example `support_desk_queue()`, that returns one row per ticket or chat with: customer name and phone, last message body, last sender id, message count, status, read marker. The page then loads one small result per tab. `loadTicketMessages` and `loadSupportMessages` should join `profiles` for the sender names of that thread only, instead of selecting every profile.

### 5.4 Admin web: live updates, badge and deep links

| Change | File | Detail |
|---|---|---|
| Add `support_tickets` and `support_ticket_messages` to the live table list | `lib/live.ts` | Fixes C2 |
| Badge rule | `lib/nav-badges.ts` | `support = chats needing reply + tickets needing reply` (use the same definitions as 5.3). Tickets that are `in_progress` and answered no longer count. Keep one number in the sidebar. |
| Browser tab title | `App.tsx` | When Support has items needing reply, title becomes `(8) Support · Gabfix Operations` so a pinned tab shows the count |
| Notification click opens the thread | `notification-routes.ts`, `App.tsx` | Return `{ page: 'support', ticketId }` or `{ page: 'support', conversationId }` where the payload has them. The ticket notification already carries `ticketId` (phase 2 migration). The payload for a chat message was not verified; check what `support_message` notifications include and add `conversationId` in the trigger if missing. |
| Replace `supportFocus: string` | `App.tsx` | Use `{ kind: 'chat' | 'ticket'; id: string } | null`, and keep `openChat(conversationId)` working for the Customers page |
| Do not refresh the whole console for a support event | `lib/live.ts` / `App.tsx` | Phase 2: split the ticket and chat tables into a separate subscription that only bumps a `supportTick`, so a customer message does not reload bookings, payments and customers (P2) |

### 5.5 Admin web: components and files

| File | Action |
|---|---|
| `pages/Support.tsx` | Becomes a thin page: header, attention strip, tabs, filters, workspace. Target under 200 lines. |
| `pages/support/AttentionStrip.tsx` | New. The four tiles. |
| `pages/support/SupportQueue.tsx` | New. Tab filter chips, search, grouped list, row rendering. |
| `pages/support/SupportThread.tsx` | New. One thread view used by tickets and chats (message list, status actions, composer, attachments when present). |
| `pages/support/useSupportData.ts` | New. Loads both queues, owns selection, read marking, sending, status changes. |
| `lib/support-queue.ts` | New. `QueueItem`, definitions, category labels, waiting-age helper. |
| `lib/support.ts`, `lib/tickets.ts` | Keep as the data access layer; map into `QueueItem`; add `markTicketRead`. |
| `styles.css` | Reuse `.tab-row`, `.tab`, `.chip`, `.support-bubble*`, `.support-compose*`. Add the classes in 5.6 and remove the 260 px cap on small screens. |
| `tests/` | Playwright cases in section 8. |

### 5.6 New CSS pieces

| Class | Purpose |
|---|---|
| `.support-strip` | Grid for the attention tiles; two accent tiles first |
| `.support-tile-accent` | Tile with a warning border when its count is above zero |
| `.support-workspace` | Fixed-height two-pane grid: `calc(100vh - header - strip)`, with a minimum height |
| `.support-queue-filters` | The chip row under the tabs |
| `.support-item-unread` | Bold name, left dot, slightly tinted background |
| `.support-dot` | 8 px unread dot |
| `.support-age`, `.support-age-warn`, `.support-age-late` | Waiting age text |
| `.support-back` | Back button, visible only under 980 px |

Use existing design tokens (`--warning-bg`, `--yellow-800`, `--green-*`, `--error`, `--border`). No new colours.

---

## 6. Behaviour summary (acceptance reading)

1. A customer files a ticket in the client app. Within about two seconds the Tickets tile shows one more, the Tickets tab count goes up, the sidebar badge goes up, the notification popup appears, and the ticket is at the top of Tickets, Needs reply, marked `NEW`.
2. A customer sends a chat message. The same happens for the Inbox tile, the Inbox tab and the chat row (`UNREAD`).
3. Clicking the popup or the push notification opens Support on the correct tab with that item selected and marked read.
4. Replying removes the item from Needs reply and moves it to Waiting, and the numbers drop.
5. A customer replying to a resolved item reopens it and it returns to Needs reply.
6. Opening Support never marks anything read by itself.

---

## 7. Impact on the four apps

| App | Impact |
|---|---|
| **Admin web** (this app) | All UI work above. |
| **Backend** | Migration for `last_read_by_staff_at`, trigger update, read-marker guard, realtime publication for two tables. Optional phase 2: `support_desk_queue()` view or RPC. Check the chat-message notification payload. |
| **Client app** | No change. Customers cannot see or edit the new column (the guard trigger resets customer writes). The existing status values (`open`, `in_progress`, `resolved`) are unchanged, so the app's ticket screens keep working. |
| **ERP app** (`erp-app/src/app/(app)/support/index.tsx`) | Not required. It already decides "waiting" by "last message is not the signed-in user", which is close to the Needs reply rule used here. Later it can adopt the shared definition and the new read marker so both desk surfaces agree on what is new. It also fetches every ticket message and every chat message (same cost issue as P1), so it benefits from the phase 2 view. |

Order of dependency: backend migration first, then regenerate types, then admin web. The admin web changes that do not need the migration (layout, tabs, tiles from chats, category labels, sorting, filters) can ship before it; ticket "New" and the realtime fix need it.

---

## 8. Test plan

Add to `admin-web/tests` (Playwright is already configured):

| Case | Expectation |
|---|---|
| Fresh ticket appears | Tile, tab count, badge and row update without pressing Reload |
| Fresh chat message appears | Same for Inbox |
| Default tab | Opens the tab with more new items; tie goes to Tickets |
| Filters | Needs reply, Waiting, Resolved and All show the right sets; counts on chips match the rows |
| Sorting | Oldest waiting item is first under Needs reply |
| Read behaviour | Click marks read; initial load does not; Mark unread restores the marker |
| Reply | Ticket moves to in progress and Waiting; chat moves to waiting on customer |
| Customer replies to resolved | Item returns to Needs reply with status Open |
| Notification deep link | Ticket and chat notifications select the right thread |
| Narrow width (under 980 px) | Queue, then thread with Back; no clipped list |
| Keyboard and screen reader | Tabs arrow keys; row labels announce state; focus lands in the thread after opening |
| Category labels | `general`, `payments`, `cleaner`, `app` show readable labels |
| Customer cannot clear read marker | An update from a customer session leaves `last_read_by_staff_at` unchanged |

---

## 9. Rollout

| Phase | Content | Needs migration |
|---|---|---|
| 1. Layout and counts | Attention strip, tabs, filters, sorting, row design, shared thread component, category labels, narrow-screen drill-in, no auto-read on load. Chat "new" and needs-reply from existing data. Ticket needs-reply from last sender (no marker yet). | No |
| 2. Ticket read state and realtime | Section 5.1 and 5.2, `markTicketRead`, `live.ts`, badge rule, tab title count, notification deep links | Yes |
| 3. Cost and polish | `support_desk_queue()` view or RPC, separate support live channel, keyboard shortcuts, optional merged "all needs reply" list | Optional |

Phase 1 alone already fixes L1 to L3, L5 to L8 and C4. Phase 2 fixes L4, C1 to C3 and L9 for tickets.

---

## 10. Decisions to confirm

1. **Waiting-age thresholds** (1 h amber, 24 h overdue). Does the desk have a response-time target?
2. **Default tab rule** (more new items wins, tie goes to Tickets). Is Tickets the right tie-break?
3. **One badge or two** in the sidebar. This document keeps one number (chats plus tickets needing reply). The split lives on the Support page.
4. **Merged queue.** The ERP app already shows tickets and chats as one queue. If the desk prefers that here too, add an "All needs reply" tab in phase 3 using the shared `QueueItem`.
5. **Who can resolve and reopen.** Today any desk role can. No role change is proposed.
6. **Chat read-marker guard.** Confirm whether the chat table needs the same customer-write guard (5.1 note).

---

## 11. Implementation progress (in-file tracker)

**Last updated:** 2026-12-19.

| Phase / item | Status | Evidence | Notes |
|---|---|---|---|
| Phase 1: layout, tiles, tabs, filters, sorting, row design, shared thread, category labels, narrow-screen drill-in, no auto-read on load | Done (code + build) | `admin-web` `npm run typecheck` pass; `npm run build` pass | Not yet viewed in a browser |
| Phase 2: database (`last_read_by_staff_at`, backfill, `touch_support_ticket`, read-marker guards for tickets and chats, realtime tables) | Done | Migration `20261219100000_support_ticket_read_state.sql` applied locally; SQL checks in a rolled-back transaction: customer message leaves marker null, customer update cannot set it, desk reply stamps marker and sets `in_progress`. Pushed to hosted `qdnlclphbnsddnixqnkv` on 2026-12-19 | Browser pass of Support page still pending |
| Phase 2: admin-web data layer (`markTicketRead`, `markTicketUnread`, `markSupportUnread`, `lib/support-queue.ts`, `last_read_by_staff_at` in `database.types.ts`) | Done | Included in the typecheck above | — |
| Phase 2: live updates, badge, tab title, notification deep links, separate support channel | Done (code + build) | `lib/live.ts` `subscribeToSupport`; `lib/nav-badges.ts` needs-reply rule; `lib/notification-routes.ts` `supportFocusForNotification`; `App.tsx` title count | Live channel not yet checked in a browser |
| Phase 3: cost and polish (`support_desk_queue()` view/RPC, keyboard shortcuts, merged needs-reply list) | Deferred (optional) | — | Optional; sender-name lookups in thread loaders now fetch only the senders in that thread; revisit when cost becomes a problem |
| Browser pass (Playwright or manual) for this page | Pending manual | — | Code and build verified; manual/browser check still required before calling the page verified |
| Section 10 decisions | Defaults used | Waiting-age 1 h amber / 24 h overdue; default tab = more new items, tie Tickets; one sidebar badge; no role change; chat read-marker guard added | Confirm with the desk |

### Files changed for this plan

- `backend/supabase/migrations/20261219100000_support_ticket_read_state.sql` (new)
- `admin-web/src/lib/support-queue.ts` (new)
- `admin-web/src/pages/support/AttentionStrip.tsx`, `SupportQueue.tsx`, `SupportThread.tsx`, `useSupportData.ts` (new)
- `admin-web/src/pages/Support.tsx` (rewritten as the thin page)
- `admin-web/src/lib/support.ts`, `admin-web/src/lib/tickets.ts`, `admin-web/src/lib/nav-badges.ts`, `admin-web/src/lib/live.ts`, `admin-web/src/lib/notification-routes.ts`, `admin-web/src/lib/database.types.ts`
- `admin-web/src/App.tsx`, `admin-web/src/styles.css`

### Session log

| Date | Change | Evidence |
|---|---|---|
| 2026-12-19 | Phases 1 and 2 built: attention strip, Tickets/Inbox tabs, filters, search, shared queue and thread, ticket read marker and guard, realtime channel, badge rule, tab title, deep links | Local migration applied and SQL checks passed; admin-web typecheck and build passed; browser pass not done |
