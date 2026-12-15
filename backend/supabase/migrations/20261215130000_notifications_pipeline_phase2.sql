-- Notifs & State — Phase 2 (event pipeline and push dispatch).
--
-- Owner decisions applied here:
--   1. Admin keeps the current volume: every booking status step still notifies
--      admins. Managers now get every progress step too (B6).
--   2. Quiet hours apply to manager, admin and customer relations for booking
--      events. Customer and technician booking events always deliver (D26).
--   3. Support-ticket notifications go to customer relations at once, with no
--      on-shift rule. Admins keep their current ticket notification.
--
-- What this migration adds:
--   * `events`, `event_recipients`, `push_deliveries` and `push_settings`.
--   * `notifications.actor_id` and `push_state`; `device_tokens.last_error` and
--     `disabled_at` for the receipt job.
--   * `event_recipients(type, booking, payload)` and `emit_event(...)`.
--   * Existing notification triggers now call `emit_event`; they no longer call
--     `queue_expo_push` directly. Chat (`notify_booking_message`) and support
--     messages (`notify_support_message`) are untouched.
--   * Technician coverage for reschedule, job edit, removal and cancel.
--   * A notification INSERT trigger asks the `push-dispatch` Edge Function to
--     send. A one-minute cron sweep retries pending rows.
--   * A 15-minute cron job calls the `push-receipts` Edge Function.

-- Columns --------------------------------------------------------------------

alter table public.notifications
  add column if not exists actor_id   uuid references public.profiles (id) on delete set null,
  add column if not exists push_state text not null default 'pending';

-- Rows that exist before the dispatcher must not be sent again.
update public.notifications
   set push_state = 'sent'
 where push_state = 'pending';

alter table public.device_tokens
  add column if not exists last_error  text,
  add column if not exists disabled_at timestamptz;

-- Tables ---------------------------------------------------------------------

