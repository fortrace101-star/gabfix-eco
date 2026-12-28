# GabFix ERP app: UI redesign

GabFix · Staff app · Proposal, 28 December 2026

## Goal

Keep a different workspace for each staff type, as the app has today, and make each one obvious to use. A person opening the app should see what needs doing now and be able to do it in one tap.

This proposal treats “technician types” as the staff roles the app already separates, and also covers how technicians in different trades should differ. It is based on reading the code, not on watching staff use the app, so test it with real users before building everything.

## Where the app is today

| Role | Current tabs | Home shows |
| --- | --- | --- |
| Technician | Home, Jobs, Schedule, Cash, Profile | Next job, today’s work, inspections, quick actions |
| Manager | Home, Dispatch, Approvals, Team, Profile | Decision queue, team jobs, exceptions |
| Owner (admin) | Home, Money, Staff, Activity, Profile | Company pulse, needs you, new bookings, staff |
| Customer relations | Home, Chat, Profile | Awaiting a reply, follow-ups, customer search |
| Sales operator | Home, Leads, Follow-ups, Customers, Commission | Follow-ups, pipeline, commission |
| Laundry operator | Home, Laundry, Profile | Orders by stage, due today, shop cash and machines |

Trades (cleaning, electrical, plumbing, handyman, pest control, masonry, painting) are stored as technician skills, but the technician screens do not change with them.

### Main problems on the technician side

- The job screen is one long scroll: status, customer, address, work, cash, photos, crew and history all have similar weight.
- The cash form shows at every stage, including before work starts.
- The address cannot be opened for directions from the job screen.
- The crew list shows Lead or Helper without names.
- Location sharing shows only a small banner, starts only from the “On the way” tap, and has no retry.

## Design rules for every role

1. **One primary action per screen**, fixed at the bottom within thumb reach.
2. **Now before later.** The top of Home answers “what do I do next?”
3. **Show things when they matter.** Cash appears when money can be collected, and completion photos when work is ending.
4. **At most five tabs**, with words under the icons.
5. **Status is never colour alone.** Pair each colour with a label.
6. **Every failure says what to do.** This covers location, uploads and offline changes.
7. **Keep the current brand.** Use the existing green and yellow colours, spacing and type.

## Technician workspace

### Tabs

**Today, Jobs, Money, Profile.** Today replaces Home. Jobs takes in Schedule, with a List and Calendar switch. Money is the current Cash screen: what you hold, what you handed over and what is waiting for confirmation.

### Today screen

1. A large current job card: time, area, service, customer and one button for the next step.
2. The rest of the day as a timeline, in time order.
3. Alerts only when there is something to fix, such as location turned off or changes waiting to sync.

### Job screen by stage

A progress bar runs across the top: **Assigned → On the way → Working → Done**.

| Stage | What is shown | Main button | Also available |
| --- | --- | --- | --- |
| Assigned | Time, address, work list, customer notes | On the way | Call, message, directions |
| On the way | Directions, live sharing status, customer contact | I have arrived, start work | Retry or stop sharing |
| Working | Checklist, before and after photos, notes, crew names | Finish job | Call, message, report a problem |
| Finishing | After photos, billed hours if hourly, cash collected | Confirm completion | Back to the job |
| Done | Summary and payment status | Next job | Full history |

History and anything rarely needed sit under a collapsed **Details** section.

### Location sharing status

| State | Message | Action |
| --- | --- | --- |
| Sending | Customer can see you. Last sent 20 seconds ago | Stop sharing |
| Waiting | Getting your location | None |
| Permission missing | Customer cannot see you | Open settings |
| Send failed | Your location did not send | Try again |

## Differences by trade

All technicians share the same layout and stages. Only the **Working** stage changes, according to the service booked, so someone with two skills gets the right tools for each job. The fields below are a starting suggestion to confirm with your technicians.

| Trade | Checklist and fields |
| --- | --- |
| Cleaning | Rooms or areas, supplies used, before and after photos per area |
| Electrical | Safety check (power isolated), fault found, parts used, test result |
| Plumbing | Water shut off, leak or fault found, parts used, pressure or leak test |
| Handyman | Task list, materials used, anything left unfinished |
| Pest control | Pest type, product used and where, safe re-entry time for the customer |
| Masonry | Measurements, materials, progress photos, curing instructions |
| Painting | Surfaces and rooms, colour code, coats done, drying time |

