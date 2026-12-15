-- Notifs & State — restore the client-app push workflow on the new pipeline.
--
-- Chat messages (`notify_booking_message`) and staff replies on support
-- messages (`notify_support_message`) still called `queue_expo_push` directly,
-- bypassing retries, receipts and dead-token cleanup. They now emit pipeline
-- events with explicit recipients, so every customer-app event that existed
-- before (booking status, quote, assignment, reschedule, edit, cancel, payment,
-- inspection, chat and support replies) is delivered by `push-dispatch`.
--
-- Chat rows stay type `chat` so they never appear in the Alerts list or count
-- toward the badge; only the push is sent, as before.

create or replace function public.event_recipients(
  p_type text,
  p_booking_id uuid,
  p_payload jsonb default '{}'::jsonb
)
returns table (user_id uuid, audience text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with b as (
    select * from public.bookings where id = p_booking_id
  ),
  staff as (
    select id, role::text as role from public.profiles where status = 'active'
  ),
  active_techs as (
    select distinct ja.technician_id as id
    from public.job_assignments ja
    where ja.booking_id = p_booking_id
      and ja.status not in ('removed', 'declined')
  )
  -- Customer
  select b.customer_id, 'customer'
    from b
   where b.customer_id is not null
     and p_type in (
       'booking_status_changed', 'booking_rescheduled', 'booking_updated',
       'assignment_assigned', 'quote_changed', 'payment_received',
       'inspection_required', 'inspection_scheduled', 'inspection_submitted'
     )
  union
  -- Assigned technicians on job-wide events and cancellation
  select t.id, 'technician'
    from active_techs t
   where p_type in ('booking_rescheduled', 'booking_updated')
      or (p_type = 'booking_status_changed' and coalesce(p_payload ->> 'status', '') = 'cancelled')
  union
  -- One technician named in the payload (assignment, removal, dispute, inspection)
  select p.id, 'technician'
    from public.profiles p
   where p.id = nullif(p_payload ->> 'technicianId', '')::uuid
     and p.status = 'active'
     and p_type in (
       'assignment_assigned', 'assignment_removed', 'cash_dispute',
       'inspection_required', 'inspection_scheduled', 'inspection_submitted'
     )
  union
  -- Explicit recipients (booking chat participants, support-message customer)
  select r.id, coalesce(nullif(r.audience, ''), 'customer')
    from jsonb_to_recordset(coalesce(p_payload -> 'recipients', '[]'::jsonb))
      as r(id uuid, audience text)
   where r.id is not null
     and p_type in ('chat_message', 'support_message')
  union
  -- Manager: every progress step and workflow event
  select s.id, 'manager'
    from staff s
   where s.role = 'manager'
     and p_type in (
       'booking_created', 'booking_status_changed', 'booking_rescheduled',
       'booking_updated', 'assignment_assigned', 'assignment_removed',
       'assignment_accepted', 'assignment_declined', 'quote_changed',
       'cash_handover', 'cleaner_request', 'payment_received', 'payment_failed',
       'cash_dispute', 'inspection_required', 'inspection_scheduled',
       'inspection_submitted'
     )
  union
  -- Admin: current volume kept, plus exceptions and job-cost rows
  select s.id, 'admin'
    from staff s
   where s.role = 'admin'
     and p_type in (
       'booking_created', 'booking_status_changed', 'cash_handover',
       'support_ticket', 'cleaner_request', 'assignment_declined',
       'payment_failed', 'cash_dispute', 'job_cost'
     )
  union
  -- Customer relations: new bookings, support tickets, own cancellations
  select s.id, 'customer_relations'
    from staff s
   where s.role = 'customer_relations'
     and (
       p_type in ('booking_created', 'support_ticket')
       or (
         p_type = 'booking_status_changed'
         and coalesce(p_payload ->> 'status', '') = 'cancelled'
         and exists (select 1 from b where b.created_by = s.id)
       )
     )
$$;

revoke all on function public.event_recipients(text, uuid, jsonb) from public;

-- Booking chat: push the message to the other thread participants ------------

create or replace function public.notify_booking_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_thread public.booking_threads;
  v_reference text;
  v_sender text;
  v_title text;
  v_body text;
  v_recipients jsonb;
begin
  select * into v_thread
  from public.booking_threads
  where id = new.thread_id;

  if v_thread.id is null then
    return new;
  end if;

  select b.reference into v_reference
  from public.bookings b
  where b.id = v_thread.booking_id;

  select p.full_name into v_sender
  from public.profiles p
  where p.id = new.sender_id;

  v_title := format('%s · %s', coalesce(v_sender, 'New message'), coalesce(v_reference, 'Gabfix'));
  v_body := coalesce(
    nullif(left(btrim(new.body), 140), ''),
    case new.media_kind when 'video' then 'Video' else 'Photo' end
  );

  select coalesce(
           jsonb_agg(jsonb_build_object('id', people.recipient, 'audience', 'participant')),
           '[]'::jsonb
         )
    into v_recipients
    from (
      select v_thread.customer_id as recipient
      union
      select v_thread.lead_id
      union
      select ja.technician_id
      from public.job_assignments ja
      where ja.booking_id = v_thread.booking_id
        and ja.status <> 'removed'
    ) people
   where people.recipient is not null
     and people.recipient <> new.sender_id;

  if jsonb_array_length(v_recipients) = 0 then
    return new;
  end if;

  -- Chat stays at the chat level: no row in the Alerts list, only a push.
  perform public.emit_event(
    'chat_message:' || new.id::text,
    'chat_message',
    new.sender_id,
    v_thread.booking_id,
    jsonb_build_object('*', jsonb_build_object('title', v_title, 'body', v_body)),
    jsonb_build_object(
      'type', 'chat',
      'threadId', v_thread.id,
      'bookingId', v_thread.booking_id,
      'reference', v_reference,
      'recipients', v_recipients
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_booking_message() from public;

-- Support reply: push to the customer when the sender is not the customer ----

create or replace function public.notify_support_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conversation public.support_conversations;
  v_title text := 'Gabfix Support';
  v_body text;
begin
  select * into v_conversation
  from public.support_conversations
  where id = new.conversation_id;

  if v_conversation.id is null then
    return new;
  end if;

  if new.sender_id = v_conversation.customer_id then
    return new;
  end if;

  if v_conversation.customer_id is null then
    return new;
  end if;

  v_body := coalesce(nullif(left(btrim(new.body), 140), ''), 'New message');

  perform public.emit_event(
    'support_message:' || new.id::text,
    'support_message',
    new.sender_id,
    null,
    jsonb_build_object('*', jsonb_build_object('title', v_title, 'body', v_body)),
    jsonb_build_object(
      'type', 'support',
      'conversationId', v_conversation.id,
      'reference', v_conversation.reference,
      'recipients', jsonb_build_array(
        jsonb_build_object('id', v_conversation.customer_id, 'audience', 'customer')
      )
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_support_message() from public;
