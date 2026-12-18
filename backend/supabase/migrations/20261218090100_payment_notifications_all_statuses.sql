-- Notify the owner (admin) and managers on every payment status.
--
-- Before this, only `paid` and `failed` wrote an event, and the owner only got
-- `payment_failed`. Now a payment row notifies on pending, paid, failed and
-- refunded. Pending uses the new `payment_pending` type and refunded uses
-- `payment_refunded`; both land in the `payment` section of the console.

-- Recipient resolution: admin and manager get every payment event. ---------------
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
  -- One named sales recipient (proposal decided, commission, follow-up reminder)
  select p.id, coalesce(nullif(p_payload ->> 'audience', ''), 'sales_operator')
    from public.profiles p
   where p.id = nullif(p_payload ->> 'recipientId', '')::uuid
     and p.status = 'active'
     and p_type in (
       'sales_proposal_decided', 'commission_decided', 'commission_paid',
       'sales_follow_up_reminder'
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
       'payment_pending', 'payment_refunded',
       'cash_dispute', 'inspection_required', 'inspection_scheduled',
       'inspection_submitted'
     )
  union
  -- Admin: current volume kept, plus every payment status, exceptions and job costs
  select s.id, 'admin'
    from staff s
   where s.role = 'admin'
     and p_type in (
       'booking_created', 'booking_status_changed', 'cash_handover',
       'support_ticket', 'cleaner_request', 'assignment_declined',
       'payment_received', 'payment_failed', 'payment_pending', 'payment_refunded',
       'cash_dispute', 'job_cost'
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

-- Trigger: notify on every payment status, on insert and on status change. ------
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
  v_label text;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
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
    'paymentId', new.id,
    'status', new.status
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
          'body', format('%s was paid for %s.', v_amount, coalesce(v_ref, 'a booking'))
        ),
        'admin', jsonb_build_object(
          'title', 'Payment received',
          'body', format('%s was paid for %s.', v_amount, coalesce(v_ref, 'a booking'))
        )
      ),
      v_data
    );
  elsif new.status = 'failed' then
    v_label := 'Payment failed';
    perform public.emit_event(
      'payment:' || new.id::text || ':failed',
      'payment_failed',
      v_actor,
      new.booking_id,
      jsonb_build_object(
        'manager', jsonb_build_object(
          'title', v_label,
          'body', format('A %s payment failed for %s.', v_amount, coalesce(v_ref, 'a booking'))
        ),
        'admin', jsonb_build_object(
          'title', v_label,
          'body', format('A %s payment failed for %s.', v_amount, coalesce(v_ref, 'a booking'))
        )
      ),
      v_data
    );
  elsif new.status = 'refunded' then
    v_label := 'Payment refunded';
    perform public.emit_event(
      'payment:' || new.id::text || ':refunded',
      'payment_refunded',
      v_actor,
      new.booking_id,
      jsonb_build_object(
        'manager', jsonb_build_object(
          'title', v_label,
          'body', format('%s was refunded for %s.', v_amount, coalesce(v_ref, 'a booking'))
        ),
        'admin', jsonb_build_object(
          'title', v_label,
          'body', format('%s was refunded for %s.', v_amount, coalesce(v_ref, 'a booking'))
        )
      ),
      v_data
    );
  else
    v_label := 'Payment started';
    perform public.emit_event(
      'payment:' || new.id::text || ':' || new.status,
      'payment_pending',
      v_actor,
      new.booking_id,
      jsonb_build_object(
        'manager', jsonb_build_object(
          'title', v_label,
          'body', format('A %s payment is pending for %s.', v_amount, coalesce(v_ref, 'a booking'))
        ),
        'admin', jsonb_build_object(
          'title', v_label,
          'body', format('A %s payment is pending for %s.', v_amount, coalesce(v_ref, 'a booking'))
        )
      ),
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
