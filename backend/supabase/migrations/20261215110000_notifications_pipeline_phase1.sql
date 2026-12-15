-- Notifs & State — Phase 1 (notification correctness).
--
-- 1. `notifications` gains `data` (deep-link payload shared by the in-app list
--    and the push tap handler), `category` (booking | cash | inspection |
--    support | system | promo) and `event_key` (for the Phase 2 dedupe index).
-- 2. Existing triggers start filling `data` with `{ type, route, ...ids }` so a
--    tapped alert can navigate and the Alerts list can read the durable row.
-- 3. `unregister_device_token` lets sign-out remove this handset from the old
--    account so a second account on the same phone does not inherit pushes.

alter table public.notifications
  add column if not exists data      jsonb not null default '{}'::jsonb,
  add column if not exists category  text  not null default 'booking',
  add column if not exists event_key text;

-- One row per event per recipient (used from Phase 2 onward; harmless now).
create unique index if not exists notifications_user_event_uidx
  on public.notifications (user_id, event_key)
  where event_key is not null;

create index if not exists notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where read_at is null;

-- Backfill the category of existing rows from their type.
update public.notifications
   set category = case type
     when 'cash' then 'cash'
     when 'inspection' then 'inspection'
     when 'support' then 'support'
     when 'system' then 'system'
     when 'promo' then 'promo'
     else 'booking'
   end
 where category = 'booking';

-- Device token removal on sign-out ------------------------------------------

