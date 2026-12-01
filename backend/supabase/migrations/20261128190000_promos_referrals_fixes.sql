-- K1 follow-up: make referral codes actually redeemable.
--
-- `referrals.code` was unique from the phase-2 schema, so a customer's shared
-- code could only ever have one invite row. A code belongs to the referrer and
-- is reused for each friend, so uniqueness moves to (referrer_id, invitee_id).
-- The completion trigger also upserts on (profile_id, referral_id); that needs a
-- matching unique index or every referred first booking would fail.

-- `promo_apply` records the code and discount on the booking. The phase-2
-- bookings table has neither column, so add them before the function recreate.
alter table public.bookings
  add column if not exists promo_code text,
  add column if not exists promo_discount numeric(10,2) not null default 0;

alter table public.referrals drop constraint if exists referrals_code_key;

create unique index if not exists referrals_referrer_invitee_idx
  on public.referrals (referrer_id, invitee_id)
  where invitee_id is not null;

create unique index if not exists referral_credits_profile_referral_idx
  on public.referral_credits (profile_id, referral_id);

-- New profiles get a stable share code at insert time. The phase-2 trigger only
-- writes auth_user_id/full_name/phone, so without this a fresh registration would
-- have no code to share (and would fail where the column is not null).
create or replace function public.profile_referral_code_default()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.referral_code is null then
    new.referral_code := 'GABFIX' || upper(right(regexp_replace(coalesce(new.phone, new.id::text), '[^a-z0-9]', '', 'gi'), 4));
    if exists (select 1 from public.profiles where referral_code = new.referral_code) then
      new.referral_code := 'GABFIX' || upper(substr(md5(new.id::text), 1, 4));
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_referral_code_default on public.profiles;
create trigger profiles_referral_code_default
  before insert on public.profiles
  for each row execute function public.profile_referral_code_default();

-- Assigning a missing code must update the existing profile. The old insert
-- conflicted on the primary key and silently did nothing.
create or replace function public.referral_assign_code(p_profile_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  candidate text;
  existing text;
begin
  select referral_code into existing from public.profiles where id = p_profile_id;
  if existing is not null then
    return existing;
  end if;

  candidate := 'GBX' || upper(substr(encode(digest(p_profile_id::text, 'md5'), 'hex'), 1, 6));

  update public.profiles
  set referral_code = candidate
  where id = p_profile_id and referral_code is null
  returning referral_code into existing;

  return coalesce(existing, candidate);
end;
$$;

-- Redeem against the referrer's profile code, creating one invite row per friend.
create or replace function public.referral_claim(p_code text, p_customer uuid)
returns table (
  found boolean,
  referral_id uuid,
  stage public.referral_status,
  message text
)
language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_referrer_id uuid;
  v_referral_id uuid;
begin
  v_code := upper(trim(p_code));
  if v_code is null or v_code = '' then
    return query select false::boolean, null::uuid, 'invited'::public.referral_status, 'Enter a referral code.'::text;
    return;
  end if;

  select id into v_referrer_id
  from public.profiles
  where referral_code = v_code
  limit 1;

  -- Codes recorded on an older invite row still redeem.
  if v_referrer_id is null then
    select referrer_id into v_referrer_id
    from public.referrals
    where code = v_code
    order by created_at asc
    limit 1;
  end if;

  if v_referrer_id is null then
    return query select false::boolean, null::uuid, 'invited'::public.referral_status, 'That code is not recognised.'::text;
    return;
  end if;

  if v_referrer_id = p_customer then
    return query select true::boolean, null::uuid, 'invited'::public.referral_status, 'You cannot refer yourself.'::text;
    return;
  end if;

  if exists (
    select 1 from public.referrals
    where invitee_id = p_customer
  ) then
    return query select true::boolean, null::uuid, 'joined'::public.referral_status, 'You already have a referral.'::text;
    return;
  end if;

  insert into public.referrals (referrer_id, code, invitee_id, status, joined_at)
  values (v_referrer_id, v_code, p_customer, 'joined', now())
  returning id into v_referral_id;

  return query select true::boolean, v_referral_id, 'joined'::public.referral_status, 'Code accepted. Your friend has been invited.'::text;
end;
$$;

-- `promo_codes` never had a first_booking_only column; the original promo_apply
-- referenced it and failed at runtime. Recreate it against the real schema.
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
    return;
  end if;

  select * into spec from public.promo_codes pc where pc.code = upper(trim(p_code));
  if not found then
    return query select false, null, null, 0::numeric(10,2), 'promo_invalid';
    return;
  end if;

  if not spec.active then
    return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_paused';
    return;
  end if;

  if spec.starts_at > now() then
    return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_not_started';
    return;
  end if;

  if spec.expires_at is not null and spec.expires_at < now() then
    return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_expired';
    return;
  end if;

  if spec.service_slug is not null and spec.service_slug <> p_service_slug then
    return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_wrong_service';
    return;
  end if;

  if spec.max_redemptions is not null then
    select count(*) into used from public.promo_redemptions where promo_id = spec.id;
    if used >= spec.max_redemptions then
      return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_redeemed_out';
      return;
    end if;
  end if;

  if spec.per_customer_limit > 0 then
    select count(*) into mine from public.promo_redemptions
      where promo_id = spec.id and customer_id = p_customer;
    if mine >= spec.per_customer_limit then
      return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_per_customer';
      return;
    end if;
  end if;

  if spec.kind = 'percent' then
    discount := least(round(subtotal * spec.value / 100), subtotal);
  else
    discount := least(spec.value, subtotal);
  end if;

  if discount < 1 then
    return query select false, spec.code, spec.title, 0::numeric(10,2), 'promo_too_small';
    return;
  end if;

  insert into public.promo_redemptions (promo_id, booking_id, customer_id, amount_discounted)
  values (spec.id, p_booking_id, p_customer, discount)
  on conflict (booking_id) do update set amount_discounted = excluded.amount_discounted;

  update public.bookings set promo_code = spec.code, promo_discount = discount
  where id = p_booking_id;

  return query select true, spec.code, spec.title, discount, 'ok';
end;
$$;
