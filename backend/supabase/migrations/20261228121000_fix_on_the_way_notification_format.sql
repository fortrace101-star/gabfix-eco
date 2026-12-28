-- Format the "technician on the way" desk notification as
-- "Technician name -> [Job ID (Customer name)]".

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
  v_person text;
  v_tech_name text;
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

  -- For "on the way" the desk needs to know which technician is travelling.
  if new.status = 'on_the_way' then
    select tp.display_name into v_tech_name
    from public.job_assignments ja
    join public.technician_profiles tp on tp.user_id = ja.technician_id
    where ja.booking_id = new.id
      and ja.crew_role = 'lead'
      and ja.status <> 'removed'
    order by ja.created_at desc nulls last
    limit 1;
    v_person := v_tech_name;
  else
    v_person := new.customer_name;
  end if;

  if new.status = 'on_the_way' then
    v_admin_body := format(
      '%s -> [%s (%s)]',
      coalesce(v_tech_name, 'Technician'),
      coalesce(new.reference, 'Booking'),
      coalesce(new.customer_name, 'Customer')
    );
  else
    v_admin_body := format(
      '%s%s is now %s.',
      coalesce(new.reference, 'Booking'),
      case when v_person is not null and btrim(v_person) <> '' then ' · ' || btrim(v_person) else '' end,
      replace(new.status::text, '_', ' ')
    );
  end if;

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
