-- 1. Add-on items (free, or only bookable with another item) must not set the
--    "from UGX ..." price of a service.
alter table public.service_options add column if not exists is_addon boolean not null default false;

create or replace function public.sync_service_price_from_options()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_service uuid;
begin
  foreach v_service in array array[
    (case when tg_op in ('INSERT','UPDATE') then new.service_id end),
    (case when tg_op in ('UPDATE','DELETE') then old.service_id end)
  ] loop
    if v_service is null then continue; end if;
    update public.services s
       set price = (select min(o.price) from public.service_options o
                     where o.service_id = v_service and o.active and not o.is_addon and o.price > 0)
     where s.id = v_service and s.pricing_type = 'fixed'
       and exists (select 1 from public.service_options o
                    where o.service_id = v_service and o.active
                       and not o.is_addon and o.price > 0);
  end loop;
  return coalesce(new, old);
end $$;

-- 2. The desk adds extra hours after a job. The booking total goes up, so the
--    customer sees a balance they can pay in the app.
create or replace function public.add_extra_hours(p_booking uuid, p_hours int)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_booking public.bookings;
  v_service uuid;
  v_quantity int;
  v_total numeric;
begin
  if not public.is_desk() then
    raise exception 'only the desk can add extra hours' using errcode = '42501';
  end if;
  if p_hours is null or p_hours < 1 or p_hours > 12 then
    raise exception 'extra hours must be 1 to 12' using errcode = '22023';
  end if;
  select * into v_booking from public.bookings where id = p_booking for update;
  if v_booking.id is null or v_booking.status not in ('in_progress','completed') then
    raise exception 'extra hours apply to a job in progress or completed' using errcode = '23514';
  end if;
  -- Only services whose current form offers technicians bill extra hours.
  select bi.service_id into v_service
    from public.booking_items bi
    join public.service_form_definitions f on f.service_id = bi.service_id and f.is_current
   where bi.booking_id = p_booking
     and (f.schema #>> '{booking,details,technicians,enabled}') = 'true'
   limit 1;
  if v_service is null then
    raise exception 'this service does not bill extra hours' using errcode = '23514';
  end if;

  v_quantity := p_hours * v_booking.technicians_needed;
  insert into public.booking_items (booking_id, service_id, option_name, quantity, price)
  values (p_booking, v_service, 'Extra hour', v_quantity, 50000);
  update public.bookings set total_price = total_price + v_quantity * 50000
   where id = p_booking returning total_price into v_total;
  return v_total;
end $$;

revoke all on function public.add_extra_hours(uuid, int) from public;
grant execute on function public.add_extra_hours(uuid, int) to authenticated;