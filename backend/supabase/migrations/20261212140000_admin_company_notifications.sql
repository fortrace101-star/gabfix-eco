-- Company-wide notifications for admin accounts.
-- Technicians keep job-specific alerts. Admins also receive company events so
-- they can follow jobs, cash, and support without being assigned as crew.

create or replace function public.notify_admins(
  p_title text,
  p_body text,
  p_type text,
  p_data jsonb default '{}'::jsonb,
  p_exclude_profile_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
begin
  for r in
    select id
    from public.profiles
    where role = 'admin'
      and status = 'active'
      and (p_exclude_profile_id is null or id <> p_exclude_profile_id)
  loop
    insert into public.notifications (user_id, title, body, type)
    values (r.id, p_title, p_body, p_type);

    perform public.queue_expo_push(r.id, p_title, p_body, p_data);
  end loop;
end;
$$;

revoke all on function public.notify_admins(text, text, text, jsonb, uuid) from public;

-- Booking status changes: keep the customer notification, also notify admins.
create or replace function public.notify_booking_status_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_title text;
  v_body text;
  v_admin_title text;
  v_admin_body text;
begin
  if new.status = old.status then
    return new;
  end if;

  if new.status not in ('confirmed', 'scheduled', 'on_the_way', 'in_progress', 'completed', 'cancelled') then
    return new;
  end if;

  v_title := case new.status
    when 'confirmed' then 'Booking confirmed'
    when 'scheduled' then 'Booking scheduled'
    when 'on_the_way' then 'Your cleaner is on the way'
    when 'in_progress' then 'Your clean has started'
    when 'completed' then 'Your clean is complete'
    else 'Booking cancelled'
  end;

  v_body := format(
    '%s · %s',
    coalesce(new.reference, 'Your Gabfix booking'),
    case new.status
      when 'on_the_way' then 'Track the journey from your booking.'
      when 'in_progress' then 'The team has started the job.'
      when 'completed' then 'Rate your cleaner from the booking.'
      when 'cancelled' then 'Tap to see the details.'
      when 'confirmed' then 'Your slot is locked in.'
      else 'Your booking has been updated.'
    end
  );

  insert into public.notifications (user_id, title, body, type)
  values (new.customer_id, v_title, v_body, 'booking');

  perform public.queue_expo_push(
    new.customer_id,
    v_title,
    v_body,
    jsonb_build_object(
      'type', 'booking',
      'bookingId', new.id,
      'reference', new.reference,
      'status', new.status
    )
  );

  v_admin_title := case new.status
    when 'confirmed' then 'Booking confirmed'
    when 'scheduled' then 'Booking scheduled'
    when 'on_the_way' then 'Cleaner on the way'
    when 'in_progress' then 'Job started'
    when 'completed' then 'Job completed'
    else 'Booking cancelled'
  end;

  v_admin_body := format(
    '%s%s is now %s.',
    coalesce(new.reference, 'Booking'),
    case when new.customer_name is not null and btrim(new.customer_name) <> '' then ' · ' || btrim(new.customer_name) else '' end,
    replace(new.status::text, '_', ' ')
  );

  perform public.notify_admins(
    v_admin_title,
    v_admin_body,
    'booking',
    jsonb_build_object(
      'type', 'booking',
      'bookingId', new.id,
      'reference', new.reference,
      'status', new.status
    ),
    null
  );

  return new;
end;
$$;

revoke all on function public.notify_booking_status_change() from public;

drop trigger if exists bookings_status_notify on public.bookings;
create trigger bookings_status_notify
  after update of status on public.bookings
  for each row execute function public.notify_booking_status_change();

-- New booking created: notify admins.
create or replace function public.notify_booking_created_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_body text;
begin
  v_body := format(
    '%s%s%s.',
    coalesce(new.reference, 'New booking'),
    case when new.customer_name is not null and btrim(new.customer_name) <> '' then ' · ' || btrim(new.customer_name) else '' end,
    case when new.scheduled_start is not null then ' · ' || to_char(new.scheduled_start at time zone 'Africa/Kampala', 'DD Mon HH24:MI') else '' end
  );

  perform public.notify_admins(
    'New booking received',
    v_body,
    'booking',
    jsonb_build_object(
      'type', 'booking',
      'bookingId', new.id,
      'reference', new.reference,
      'status', new.status
    ),
    new.customer_id
  );

  return new;
end;
$$;

revoke all on function public.notify_booking_created_admin() from public;

drop trigger if exists bookings_notify_admin_insert on public.bookings;
create trigger bookings_notify_admin_insert
  after insert on public.bookings
  for each row execute function public.notify_booking_created_admin();

-- Cash handover recorded: notify admins so the desk can confirm it.
create or replace function public.notify_cash_handover_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
begin
  select nullif(btrim(p.full_name), '') into v_name
  from public.profiles p
  where p.id = new.technician_id;

  perform public.notify_admins(
    'Cash handover recorded',
    format(
      '%s handed over UGX %s%s.',
      coalesce(v_name, 'A technician'),
      trim(to_char(new.amount, 'FM999,999,999')),
      case when new.note is not null and btrim(new.note) <> '' then ' · ' || btrim(new.note) else '' end
    ),
    'cash',
    jsonb_build_object('type', 'cash', 'handoverId', new.id),
    new.technician_id
  );

  return new;
end;
$$;

revoke all on function public.notify_cash_handover_admin() from public;

drop trigger if exists cash_handovers_notify_admin on public.cash_handovers;
create trigger cash_handovers_notify_admin
  after insert on public.cash_handovers
  for each row execute function public.notify_cash_handover_admin();

-- New support ticket: notify admins.
create or replace function public.notify_support_ticket_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
begin
  select nullif(btrim(p.full_name), '') into v_name
  from public.profiles p
  where p.id = new.customer_id;

  perform public.notify_admins(
    'New support ticket',
    format(
      '%s · %s%s.',
      coalesce(new.reference, 'Ticket'),
      coalesce(v_name, 'A customer'),
      case when new.subject is not null and btrim(new.subject) <> '' then ' · ' || btrim(new.subject) else '' end
    ),
    'support',
    jsonb_build_object('type', 'support_ticket', 'ticketId', new.id, 'reference', new.reference),
    new.customer_id
  );

  return new;
end;
$$;

revoke all on function public.notify_support_ticket_admin() from public;

drop trigger if exists support_tickets_notify_admin on public.support_tickets;
create trigger support_tickets_notify_admin
  after insert on public.support_tickets
  for each row execute function public.notify_support_ticket_admin();