## Other roles

| Role | Proposed tabs | First thing on Home | Main action |
| --- | --- | --- | --- |
| Manager | Today, Dispatch, Approvals, Team, Profile | Unassigned, late and waiting items | Assign technician |
| Owner | Overview, Money, Staff, Activity, Profile | Today’s takings, open jobs, exceptions | Review what needs you |
| Customer relations | Inbox, Customers, Follow-ups, Profile | Oldest unanswered message first | Reply |
| Sales operator | Today, Leads, Customers, Commission, Profile | Follow-ups due and overdue | Call or log outcome |
| Laundry operator | Today, Orders, Machines, Prices, Profile | Pickups, deliveries and orders ready for the next stage | New order |

Sales follow-ups move into Today and Leads, which frees a tab for Profile.

## Build order

1. **Technician job screen:** stages, one main button, directions and location status. This also needs the location sharing fixes.
2. **Technician tabs and Today screen.**
3. **Manager dispatch and approvals.**
4. **Trade checklists**, which need new database fields and a way to show results in the web and client apps.
5. **Remaining roles.**

The first two steps are mostly app changes. Manager and other role changes should be checked against current permissions, and trade checklists need backend work before the screens.

## How to tell it worked

Ask two or three people in each role to do their most common task without help. For technicians: find the next job, get directions, start it, add a photo, collect cash and finish. Note where they hesitate, and time it before and after the redesign.

## Open decisions

- Does “technician types” mean staff roles, trades, or both?
- Should helpers see cash and the finish button, or only the lead?
- Which trades are busy enough to get checklists first?
- Do technicians need a language other than English?

## Detailed implementation plan

This plan follows the build order above. Until the open decisions are settled, it assumes both roles and trades are covered and that current permissions stay as they are. Each phase ends with a build you can test, and the next starts only when its checks pass. File paths are inside `erp-app/src` unless stated.

### Phase 0: Prepare

- Fix the location problem first: send one position when “On the way” is tapped, report failures and allow a retry (`lib/location-sharing.ts`, `app/(app)/jobs/[id].tsx`).
- Make the backend tracking lookup find whichever crew member is sharing (`backend/supabase/functions/api/index.ts`).
- Record screenshots of the current screens for before and after comparison.
- Time two or three technicians doing the common tasks today.

**Done when:** the client app shows a moving technician and an arrival time on a real trip.

### Phase 1: Shared building blocks

| Component | Purpose |
| --- | --- |
| `StageProgress` | Assigned, On the way, Working, Done |
| `PrimaryActionBar` | One fixed main button with loading and offline states |
| `JobCard` | Time, area, service, customer and status, used on Today and Jobs |
| `SharingStatus` | Sending, waiting, permission missing, send failed |
| `DetailsSection` | Collapsed history and less used information |

Put these in `components/`, using the existing values in `theme/tokens.ts`.

**Done when:** each component shows all its states on a small Android phone with large text turned on.

### Phase 2: Technician job screen

1. Split `app/(app)/jobs/[id].tsx` into one view per stage, keeping data loading and actions in one place. Do this without changing how it looks, and test it.
2. Apply the stage layout and the single main button.
3. Add a Directions button that opens the phone’s maps app at the job pin, or searches the written address if there is no pin.
4. Show crew names beside Lead and Helper, after checking technicians are allowed to read them.
5. Show cash only from the Working stage, with any amount already recorded still visible under Details. Confirm that no job needs cash collected earlier.
6. Move after photos, billed hours and cash into the Finishing step.
7. Keep offline queuing for status changes and cash.

**Done when:** a job can go from Assigned to Done on a real phone, both online and with data off partway through.

### Phase 3: Technician tabs and Today screen

- Change the technician entry in `lib/nav.ts` to Today, Jobs, Money, Profile.
- Rebuild `features/technician/home.tsx` around the current job card and the day’s timeline.
- Add the List and Calendar switch to Jobs, reusing `components/jobs/week-calendar.tsx`.
- Keep old schedule and cash links working, so notifications still open the right screen.
- Keep inspection visits visible on Today.

