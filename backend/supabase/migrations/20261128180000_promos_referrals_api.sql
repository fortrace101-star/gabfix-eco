-- K1: API entry points for promos and referrals.
-- Service role calls: promo_apply, referral_assign_code, referral_claim, referral_credits_balance.
-- Public read:  GET /promos

create or replace function public.promo_apply(p_code text, p_booking_id uuid, p_customer uuid, p_service_slug text)
returns table (valid boolean, code text, title text, discount numeric(10,2), reason text)
language plpgsql security definer set search_path = public as $$
declare
  spec public.promo_codes%rowtype;
  used int;
  mine int;
  discount numeric(10,2);
  subtotal numeric := (select total_price from public.bookings where id = p_booking_id);
begin
  if subtotal is null or subtotal <= 0 then
    return query select false, null, null, 0::numeric(10,2), 'promo_no_booking';
  end if;

  select * into spec from public.promo_codes where code = upper(trim(p_code));
  if not found then
    return query select false, null, null, 0::numeric(10,2), 'promo_invalid';
  end if;

  if not spec.active then
    return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_paused';
  end if;

  if spec.starts_at > now() then
    return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_not_started';
  end if;

  if spec.expires_at is not null and spec.expires_at < now() then
    return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_expired';
  end if;

  if spec.service_slug is not null and spec.service_slug <> p_service_slug then
    return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_wrong_service';
  end if;

  if spec.first_booking_only then
    if exists (select 1 from public.bookings where customer_id = p_customer and status in ('requested','confirmed','paid','completed')) then
      return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_first_booking_only';
    end if;
  end if;

  if spec.max_redemptions is not null then
    select count(*) into used from public.promo_redemptions pr join public.promo_codes p on pr.promo_id = p.id where p.code = spec.code;
    if used >= spec.max_redemptions then
      return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_redeemed_out';
    end if;
  end if;

  if spec.per_customer_limit > 0 then
    select count(*) into mine from public.promo_redemptions pr join public.promo_codes p on pr.promo_id = p.id
      join public.bookings b on pr.booking_id = b.id
      where p.code = spec.code and b.customer_id = p_customer;
    if mine >= spec.per_customer_limit then
      return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_per_customer';
    end if;
  end if;

  if spec.kind = 'percent' then
    discount := least(round(subtotal * spec.value / 100), subtotal);
  else
    discount := least(spec.value, subtotal);
  end if;

  if discount < 0.01 then
    return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_too_small';
  end if;

  insert into public.promo_redemptions (promo_id, booking_id, customer_id, amount_discounted)
  select spec.id, p_booking_id, p_customer, discount
  on conflict (booking_id) do update set amount_discounted = excluded.amount_discounted;

  update public.bookings set promo_code = upper(trim(p_code)), promo_discount = discount
  where id = p_booking_id;

  return query select true, spec.code, spec.title, discount, 'ok';
end;
$$;

create or replace function public.referral_credits_available(p_profile_id uuid)
returns numeric(10,2) language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0)::numeric(10,2) from public.referral_credits where profile_id = p_profile_id;
$$;

create or replace function public.referral_redeem(p_code text, p_customer uuid)
returns table (found boolean, referral_id uuid, stage public.referral_status, message text)
language plpgsql security definer set search_path = public as $$
begin
  return query select * from public.referral_claim(p_code, p_customer);
end;
$$;
