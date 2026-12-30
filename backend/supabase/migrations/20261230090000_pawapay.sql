-- One open PawaPay prompt per booking.
create unique index if not exists payment_intents_one_open_pawapay_idx
  on public.payment_intents (booking_id)
  where status = 'pending' and provider = 'pawapay';

-- Same as before, but never cancels while an attempt is still pending.
create or replace function public.bookings_expire_unpaid()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
begin
  with expired as (
    select b.id
      from public.bookings b
     where b.status in ('requested', 'awaiting_confirmation', 'confirmed', 'scheduled')
       and b.created_at < now() - interval '30 minutes'
       and not exists (
         select 1 from public.payments p
          where p.booking_id = b.id and p.status = 'paid')
       and not exists (
         select 1 from public.payment_intents i
          where i.booking_id = b.id and i.status = 'pending')
       and exists (
         select 1 from public.payment_intents i
          where i.booking_id = b.id and i.status = 'failed'
            and i.created_at < now() - interval '30 minutes')
  )
  select coalesce(array_agg(id), '{}') into v_ids from expired;

  if array_length(v_ids, 1) is null then
    return 0;
  end if;

  update public.bookings
     set status = 'cancelled', cancel_reason = 'Payment not completed', updated_at = now()
   where id = any (v_ids);

  insert into public.booking_status_history (booking_id, from_status, to_status, note)
  select id, 'confirmed'::public.booking_status, 'cancelled'::public.booking_status,
         'Payment not completed within 30 minutes'
    from unnest(v_ids) as id;

  return array_length(v_ids, 1);
end;
$$;
