-- ERP redesign Phase 0: a quote accepted by staff (for example by phone) confirms
-- the booking in the database, whoever recorded the answer. The customer app
-- already does this in POST /quotes/:id/respond.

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
