-- Notifs & State — push targets: page sections.
--
-- A push that opens a booking, ticket or chat is only useful if it also lands on
-- the part of that screen the message is about. Every payload now carries a
-- `section` key next to `route`/`bookingId`/`conversationId`/`threadId`:
--
--   booking  → the booking page (its first section)
--   quote    → the quote (P25) or the booking when the request was created from a quote
--   support  → the ticket thread (P22b)
--   chat     → the thread (P27c), the conversation that is open
--   inspection/cash/cost/cleaner-request → the page that shows that record
--
-- The client apps read `data.section` and scroll/highlight that section once the
-- route is open. Section names are stable constants in both apps; a push that
-- carries none still opens the page, so this is additive.
--
-- The in-app rows get the same data: tapping an alert should land on the same
-- section as the matching push. Nothing here changes who receives a notification.

begin;

create or replace function public.push_section(
  p_type text,
  p_payload jsonb
)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_type = 'chat_message' then null
    when p_type in ('support_message', 'support_ticket') then 'thread'
    when p_type like 'inspection_%' then 'inspection'
    when p_type like 'payment_%' then 'payment'
    when p_type = 'cash_dispute' then 'dispute'
    when p_type = 'cash_handover' then 'handover'
    when p_type = 'job_cost' then 'cost'
    when p_type = 'cleaner_request' then 'cleaner'
    else 'booking'
  end;
$$;

revoke all on function public.push_section(text, jsonb) from public;
grant execute on function public.push_section(text, jsonb) to authenticated, service_role;

-- Every payload in this project stores the destination in `data.section` (or
-- `route` when there is no section). This back-fills rows written before this
-- migration so an old alert still opens the same page a matching push opens.
update public.notifications
   set data = data || jsonb_build_object('section', public.push_section(type, data))
 where coalesce(data ->> 'section', '') = ''
   and type in ('chat_message', 'support_message', 'support_ticket',
                'inspection_required', 'inspection_scheduled', 'inspection_submitted',
                'payment_received', 'payment_failed', 'cash_dispute', 'cash_handover',
                'job_cost', 'cleaner_request', 'booking_updated', 'booking_rescheduled',
                'booking_status_changed', 'quote_changed', 'assignment_assigned',
                'assignment_removed', 'assignment_accepted', 'assignment_declined');
-- Chat stays at the conversation level on purpose: the thread page is opened by
-- tapping the row, and the thread is already the whole screen.

-- The quote trigger and the booking triggers both write `route`; the quote page
-- needs its own key so a quote push does not open a booking page on desktop.
update public.notifications
   set data = data || jsonb_build_object('section', 'quote')
 where type = 'quote'
   and coalesce(data ->> 'section', '') = '';

commit;