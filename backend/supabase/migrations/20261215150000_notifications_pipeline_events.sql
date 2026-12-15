-- Notifs & State — Phase 2 follow-up: the remaining event triggers.
--
-- Adds payment received / failed, cash dispute, inspection required / scheduled
-- / submitted and job-cost events on `emit_event`. Commission events wait for
-- the sales schema (Phase 6). Manager visibility of job costs stays off until
-- §12 item 5 is decided, so job-cost events go to admins as in-app rows only.

-- emit_event: support row-only notifications and the new audience types --------

drop function if exists public.emit_event(text, text, uuid, uuid, jsonb, jsonb);

create or replace function public.emit_event(
  p_event_key text,
  p_type text,
  p_actor uuid,
  p_booking uuid,
  p_title_by_audience jsonb,
  p_payload jsonb default '{}'::jsonb,
  p_push boolean default true
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event_id uuid;
  v_category text;
  v_inserted integer := 0;
  v_data jsonb := coalesce(p_payload, '{}'::jsonb);
  r record;
  v_text jsonb;
  v_title text;
  v_body text;
  v_push_state text;
begin
  if p_event_key is null or btrim(p_event_key) = '' or p_type is null then
    return 0;
  end if;

  v_category := case
    when p_type in ('support_ticket', 'support_message') then 'support'
    when p_type like 'cash_%' then 'cash'
    when p_type like 'inspection_%' then 'inspection'
    else 'booking'
  end;

  insert into public.events (event_key, type, booking_id, actor_id, payload)
  values (p_event_key, p_type, p_booking, p_actor, v_data)
  on conflict (event_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    return 0;
  end if;

  for r in
    select er.user_id, er.audience
      from public.event_recipients(p_type, p_booking, v_data) er
     where er.user_id is not null
       and (p_actor is null or er.user_id <> p_actor)
  loop
    v_text := coalesce(p_title_by_audience -> r.audience, p_title_by_audience -> '*');
    if v_text is null then
      continue;
    end if;

    v_title := coalesce(v_text ->> 'title', 'Gabfix');
    v_body := coalesce(v_text ->> 'body', '');
    v_push_state := case
      when p_push
        and not coalesce((v_text -> 'rowOnly') = 'true'::jsonb, false)
        then 'pending'
      else 'row_only'
    end;

    insert into public.notifications (
      user_id, title, body, type, category, data, event_key, actor_id, push_state
    )
    values (
      r.user_id,
      v_title,
      v_body,
      coalesce(nullif(v_data ->> 'type', ''), 'general'),
      v_category,
      v_data || jsonb_build_object('audience', r.audience),
      p_event_key,
      p_actor,
      v_push_state
    )
    on conflict (user_id, event_key) where event_key is not null do nothing;

    if found then
      v_inserted := v_inserted + 1;
      insert into public.event_recipients (event_id, user_id, event_key)
      values (v_event_id, r.user_id, p_event_key)
      on conflict (user_id, event_key) do nothing;
    end if;
  end loop;

  return v_inserted;
end;
$$;

revoke all on function public.emit_event(text, text, uuid, uuid, jsonb, jsonb, boolean) from public;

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

-- Trigger: payment paid / failed ----------------------------------------------

create or replace function public.notify_payment_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ref text;
  v_amount text;
  v_route text;
  v_data jsonb;
  v_actor uuid := public.my_profile_id();
  v_text jsonb;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;

  if new.status not in ('paid', 'failed') then
    return new;
  end if;

  if new.booking_id is null then
    return new;
  end if;

  select b.reference into v_ref from public.bookings b where b.id = new.booking_id;
  v_amount := 'UGX ' || trim(to_char(new.amount, 'FM999,999,999'));
  v_route := '/jobs/' || new.booking_id::text;
  v_data := jsonb_build_object(
    'type', 'booking',
    'route', v_route,
    'bookingId', new.booking_id,
    'reference', v_ref,
    'paymentId', new.id
  );

  if new.status = 'paid' then
    perform public.emit_event(
      'payment:' || new.id::text || ':paid',
      'payment_received',
      v_actor,
      new.booking_id,
      jsonb_build_object(
        'customer', jsonb_build_object(
          'title', 'Payment received',
          'body', format('We received %s for %s. Thank you.', v_amount, coalesce(v_ref, 'your booking'))
        ),
        'manager', jsonb_build_object(
          'title', 'Payment received',
          'body', format('%s was paid for %s.', v_amount, coalesce(v_ref, 'a booking')),
          'rowOnly', true
        )
      ),
      v_data
    );
  else
    v_text := jsonb_build_object(
      'title', 'Payment failed',
      'body', format('A %s payment failed for %s.', v_amount, coalesce(v_ref, 'a booking'))
    );
    perform public.emit_event(
      'payment:' || new.id::text || ':failed',
      'payment_failed',
      v_actor,
      new.booking_id,
      jsonb_build_object('manager', v_text, 'admin', v_text),
      v_data
    );
  end if;

  return new;
end;
$$;

revoke all on function public.notify_payment_change() from public;

drop trigger if exists payments_notify_change on public.payments;
create trigger payments_notify_change
  after insert or update of status on public.payments
  for each row execute function public.notify_payment_change();

-- Trigger: cash dispute opened ------------------------------------------------

create or replace function public.notify_cash_dispute_created()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tech_name text;
  v_text jsonb;
begin
  select coalesce(nullif(btrim(p.full_name), ''), 'A technician')
    into v_tech_name
    from public.profiles p
   where p.id = new.technician_id;

  v_text := jsonb_build_object(
    'title', 'Cash dispute opened',
    'body', format(
      '%s reported a cash difference: expected UGX %s, received UGX %s.',
      v_tech_name,
      trim(to_char(new.expected_amount, 'FM999,999,999')),
      trim(to_char(new.received_amount, 'FM999,999,999'))
    )
  );

  perform public.emit_event(
    'cash_dispute:' || new.id::text,
    'cash_dispute',
    public.my_profile_id(),
    null,
    jsonb_build_object('technician', v_text, 'manager', v_text, 'admin', v_text),
    jsonb_build_object(
      'type', 'cash_dispute',
      'route', '/cash',
      'disputeId', new.id,
      'technicianId', new.technician_id
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_cash_dispute_created() from public;

drop trigger if exists cash_disputes_notify_created on public.cash_disputes;
create trigger cash_disputes_notify_created
  after insert on public.cash_disputes
  for each row execute function public.notify_cash_dispute_created();

-- Trigger: inspection required / scheduled / submitted ------------------------

create or replace function public.notify_inspection_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking_id uuid := new.booking_id;
  v_ref text;
  v_route text;
  v_data jsonb;
  v_when text;
  v_actor uuid := public.my_profile_id();
  v_text jsonb;
begin
  if v_booking_id is null and new.quote_id is not null then
    select q.booking_id into v_booking_id from public.quotes q where q.id = new.quote_id;
  end if;

  if v_booking_id is null or new.status = 'withdrawn' then
    return new;
  end if;

  select b.reference into v_ref from public.bookings b where b.id = v_booking_id;
  v_route := '/inspections/' || new.id::text;
  v_data := jsonb_build_object(
    'type', 'inspection',
    'route', v_route,
    'inspectionId', new.id,
    'bookingId', v_booking_id,
    'reference', v_ref,
    'technicianId', new.inspector_id
  );

  if new.status = 'required'
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    perform public.emit_event(
      'inspection:' || new.id::text || ':required',
      'inspection_required',
      v_actor,
      v_booking_id,
      jsonb_build_object(
        'customer', jsonb_build_object(
          'title', 'Inspection required',
          'body', format('We need to inspect %s before we can quote.', coalesce(v_ref, 'your booking'))
        ),
        'manager', jsonb_build_object(
          'title', 'Inspection required',
          'body', format('%s needs an inspection visit.', coalesce(v_ref, 'A booking'))
        ),
        'technician', jsonb_build_object(
          'title', 'Inspection visit assigned',
          'body', format('%s needs an inspection visit.', coalesce(v_ref, 'A booking'))
        )
      ),
      v_data
    );
  elsif new.status = 'scheduled'
        and (
          tg_op = 'INSERT'
          or old.status is distinct from 'scheduled'
          or old.scheduled_at is distinct from new.scheduled_at
          or old.inspector_id is distinct from new.inspector_id
        ) then
    v_when := case
      when new.scheduled_at is null then 'soon'
      else to_char(new.scheduled_at at time zone 'Africa/Kampala', 'DD Mon HH24:MI')
    end;
    perform public.emit_event(
      'inspection:' || new.id::text || ':scheduled:'
        || extract(epoch from coalesce(new.scheduled_at, clock_timestamp()))::bigint::text,
      'inspection_scheduled',
      v_actor,
      v_booking_id,
      jsonb_build_object(
        'customer', jsonb_build_object(
          'title', 'Inspection scheduled',
          'body', format('Your inspection visit for %s is booked for %s.', coalesce(v_ref, 'your booking'), v_when)
        ),
        'manager', jsonb_build_object(
          'title', 'Inspection scheduled',
          'body', format('Inspection for %s is booked for %s.', coalesce(v_ref, 'a booking'), v_when)
        ),
        'technician', jsonb_build_object(
          'title', 'Inspection scheduled',
          'body', format('Inspection for %s is booked for %s.', coalesce(v_ref, 'a booking'), v_when)
        )
      ),
      v_data
    );
  elsif new.status = 'submitted'
        and tg_op = 'UPDATE'
        and old.status is distinct from 'submitted' then
    perform public.emit_event(
      'inspection:' || new.id::text || ':submitted',
      'inspection_submitted',
      v_actor,
      v_booking_id,
      jsonb_build_object(
        'customer', jsonb_build_object(
          'title', 'Inspection report ready',
          'body', format('The inspection report for %s is ready.', coalesce(v_ref, 'your booking'))
        ),
        'manager', jsonb_build_object(
          'title', 'Inspection submitted',
          'body', format('The inspection report for %s was submitted.', coalesce(v_ref, 'a booking'))
        ),
        'technician', jsonb_build_object(
          'title', 'Inspection submitted',
          'body', format('Your inspection report for %s was submitted.', coalesce(v_ref, 'a booking'))
        )
      ),
      v_data
    );
  end if;

  return new;
end;
$$;

revoke all on function public.notify_inspection_change() from public;

drop trigger if exists inspections_notify_change on public.inspections;
create trigger inspections_notify_change
  after insert or update of status, inspector_id, scheduled_at on public.inspections
  for each row execute function public.notify_inspection_change();

-- Trigger: job cost entered (admin row only until §12 item 5 is decided) ------

create or replace function public.notify_job_cost_entered()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ref text;
  v_text jsonb;
begin
  select b.reference into v_ref from public.bookings b where b.id = new.booking_id;

  v_text := jsonb_build_object(
    'title', 'Job cost entered',
    'body', format(
      'UGX %s · %s%s.',
      trim(to_char(new.amount, 'FM999,999,999')),
      coalesce(nullif(btrim(new.description), ''), 'Cost'),
      case when v_ref is not null then ' · ' || v_ref else '' end
    ),
    'rowOnly', true
  );

  perform public.emit_event(
    'job_cost:' || new.id::text,
    'job_cost',
    public.my_profile_id(),
    new.booking_id,
    jsonb_build_object('admin', v_text),
    jsonb_build_object(
      'type', 'booking',
      'route', '/jobs/' || new.booking_id::text,
      'bookingId', new.booking_id,
      'reference', v_ref,
      'costId', new.id
    ),
    false
  );

  return new;
end;
$$;

revoke all on function public.notify_job_cost_entered() from public;

drop trigger if exists job_costs_notify_entered on public.job_costs;
create trigger job_costs_notify_entered
  after insert on public.job_costs
  for each row execute function public.notify_job_cost_entered();