create table if not exists public.events (
  id         uuid primary key default gen_random_uuid(),
  event_key  text not null unique,
  type       text not null,
  booking_id uuid references public.bookings (id) on delete set null,
  actor_id   uuid references public.profiles (id) on delete set null,
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.events enable row level security;

create table if not exists public.event_recipients (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  event_key  text not null,
  created_at timestamptz not null default now(),
  unique (user_id, event_key)
);

alter table public.event_recipients enable row level security;

create index if not exists event_recipients_event_idx
  on public.event_recipients (event_id);

create table if not exists public.push_deliveries (
  id              uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications (id) on delete cascade,
  device_token_id uuid references public.device_tokens (id) on delete set null,
  ticket_id       text,
  status          text not null default 'sent', -- sent | delivered | failed
  error           text,
  checked_at      timestamptz,
  created_at      timestamptz not null default now()
);

alter table public.push_deliveries enable row level security;

create index if not exists push_deliveries_pending_receipt_idx
  on public.push_deliveries (created_at)
  where status = 'sent' and checked_at is null;

create index if not exists push_deliveries_notification_idx
  on public.push_deliveries (notification_id);

-- One row: where the Edge Functions live. Written only by postgres/service role.
create table if not exists public.push_settings (
  id             boolean primary key default true check (id),
  enabled        boolean not null default true,
  function_url   text not null default '',
  receipts_url   text not null default '',
  webhook_secret text not null default '',
  updated_at     timestamptz not null default now()
);

alter table public.push_settings enable row level security;

insert into public.push_settings (id, enabled, function_url, receipts_url)
values (
  true,
  true,
  'https://qdnlclphbnsddnixqnkv.supabase.co/functions/v1/push-dispatch',
  'https://qdnlclphbnsddnixqnkv.supabase.co/functions/v1/push-receipts'
)
on conflict (id) do nothing;

-- Recipient resolution -------------------------------------------------------

/**
 * Who receives an event, by role or by assignment. The actor is removed later in
 * `emit_event`. `payload` carries the ids the helper needs for one-person
 * events (`technicianId`, `status`).
 */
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
       'assignment_assigned', 'quote_changed'
     )
  union
  -- Assigned technicians on job-wide events and cancellation
  select t.id, 'technician'
    from active_techs t
   where p_type in ('booking_rescheduled', 'booking_updated')
      or (p_type = 'booking_status_changed' and coalesce(p_payload ->> 'status', '') = 'cancelled')
  union
  -- One technician named in the payload (assignment / removal)
  select p.id, 'technician'
    from public.profiles p
   where p.id = nullif(p_payload ->> 'technicianId', '')::uuid
     and p.status = 'active'
     and p_type in ('assignment_assigned', 'assignment_removed')
  union
  -- Manager: every progress step and workflow event
  select s.id, 'manager'
    from staff s
   where s.role = 'manager'
     and p_type in (
       'booking_created', 'booking_status_changed', 'booking_rescheduled',
       'booking_updated', 'assignment_assigned', 'assignment_removed',
       'assignment_accepted', 'assignment_declined', 'quote_changed',
       'cash_handover', 'cleaner_request'
     )
  union
  -- Admin: current volume kept, plus declined jobs
  select s.id, 'admin'
    from staff s
   where s.role = 'admin'
     and p_type in (
       'booking_created', 'booking_status_changed', 'cash_handover',
       'support_ticket', 'cleaner_request', 'assignment_declined'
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

/**
 * Writes one notification row per recipient, deduplicated on
 * `(user_id, event_key)`, and records the event. Returns the number of rows
 * inserted. The actor never receives their own event.
 */
create or replace function public.emit_event(
  p_event_key text,
  p_type text,
  p_actor uuid,
  p_booking uuid,
  p_title_by_audience jsonb,
  p_payload jsonb default '{}'::jsonb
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
      'pending'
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

revoke all on function public.emit_event(text, text, uuid, uuid, jsonb, jsonb) from public;

-- Trigger: booking status changes (customer wording unchanged) ---------------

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

  perform public.emit_event(
    'booking:' || new.id::text || ':status:' || new.status::text || ':'
      || extract(epoch from clock_timestamp())::bigint::text,
    'booking_status_changed',
    public.my_profile_id(),
    new.id,
    jsonb_build_object(
      'customer', jsonb_build_object('title', v_title, 'body', v_body),
      'admin', jsonb_build_object('title', v_admin_title, 'body', v_admin_body),
      'manager', jsonb_build_object('title', v_admin_title, 'body', v_admin_body),
      'technician', jsonb_build_object(
        'title', 'Job cancelled',
        'body', format('%s was cancelled. Do not travel to the site.', coalesce(new.reference, 'A job'))
      ),
      'customer_relations', jsonb_build_object('title', v_admin_title, 'body', v_admin_body)
    ),
    jsonb_build_object(
      'type', 'booking',
      'route', v_route,
      'bookingId', new.id,
      'reference', new.reference,
      'status', new.status
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_booking_status_change() from public;

drop trigger if exists bookings_status_notify on public.bookings;
create trigger bookings_status_notify
  after update of status on public.bookings
  for each row execute function public.notify_booking_status_change();

-- Trigger: booking rescheduled / schedule edited ------------------------------

create or replace function public.notify_booking_rescheduled()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_when text;
  v_old text;
  v_suffix text;
  v_route text := '/jobs/' || new.id::text;
begin
  if new.status in ('completed', 'cancelled') then
    return new;
  end if;

  if new.scheduled_start is not distinct from old.scheduled_start
     and new.scheduled_end is not distinct from old.scheduled_end then
    return new;
  end if;

  if new.scheduled_start is null then
    return new;
  end if;

  v_when := to_char(new.scheduled_start at time zone 'Africa/Kampala', 'DD Mon HH24:MI');
  v_old := case
    when old.scheduled_start is not null
      then to_char(old.scheduled_start at time zone 'Africa/Kampala', 'DD Mon HH24:MI')
    else null
  end;
  v_suffix := v_when || case when v_old is not null then ' (was ' || v_old || ')' else '' end;

  perform public.emit_event(
    'booking:' || new.id::text || ':rescheduled:'
      || extract(epoch from clock_timestamp())::bigint::text,
    'booking_rescheduled',
    public.my_profile_id(),
    new.id,
    jsonb_build_object(
      'customer', jsonb_build_object(
        'title', 'Booking rescheduled',
        'body', format('%s is now %s.', coalesce(new.reference, 'Your booking'), v_suffix)
      ),
      'technician', jsonb_build_object(
        'title', 'Job rescheduled',
        'body', format('%s is now %s.', coalesce(new.reference, 'A job'), v_suffix)
      ),
      'manager', jsonb_build_object(
        'title', 'Booking rescheduled',
        'body', format(
          '%s%s is now %s.',
          coalesce(new.reference, 'Booking'),
          case when new.customer_name is not null and btrim(new.customer_name) <> '' then ' · ' || btrim(new.customer_name) else '' end,
          v_suffix
        )
      )
    ),
    jsonb_build_object(
      'type', 'booking',
      'route', v_route,
      'bookingId', new.id,
      'reference', new.reference,
      'status', new.status,
      'scheduledStart', new.scheduled_start
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_booking_rescheduled() from public;

drop trigger if exists bookings_notify_rescheduled on public.bookings;
create trigger bookings_notify_rescheduled
  after update of scheduled_start, scheduled_end on public.bookings
  for each row execute function public.notify_booking_rescheduled();

-- Trigger: booking items changed on an assigned job ---------------------------

create or replace function public.notify_booking_items_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking_id uuid := coalesce(new.booking_id, old.booking_id);
  v_booking public.bookings;
  v_route text;
begin
  select * into v_booking from public.bookings where id = v_booking_id;
  if v_booking.id is null or v_booking.status in ('completed', 'cancelled') then
    return coalesce(new, old);
  end if;

  -- A new booking has no crew yet: skip the creation inserts.
  if not exists (
    select 1
      from public.job_assignments ja
     where ja.booking_id = v_booking_id
       and ja.status not in ('removed', 'declined')
  ) then
    return coalesce(new, old);
  end if;

  v_route := '/jobs/' || v_booking_id::text;

  perform public.emit_event(
    'booking:' || v_booking_id::text || ':edited:'
      || extract(epoch from clock_timestamp())::bigint::text,
    'booking_updated',
    public.my_profile_id(),
    v_booking_id,
    jsonb_build_object(
      'customer', jsonb_build_object(
        'title', 'Job updated',
        'body', format('%s details were updated. Open the app to check the changes.', coalesce(v_booking.reference, 'Your booking'))
      ),
      'technician', jsonb_build_object(
        'title', 'Job updated',
        'body', format('%s details were updated. Check the job before you go.', coalesce(v_booking.reference, 'A job'))
      ),
      'manager', jsonb_build_object(
        'title', 'Job updated',
        'body', format('%s details were updated.', coalesce(v_booking.reference, 'Booking'))
      )
    ),
    jsonb_build_object(
      'type', 'booking',
      'route', v_route,
      'bookingId', v_booking.id,
      'reference', v_booking.reference,
      'status', v_booking.status
    )
  );

  return coalesce(new, old);
end;
$$;

revoke all on function public.notify_booking_items_changed() from public;

drop trigger if exists booking_items_notify_edit on public.booking_items;
create trigger booking_items_notify_edit
  after insert or update or delete on public.booking_items
  for each row execute function public.notify_booking_items_changed();

-- Trigger: new booking created -------------------------------------------------

create or replace function public.notify_booking_created_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_body text;
  v_text jsonb;
begin
  v_body := format(
    '%s%s%s.',
    coalesce(new.reference, 'New booking'),
    case when new.customer_name is not null and btrim(new.customer_name) <> '' then ' · ' || btrim(new.customer_name) else '' end,
    case when new.scheduled_start is not null then ' · ' || to_char(new.scheduled_start at time zone 'Africa/Kampala', 'DD Mon HH24:MI') else '' end
  );

  v_text := jsonb_build_object('title', 'New booking received', 'body', v_body);

  perform public.emit_event(
    'booking:' || new.id::text || ':created',
    'booking_created',
    public.my_profile_id(),
    new.id,
    jsonb_build_object(
      '*', v_text,
      'admin', v_text,
      'manager', v_text,
      'customer_relations', v_text
    ),
    jsonb_build_object(
      'type', 'booking',
      'route', '/jobs/' || new.id::text,
      'bookingId', new.id,
      'reference', new.reference,
      'status', new.status
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_booking_created_admin() from public;

drop trigger if exists bookings_notify_admin_insert on public.bookings;
create trigger bookings_notify_admin_insert
  after insert on public.bookings
  for each row execute function public.notify_booking_created_admin();

-- Trigger: cash handover recorded ---------------------------------------------

create or replace function public.notify_cash_handover_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_text jsonb;
begin
  select nullif(btrim(p.full_name), '') into v_name
  from public.profiles p
  where p.id = new.technician_id;

  v_text := jsonb_build_object(
    'title', 'Cash handover recorded',
    'body', format(
      '%s handed over UGX %s%s.',
      coalesce(v_name, 'A technician'),
      trim(to_char(new.amount, 'FM999,999,999')),
      case when new.note is not null and btrim(new.note) <> '' then ' · ' || btrim(new.note) else '' end
    )
  );

  perform public.emit_event(
    'cash_handover:' || new.id::text,
    'cash_handover',
    public.my_profile_id(),
    null,
    jsonb_build_object('admin', v_text, 'manager', v_text),
    jsonb_build_object('type', 'cash', 'route', '/cash', 'handoverId', new.id)
  );

  return new;
end;
$$;

revoke all on function public.notify_cash_handover_admin() from public;

drop trigger if exists cash_handovers_notify_admin on public.cash_handovers;
create trigger cash_handovers_notify_admin
  after insert on public.cash_handovers
  for each row execute function public.notify_cash_handover_admin();

-- Trigger: new support ticket -------------------------------------------------

create or replace function public.notify_support_ticket_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_text jsonb;
begin
  select nullif(btrim(p.full_name), '') into v_name
  from public.profiles p
  where p.id = new.customer_id;

  v_text := jsonb_build_object(
    'title', 'New support ticket',
    'body', format(
      '%s · %s%s.',
      coalesce(new.reference, 'Ticket'),
      coalesce(v_name, 'A customer'),
      case when new.subject is not null and btrim(new.subject) <> '' then ' · ' || btrim(new.subject) else '' end
    )
  );

  perform public.emit_event(
    'support_ticket:' || new.id::text,
    'support_ticket',
    public.my_profile_id(),
    new.booking_id,
    jsonb_build_object('admin', v_text, 'customer_relations', v_text),
    jsonb_build_object(
      'type', 'support_ticket',
      'route', '/notifications',
      'ticketId', new.id,
      'reference', new.reference
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_support_ticket_admin() from public;

drop trigger if exists support_tickets_notify_admin on public.support_tickets;
create trigger support_tickets_notify_admin
  after insert on public.support_tickets
  for each row execute function public.notify_support_ticket_admin();

-- Trigger: cleaner change request ---------------------------------------------

create or replace function public.notify_cleaner_change_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reference text;
  v_name text;
  v_text jsonb;
begin
  select b.reference, nullif(btrim(p.full_name), '')
    into v_reference, v_name
  from public.bookings b
  left join public.profiles p on p.id = new.customer_id
  where b.id = new.booking_id;

  v_text := jsonb_build_object(
    'title', 'Cleaner change requested',
    'body', format(
      '%s%s asks for %s on every visit.',
      coalesce(v_reference, 'Booking'),
      case when v_name is not null then ' · ' || v_name else '' end,
      coalesce(new.preferred_cleaner_name, 'another cleaner')
    )
  );

  perform public.emit_event(
    'cleaner_request:' || new.id::text,
    'cleaner_request',
    public.my_profile_id(),
    new.booking_id,
    jsonb_build_object('admin', v_text, 'manager', v_text),
    jsonb_build_object(
      'type', 'cleaner_request',
      'route', '/jobs/' || new.booking_id::text,
      'requestId', new.id,
      'bookingId', new.booking_id,
      'reference', v_reference
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_cleaner_change_request() from public;

drop trigger if exists cleaner_change_requests_notify on public.cleaner_change_requests;
create trigger cleaner_change_requests_notify
  after insert on public.cleaner_change_requests
  for each row execute function public.notify_cleaner_change_request();

-- Trigger: quote lifecycle ----------------------------------------------------

create or replace function public.notify_quote_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking_id uuid;
  v_customer_id uuid;
  v_reference text;
  v_amount_text text;
  v_title text;
  v_body text;
  v_manager_title text;
  v_manager_body text;
  v_event_key text;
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

  v_booking_id := new.booking_id;
  select b.customer_id, b.reference
    into v_customer_id, v_reference
    from public.bookings b
   where b.id = new.booking_id;

  v_customer_id := coalesce(new.requested_by, v_customer_id);

  if new.status = 'quoted' then
    v_amount_text := case
      when new.quoted_amount is null then 'A new quote'
      else 'UGX ' || to_char(new.quoted_amount, 'FM999,999,999,999')
    end;
    v_title := 'Your quote is ready';
    v_body := format(
      '%s for %s%s. Open the app to accept or decline.',
      v_amount_text,
      coalesce(v_reference, 'your booking'),
      case
        when new.expires_at is null then ''
        else ' — valid until '
          || to_char(new.expires_at at time zone 'Africa/Kampala', 'DD Mon HH24:MI')
      end
    );
    v_manager_title := 'Quote ready to send';
    v_manager_body := format(
      '%s for %s was quoted at %s.',
      coalesce(v_reference, 'Booking'),
      coalesce(v_reference, 'booking'),
      v_amount_text
    );
    v_event_key := 'quote:' || new.id::text || ':quoted:'
      || extract(epoch from coalesce(new.quoted_at, clock_timestamp()))::bigint::text;
  else
    v_title := 'Quote expired';
    v_body := format(
      'The quote for %s expired. Request a new one if you still need the work.',
      coalesce(v_reference, 'your booking')
    );
    v_manager_title := 'Quote expired';
    v_manager_body := format('The quote for %s expired.', coalesce(v_reference, 'Booking'));
    v_event_key := 'quote:' || new.id::text || ':expired';
  end if;

  perform public.emit_event(
    v_event_key,
    'quote_changed',
    public.my_profile_id(),
    v_booking_id,
    jsonb_build_object(
      'customer', jsonb_build_object('title', v_title, 'body', v_body),
      'manager', jsonb_build_object('title', v_manager_title, 'body', v_manager_body)
    ),
    jsonb_build_object(
      'type', 'quote',
      'route', '/jobs/' || v_booking_id::text,
      'quoteId', new.id,
      'bookingId', v_booking_id,
      'reference', v_reference
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_quote_change() from public;

drop trigger if exists quotes_notify_customer on public.quotes;
create trigger quotes_notify_customer
  after update on public.quotes
  for each row execute function public.notify_quote_change();

-- Trigger: assignment changes -------------------------------------------------

create or replace function public.notify_assignment_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking public.bookings;
  v_name text;
  v_tech_name text;
  v_customer text;
  v_services text;
  v_when text;
  v_route text;
  v_data jsonb;
  v_actor uuid := public.my_profile_id();
begin
  -- Responses from an assigned technician: accepted / declined.
  if tg_op = 'UPDATE' and old.status is distinct from new.status
     and old.status = 'assigned' and new.status in ('accepted', 'declined') then
    select * into v_booking from public.bookings where id = new.booking_id;
    if v_booking.id is null then
      return new;
    end if;

    select coalesce(nullif(btrim(tp.display_name), ''), nullif(btrim(p.full_name), ''), 'A technician')
      into v_tech_name
      from public.profiles p
      left join public.technician_profiles tp on tp.user_id = p.id
     where p.id = new.technician_id;

    v_route := '/jobs/' || v_booking.id::text;
    v_data := jsonb_build_object(
      'type', 'booking',
      'route', v_route,
      'bookingId', v_booking.id,
      'reference', v_booking.reference,
      'technicianId', new.technician_id
    );

    if new.status = 'accepted' then
      perform public.emit_event(
        'assignment:' || new.id::text || ':accepted:'
          || extract(epoch from clock_timestamp())::bigint::text,
        'assignment_accepted',
        v_actor,
        v_booking.id,
        jsonb_build_object(
          'manager', jsonb_build_object(
            'title', 'Technician accepted job',
            'body', format('%s accepted %s.', coalesce(v_tech_name, 'A technician'), coalesce(v_booking.reference, 'a job'))
          )
        ),
        v_data
      );
    else
      perform public.emit_event(
        'assignment:' || new.id::text || ':declined:'
          || extract(epoch from clock_timestamp())::bigint::text,
        'assignment_declined',
        v_actor,
        v_booking.id,
        jsonb_build_object(
          'manager', jsonb_build_object(
            'title', 'Technician declined job',
            'body', format('%s declined %s. Reassign the job.', coalesce(v_tech_name, 'A technician'), coalesce(v_booking.reference, 'a job'))
          ),
          'admin', jsonb_build_object(
            'title', 'Technician declined job',
            'body', format('%s declined %s. Reassign the job.', coalesce(v_tech_name, 'A technician'), coalesce(v_booking.reference, 'a job'))
          )
        ),
        v_data
      );
    end if;

    return new;
  end if;

  -- Removal from a job (the RPC marks the row `removed`).
  if tg_op = 'UPDATE' and old.status <> 'removed' and new.status = 'removed' then
    select * into v_booking from public.bookings where id = new.booking_id;
    if v_booking.id is null or v_booking.status in ('completed', 'cancelled') then
      return new;
    end if;

    select coalesce(nullif(btrim(tp.display_name), ''), nullif(btrim(p.full_name), ''), 'A technician')
      into v_tech_name
      from public.profiles p
      left join public.technician_profiles tp on tp.user_id = p.id
     where p.id = new.technician_id;

    v_route := '/jobs/' || v_booking.id::text;
    v_data := jsonb_build_object(
      'type', 'booking',
      'route', v_route,
      'bookingId', v_booking.id,
      'reference', v_booking.reference,
      'technicianId', new.technician_id
    );

    perform public.emit_event(
      'assignment:' || new.id::text || ':removed:'
        || extract(epoch from clock_timestamp())::bigint::text,
      'assignment_removed',
      v_actor,
      v_booking.id,
      jsonb_build_object(
        'technician', jsonb_build_object(
          'title', 'Removed from job',
          'body', format('You are no longer assigned to %s.', coalesce(v_booking.reference, 'a job'))
        ),
        'manager', jsonb_build_object(
          'title', 'Technician removed',
          'body', format('%s was removed from %s.', coalesce(v_tech_name, 'A technician'), coalesce(v_booking.reference, 'a booking'))
        )
      ),
      v_data
    );

    return new;
  end if;

  -- A new commitment: fresh row, or someone removed/declined coming back.
  if new.status not in ('assigned', 'accepted') then
    return new;
  end if;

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

  select coalesce(nullif(btrim(p0.full_name), ''), 'A technician')
    into v_tech_name
    from public.profiles p0
   where p0.id = new.technician_id;

  v_when := to_char(v_booking.scheduled_start at time zone 'Africa/Kampala', 'DD Mon HH24:MI');
  v_route := '/jobs/' || v_booking.id::text;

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

  perform public.emit_event(
    'assignment:' || new.id::text || ':assigned:'
      || extract(epoch from clock_timestamp())::bigint::text,
    'assignment_assigned',
    v_actor,
    v_booking.id,
    jsonb_build_object(
      'customer', jsonb_build_object(
        'title', 'Your cleaner is assigned',
        'body', format(
          '%s will handle %s on %s.',
          coalesce(v_name, 'A Gabfix cleaner'),
          coalesce(v_booking.reference, 'your booking'),
          v_when
        )
      ),
      'technician', jsonb_build_object(
        'title', 'New job assigned',
        'body', format(
          '%s %s on %s%s.',
          coalesce(nullif(v_services, ''), 'A Gabfix job'),
          coalesce(v_booking.reference, ''),
          v_when,
          case when v_customer is not null then ' for ' || v_customer else '' end
        )
      ),
      'manager', jsonb_build_object(
        'title', 'Technician assigned',
        'body', format(
          '%s is assigned to %s on %s.',
          coalesce(v_tech_name, 'A technician'),
          coalesce(v_booking.reference, 'a booking'),
          v_when
        )
      )
    ),
    v_data || jsonb_build_object('technicianId', new.technician_id)
  );

  return new;
end;
$$;

revoke all on function public.notify_assignment_change() from public;

drop trigger if exists job_assignments_notify_customer on public.job_assignments;
create trigger job_assignments_notify_customer
  after insert or update of status on public.job_assignments
  for each row execute function public.notify_assignment_change();

-- Push dispatch requests ------------------------------------------------------

/**
 * Best-effort request to the `push-dispatch` Edge Function. A failed request is
 * ignored: the notification row stays `pending` and the cron sweep retries it.
 */
create or replace function public.request_push_dispatch()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_secret text;
  v_enabled boolean;
begin
  if new.push_state <> 'pending' then
    return new;
  end if;

  select function_url, webhook_secret, enabled
    into v_url, v_secret, v_enabled
  from public.push_settings
  where id = true;

  if not coalesce(v_enabled, false) or coalesce(btrim(v_url), '') = '' then
    return new;
  end if;

  begin
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('notification_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json')
        || case
             when coalesce(btrim(v_secret), '') <> ''
               then jsonb_build_object('x-push-secret', v_secret)
             else '{}'::jsonb
           end,
      timeout_milliseconds := 5000
    );
  exception when others then
    null;
  end;

  return new;
end;
$$;

revoke all on function public.request_push_dispatch() from public;

drop trigger if exists notifications_push_dispatch on public.notifications;
create trigger notifications_push_dispatch
  after insert on public.notifications
  for each row execute function public.request_push_dispatch();

-- Cron sweeps -----------------------------------------------------------------

create or replace function public.dispatch_pending_pushes()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_secret text;
  v_enabled boolean;
begin
  select function_url, webhook_secret, enabled
    into v_url, v_secret, v_enabled
  from public.push_settings
  where id = true;

  if not coalesce(v_enabled, false) or coalesce(btrim(v_url), '') = '' then
    return;
  end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('pending', true),
    headers := jsonb_build_object('Content-Type', 'application/json')
      || case
           when coalesce(btrim(v_secret), '') <> ''
             then jsonb_build_object('x-push-secret', v_secret)
           else '{}'::jsonb
         end,
    timeout_milliseconds := 5000
  );
exception when others then
  null;
end;
$$;

revoke all on function public.dispatch_pending_pushes() from public;

create or replace function public.request_push_receipts()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_secret text;
  v_enabled boolean;
begin
  select receipts_url, webhook_secret, enabled
    into v_url, v_secret, v_enabled
  from public.push_settings
  where id = true;

  if not coalesce(v_enabled, false) or coalesce(btrim(v_url), '') = '' then
    return;
  end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('receipts', true),
    headers := jsonb_build_object('Content-Type', 'application/json')
      || case
           when coalesce(btrim(v_secret), '') <> ''
             then jsonb_build_object('x-push-secret', v_secret)
           else '{}'::jsonb
         end,
    timeout_milliseconds := 5000
  );
exception when others then
  null;
end;
$$;

revoke all on function public.request_push_receipts() from public;

do $outer$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid)
      from cron.job
     where jobname in ('dispatch-pending-pushes', 'push-receipts');

    perform cron.schedule(
      'dispatch-pending-pushes',
      '* * * * *',
      $job$select public.dispatch_pending_pushes();$job$
    );

    perform cron.schedule(
      'push-receipts',
      '*/15 * * * *',
      $job$select public.request_push_receipts();$job$
    );
  end if;
end
$outer$;