**Done when:** every existing notification opens correctly and a technician reaches the next job in one tap.

### Phase 4: Manager

- Put unassigned, late and waiting items at the top of Home, each with its action.
- On Dispatch, show each technician’s skills and the day’s load while assigning.
- Group Approvals by type, showing the facts needed to decide on each card.

**Done when:** a manager can assign a new booking and clear an approval without leaving those two screens.

### Phase 5: Trade checklists

1. **Database:** add checklist templates linked to skills, and answers saved per booking. Inspections already have a checklist field, but jobs need their own.
2. **Access rules:** assigned technicians can write answers; office staff can read them.
3. **Matching:** use the booked services and their linked skills to choose the checklist.
4. **ERP app:** show it in the Working stage and save answers offline.
5. **Web and client apps:** show results to the office, and decide what customers may see, such as pest control re-entry time.
6. **Pilot:** start with one busy trade, adjust it, then add the rest.

**Done when:** a pilot trade’s checklist is completed on real jobs and the office can read it.

### Phase 6: Other roles

| Role | Work |
| --- | --- |
| Owner | Reorder Home around takings, open jobs and exceptions |
| Customer relations | One inbox for chats and tickets, oldest first |
| Sales operator | Follow-ups on Today, Profile tab added, log an outcome from the lead |
| Laundry operator | Separate tabs for Orders, Machines and Prices; New order as the main button |

Do one role at a time and check that its permissions still hide what they should.

## Testing and release

The ERP app has no test script or test files that I found, so each phase needs a written checklist run on a real Android phone:

| Area | Check |
| --- | --- |
| Roles | Sign in as each role and open every tab |
| Job stages | Assigned, On the way, Working, Finishing, Done, Cancelled |
| Connectivity | No data, weak data, reconnect and sync |
| Permissions | Location and camera allowed, refused, then allowed later |
| Crew | Lead and helper on separate phones |
| Screen | Small phone, large text, bright sunlight |

Also run `npm run lint` and a TypeScript check. Release each phase to a few staff first, keep the previous build available, and widen only after a few days without blocking problems.

## Risks

| Risk | How to reduce it |
| --- | --- |
| Redesign breaks cash or status actions | Keep the existing database functions and change the screens around them |
| Staff are confused by the change | Show two or three people early and give a one-page guide |
| Checklists slow technicians down | Keep them short and mostly tap to tick |
| Scope grows | Finish the technician phases before starting other roles |

## Code snippets by phase

These are starting points written against the current code. They have not been run or type-checked, so test each one as part of its phase.

### Phase 0: send a location at once and record failures

In `erp-app/src/lib/location-sharing.ts`, add one sender used by both the background task and the first send.

```ts
const RESULT_KEY = 'gabfix.sharingLastSend';

async function sendLocation(bookingId: string, point: Location.LocationObject) {
  let failure: string | null = null;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Not signed in');

    const response = await fetch(`${env.supabaseUrl}/functions/v1/api/technician/location`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId,
        lat: point.coords.latitude,
        lng: point.coords.longitude,
        accuracy: point.coords.accuracy,
        heading: point.coords.heading,
        speed: point.coords.speed,
        capturedAt: new Date(point.timestamp).toISOString(),
      }),
    });
    if (!response.ok) throw new Error(`Server replied ${response.status}`);
  } catch (error) {
    failure = error instanceof Error ? error.message : 'Send failed';
  }
  await AsyncStorage.setItem(RESULT_KEY, JSON.stringify({ at: Date.now(), failure }));
}

export async function getLastSend(): Promise<{ at: number; failure: string | null } | null> {
  const raw = await AsyncStorage.getItem(RESULT_KEY);
  return raw ? JSON.parse(raw) : null;
}
```

The background task then ends with `await sendLocation(bookingId, latest);`. In `startLocationSharing`, add this after saving the booking ID and before the check for an already running task:

```ts
try {
  const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  await sendLocation(bookingId, now);
} catch {
  // No fix yet: the background task sends the next one.
}
```