create or replace function public.unregister_device_token(p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.my_profile_id();
  v_token text := btrim(coalesce(p_token, ''));
begin
  if v_me is null or v_token = '' then
    return;
  end if;

  delete from public.device_tokens
   where user_id = v_me
     and expo_push_token = v_token;
end;
$$;

revoke all on function public.unregister_device_token(text) from public;
grant execute on function public.unregister_device_token(text) to authenticated;

-- Admin fan-out now stores the same payload the push carries -----------------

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
  v_category text;
begin
  v_category := case p_type
    when 'cash' then 'cash'
    when 'inspection' then 'inspection'
    when 'support' then 'support'
    when 'system' then 'system'
    when 'promo' then 'promo'
    else 'booking'
  end;

  for r in
    select id
    from public.profiles
    where role = 'admin'
      and status = 'active'
      and (p_exclude_profile_id is null or id <> p_exclude_profile_id)
  loop
    insert into public.notifications (user_id, title, body, type, category, data)
    values (r.id, p_title, p_body, p_type, v_category, coalesce(p_data, '{}'::jsonb));

    perform public.queue_expo_push(r.id, p_title, p_body, p_data);
  end loop;
end;
$$;

revoke all on function public.notify_admins(text, text, text, jsonb, uuid) from public;

-- Booking status changes (wording unchanged from 20261213110000) --------------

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
  v_route text := '/jobs/' || new.id::text;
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
    when 'on_the_way' then 'Your technician is on the way'
    when 'in_progress' then 'Your job has started'
    when 'completed' then 'Your job is complete'
    else 'Booking cancelled'
  end;

  v_body := format(
    '%s · %s',
    coalesce(new.reference, 'Your Gabfix booking'),
    case new.status
      when 'on_the_way' then 'Track the journey from your booking.'
      when 'in_progress' then 'The team has started the job.'
      when 'completed' then 'Rate your technician from the booking.'
      when 'cancelled' then 'Tap to see the details.'
      when 'confirmed' then 'Your slot is locked in.'
      else 'Your booking has been updated.'
    end
  );

  insert into public.notifications (user_id, title, body, type, category, data)
  values (
    new.customer_id,
    v_title,
    v_body,
    'booking',
    'booking',
    jsonb_build_object(
      'type', 'booking',
      'route', v_route,
      'bookingId', new.id,
      'reference', new.reference,
      'status', new.status
    )
  );

  perform public.queue_expo_push(
    new.customer_id,
    v_title,
    v_body,
    jsonb_build_object(
      'type', 'booking',
      'route', v_route,
      'bookingId', new.id,
      'reference', new.reference,
      'status', new.status
    )
  );

  v_admin_title := case new.status
    when 'confirmed' then 'Booking confirmed'
    when 'scheduled' then 'Booking scheduled'
    when 'on_the_way' then 'Technician on the way'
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
      'route', v_route,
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

-- New booking created: notify admins ------------------------------------------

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
      'route', '/jobs/' || new.id::text,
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

-- Cash handover recorded: notify admins ---------------------------------------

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
    jsonb_build_object('type', 'cash', 'route', '/cash', 'handoverId', new.id),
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

-- New support ticket: notify admins -------------------------------------------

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
    jsonb_build_object(
      'type', 'support_ticket',
      'route', '/notifications',
      'ticketId', new.id,
      'reference', new.reference
    ),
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

-- Cleaner change request: notify admins ---------------------------------------

create or replace function public.notify_cleaner_change_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reference text;
  v_name text;
begin
  select b.reference, nullif(btrim(p.full_name), '')
    into v_reference, v_name
  from public.bookings b
  left join public.profiles p on p.id = new.customer_id
  where b.id = new.booking_id;

  perform public.notify_admins(
    'Cleaner change requested',
    format(
      '%s%s asks for %s on every visit.',
      coalesce(v_reference, 'Booking'),
      case when v_name is not null then ' · ' || v_name else '' end,
      coalesce(new.preferred_cleaner_name, 'another cleaner')
    ),
    'booking',
    jsonb_build_object(
      'type', 'cleaner_request',
      'route', '/jobs/' || new.booking_id::text,
      'requestId', new.id,
      'bookingId', new.booking_id,
      'reference', v_reference
    ),
    new.customer_id
  );

  return new;
end;
$$;

revoke all on function public.notify_cleaner_change_request() from public;

drop trigger if exists cleaner_change_requests_notify on public.cleaner_change_requests;
create trigger cleaner_change_requests_notify
  after insert on public.cleaner_change_requests
  for each row execute function public.notify_cleaner_change_request();

-- Quote lifecycle: customer gets data with a job route ------------------------

create or replace function public.notify_quote_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  customer_id uuid;
  reference text;
  amount_text text;
  title text;
  body text;
  v_data jsonb;
begin
  -- Re-sending a quote keeps status `quoted` but refreshes `quoted_at`, so both
  -- a status change and a new price count as "the desk sent you something".
  if new.status = 'quoted' then
    if old.status = 'quoted' and new.quoted_at is not distinct from old.quoted_at then
      return new;
    end if;
  elsif new.status <> 'expired' or old.status = 'expired' then
    return new;
  end if;

  select b.customer_id, b.reference
    into customer_id, reference
    from public.bookings b
   where b.id = new.booking_id;

  customer_id := coalesce(new.requested_by, customer_id);
  if customer_id is null then
    return new;
  end if;

  if new.status = 'quoted' then
    amount_text := case
      when new.quoted_amount is null then 'A new quote'
      else 'UGX ' || to_char(new.quoted_amount, 'FM999,999,999,999')
    end;
    title := 'Your quote is ready';
    body := format(
      '%s for %s%s. Open the app to accept or decline.',
      amount_text,
      coalesce(reference, 'your booking'),
      case
        when new.expires_at is null then ''
        else ' — valid until '
          || to_char(new.expires_at at time zone 'Africa/Kampala', 'DD Mon HH24:MI')
      end
    );
  else
    title := 'Quote expired';
    body := format(
      'The quote for %s expired. Request a new one if you still need the work.',
      coalesce(reference, 'your booking')
    );
  end if;

  v_data := jsonb_build_object(
    'type', 'quote',
    'route', '/jobs/' || new.booking_id::text,
    'quoteId', new.id,
    'bookingId', new.booking_id,
    'reference', reference
  );

  insert into public.notifications (user_id, title, body, type, category, data)
  values (customer_id, title, body, 'quote', 'booking', v_data);

  perform public.queue_expo_push(customer_id, title, body, v_data);

  return new;
end;
$$;

-- Technician assignment: in-app rows carry data with the job route ------------

create or replace function public.notify_assignment_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking public.bookings;
  v_name text;
  v_customer text;
  v_services text;
  v_when text;
  v_route text;
  v_data jsonb;
begin
  if new.status not in ('assigned', 'accepted') then
    return new;
  end if;

  -- Only a new commitment counts: a fresh row, or someone removed/declined coming back.
  if tg_op = 'UPDATE' and old.status not in ('removed', 'declined') then
    return new;
  end if;

  select * into v_booking from public.bookings where id = new.booking_id;
  if v_booking.id is null or v_booking.status in ('completed', 'cancelled') then
    return new;
  end if;

  select nullif(btrim(tp.display_name), '') into v_name
  from public.technician_profiles tp
  where tp.user_id = new.technician_id;

  v_when := to_char(v_booking.scheduled_start at time zone 'Africa/Kampala', 'DD Mon HH24:MI');
  v_route := '/jobs/' || v_booking.id::text;

  -- Customer side.
  v_data := jsonb_build_object(
    'type', 'booking',
    'route', v_route,
    'bookingId', v_booking.id,
    'reference', v_booking.reference,
    'technicianId', new.technician_id
  );

  insert into public.notifications (user_id, title, body, type, category, data)
  values (
    v_booking.customer_id,
    'Your cleaner is assigned',
    format(
      '%s will handle %s on %s.',
      coalesce(v_name, 'A Gabfix cleaner'),
      coalesce(v_booking.reference, 'your booking'),
      v_when
    ),
    'booking',
    'booking',
    v_data
  );

  perform public.queue_expo_push(
    v_booking.customer_id,
    'Your cleaner is assigned',
    format(
      '%s will handle %s on %s.',
      coalesce(v_name, 'A Gabfix cleaner'),
      coalesce(v_booking.reference, 'your booking'),
      v_when
    ),
    v_data
  );

  -- Technician side. `job_assignments.technician_id` is the profile id.
  select nullif(btrim(coalesce(v_booking.customer_name, p.full_name)), '')
    into v_customer
  from public.profiles p
  where p.id = v_booking.customer_id;

  select string_agg(distinct s.name, ', ' order by s.name)
    into v_services
  from public.booking_items bi
  join public.services s on s.id = bi.service_id
  where bi.booking_id = v_booking.id;

  v_data := jsonb_build_object(
    'type', 'booking',
    'route', v_route,
    'bookingId', v_booking.id,
    'reference', v_booking.reference
  );

  insert into public.notifications (user_id, title, body, type, category, data)
  values (
    new.technician_id,
    'New job assigned',
    format(
      '%s %s on %s%s.',
      coalesce(nullif(v_services, ''), 'A Gabfix job'),
      coalesce(v_booking.reference, ''),
      v_when,
      case when v_customer is not null then ' for ' || v_customer else '' end
    ),
    'booking',
    'booking',
    v_data
  );

  perform public.queue_expo_push(
    new.technician_id,
    'New job assigned',
    format(
      '%s %s on %s%s.',
      coalesce(nullif(v_services, ''), 'A Gabfix job'),
      coalesce(v_booking.reference, ''),
      v_when,
      case when v_customer is not null then ' for ' || v_customer else '' end
    ),
    v_data
  );

  return new;
end;
$$;

revoke all on function public.notify_assignment_change() from public;

drop trigger if exists job_assignments_notify_customer on public.job_assignments;
create trigger job_assignments_notify_customer
  after insert or update of status on public.job_assignments
  for each row execute function public.notify_assignment_change();