### Phase 0: find whichever crew member is sharing

In `backend/supabase/functions/api/index.ts`, inside the tracking route, replace the `lead` lookup and the location query. Keep the code that follows, and remove the extra closing brace left by the old `if (lead)`.

```ts
const activeIds = assignments
  .filter((row) => row.status !== 'removed')
  .map((row) => row.technician_id);

const { data: loc } = await admin
  .from('technician_locations')
  .select('technician_id, lat, lng, captured_at, route_polyline, route_eta_seconds, route_updated_at')
  .eq('booking_id', booking.id)
  .in('technician_id', activeIds)
  .order('captured_at', { ascending: false })
  .limit(1)
  .maybeSingle();

const lead = assignments.find((row) => row.technician_id === loc?.technician_id);

if (loc && lead) {
  // existing code that builds payload.cleaner and the route
}
```

### Phase 2: one place that decides the stage and button

```ts
export type Stage = 'assigned' | 'on_the_way' | 'working' | 'done' | 'closed';

export function stageFor(status: string): Stage {
  if (status === 'confirmed' || status === 'scheduled') return 'assigned';
  if (status === 'on_the_way') return 'on_the_way';
  if (status === 'in_progress') return 'working';
  if (status === 'completed') return 'done';
  return 'closed';
}

export const PRIMARY_ACTION = {
  assigned: { label: 'On the way', action: 'on_the_way' },
  on_the_way: { label: 'I have arrived, start work', action: 'start_job' },
  working: { label: 'Finish job', action: 'finish' },
  done: null,
  closed: null,
} as const;
```

`finish` opens the Finishing step; it is not a database action. Keep the current option to start a scheduled job without travelling as a secondary button.

### Phase 2: directions button

```ts
import { Linking } from 'react-native';

type Place = { latitude: number | null; longitude: number | null; line1: string; area: string | null };

export function openDirections(place: Place) {
  const destination =
    place.latitude != null && place.longitude != null
      ? `${place.latitude},${place.longitude}`
      : [place.line1, place.area, 'Uganda'].filter(Boolean).join(', ');

  return Linking.openURL(
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`,
  );
}
```

Add `latitude, longitude` to the `addresses(...)` part of the job query and its type.

### Phase 3: technician tabs

In `erp-app/src/lib/nav.ts`, replace the technician line in `ROLE_NAV`. The Money tab reuses the Cash route, so the owner’s Money screen is not affected.

```ts
technician: [
  { ...HOME_TAB, title: 'Today' },
  JOBS_TAB,
  { ...CASH_TAB, title: 'Money', icon: Wallet },
  PROFILE_TAB,
],
```

### Phase 5: checklist tables

A new migration in `backend/supabase/migrations`:

```sql
create table public.job_checklist_items (
  id uuid primary key default gen_random_uuid(),
  skill_id uuid not null references public.skills (id) on delete cascade,
  label text not null,
  position int not null default 0,
  active boolean not null default true
);

create table public.job_checklist_answers (
  booking_id uuid not null references public.bookings (id) on delete cascade,
  item_id uuid not null references public.job_checklist_items (id),
  value text not null,
  answered_by uuid not null default auth.uid(),
  answered_at timestamptz not null default now(),
  primary key (booking_id, item_id)
);

alter table public.job_checklist_items enable row level security;
alter table public.job_checklist_answers enable row level security;

create policy "checklist items read" on public.job_checklist_items
  for select to authenticated using (true);

create policy "checklist answers read" on public.job_checklist_answers
  for select to authenticated
  using (public.is_desk() or public.is_assigned_technician(booking_id));

create policy "checklist answers insert" on public.job_checklist_answers
  for insert to authenticated
  with check (public.is_assigned_technician(booking_id) and answered_by = auth.uid());

create policy "checklist answers update" on public.job_checklist_answers
  for update to authenticated
  using (public.is_assigned_technician(booking_id))
  with check (public.is_assigned_technician(booking_id) and answered_by = auth.uid());

grant select on public.job_checklist_items to authenticated;
grant select, insert, update on public.job_checklist_answers to authenticated;
```

Adding and editing checklist items needs its own office screen and write policy, or the first items can be seeded in the migration.

## Known bug: assigning technicians on Dispatch

On the manager’s Dispatch page, the technician assignment section of the job card shows an error. Fix this in **Phase 0**, before the redesign.

**Likely cause:** `erp-app/src/lib/rpc.ts` takes `supabase.rpc` out of the Supabase client before calling it, so it loses its connection to the client. Calling it that way with Supabase’s library produces `Cannot read properties of undefined (reading 'rest')`. The wording on a phone may differ slightly.

**Fix:** keep the function bound to the client.

```ts
const rpc = supabase.rpc.bind(supabase) as unknown as (
  fn: string,
  params?: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;
```

**Also affected:** the same helper is used by actions on the Approvals, Money, Leads, Staff and Team screens, so this one change should repair those too.

**Check:** open a booking on Dispatch and confirm the technician list loads, assign a lead and a helper, then try one action on each of the other screens.

## Decision: how bookings get confirmed

A booking that needs no quotation is confirmed automatically. A booking that needs one is confirmed when the customer accepts a price. The ERP app, the desktop dashboard and the client app all follow this, whoever creates the booking. Do this in **Phase 0**.

| Booking | Status when created | How it gets confirmed |
| --- | --- | --- |
| Every service has a fixed price | `confirmed` | Automatically |
| Any service needs a quotation | `requested` | Office sends a price, customer accepts |

### Why it behaves differently today

- Bookings created by staff or sales are saved as `requested` even when the price is fixed.
- The ERP app offers **Confirm booking** on quote bookings, which skips the price.
- A quote accepted by staff, for example by phone, is marked accepted but nothing confirms the booking.

### Changes

| Where | Change |
| --- | --- |
| Backend | Set the status from the services only, and confirm on quote acceptance in the database |
| ERP app | Remove **Bookings to confirm**; list quotes with send price, then record accept or decline; fix the Home count |
| Desktop dashboard | Remove the manual confirmation queue and its badge count |
| Client app | No change expected; test both booking paths |

In `backend/supabase/functions/api/index.ts`, where the booking is inserted:

```ts
status: anyQuote ? 'requested' : 'confirmed',
```

A new migration, so that every route to acceptance confirms the booking. It has not been run.

```sql
create or replace function public.confirm_on_quote_accept()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status public.booking_status;
begin
  if new.status = 'accepted' and old.status is distinct from new.status then
    if old.status <> 'quoted' or new.quoted_amount is null then
      raise exception 'send a price before accepting the quote' using errcode = '23514';
    end if;

    select status into v_status from public.bookings where id = new.booking_id for update;

    if v_status in ('requested', 'awaiting_confirmation') then
      update public.bookings
      set status = 'confirmed', total_price = new.quoted_amount,
          confirmed_at = now(), confirmed_by = public.my_profile_id()
      where id = new.booking_id;

      insert into public.booking_status_history (booking_id, from_status, to_status, changed_by, note)
      values (new.booking_id, v_status, 'confirmed', public.my_profile_id(), 'Quote accepted.');
    end if;
  end if;
  return new;
end;
$$;

create trigger quotes_confirm_booking
  after update of status on public.quotes
  for each row execute function public.confirm_on_quote_accept();
```

### Bookings already waiting

List fixed-price bookings still waiting, then confirm them after checking. Any quote request opened for them should be closed too.

```sql
select b.reference, b.source, b.total_price
from public.bookings b
where b.status in ('requested', 'awaiting_confirmation')
  and exists (select 1 from public.booking_items i where i.booking_id = b.id)
  and not exists (
    select 1 from public.booking_items i
    join public.services s on s.id = i.service_id
    where i.booking_id = b.id and s.pricing_type <> 'fixed'
  );
```

### Still to settle

- **Hourly services.** The system treats them like quote services today. The sample data prices basic and deep cleaning by the hour. This plan keeps that until you decide otherwise.
- **Sales proposals** are a separate approval and are unchanged.
- **Promo codes** are applied when a customer accepts in the app. Check what should happen when staff record the acceptance.

**Test:** create a fixed-price and a quote booking from the client app, desktop and ERP. Fixed ones confirm at once; quote ones confirm only after a sent price is accepted.
