-- Promo scope: a code can apply to every service, one catalogue category, or a
-- chosen set of service slugs. The old single `service_slug` column becomes a
-- list so the desk can tick several services in one campaign.

alter table public.promo_codes
  add column if not exists scope text not null default 'all',
  add column if not exists service_category text,
  add column if not exists service_slugs text[] not null default '{}';

-- Existing single-service codes become explicit service lists.
update public.promo_codes
set scope = 'services',
    service_slugs = array[service_slug]
where service_slug is not null
  and coalesce(cardinality(service_slugs), 0) = 0;

alter table public.promo_codes drop column if exists service_slug;

alter table public.promo_codes drop constraint if exists promo_codes_scope_check;
alter table public.promo_codes add constraint promo_codes_scope_check
  check (scope in ('all', 'category', 'services'));

-- Each scope must carry the target it needs. `all` needs nothing.
alter table public.promo_codes drop constraint if exists promo_codes_scope_target;
alter table public.promo_codes add constraint promo_codes_scope_target check (
  scope = 'all'
  or (scope = 'category' and nullif(btrim(service_category), '') is not null)
  or (scope = 'services' and cardinality(service_slugs) > 0)
);

create index if not exists promo_codes_category_idx
  on public.promo_codes (service_category)
  where scope = 'category';

-- Recreate promo_apply against the new columns; the old body referenced the
-- dropped `service_slug`. Scope matching now covers all three modes.
create or replace function public.promo_apply(p_code text, p_booking_id uuid, p_customer uuid, p_service_slug text)
returns table (valid boolean, code text, title text, discount numeric(10,2), reason text)
language plpgsql security definer set search_path = public as $$
declare
  spec public.promo_codes%rowtype;
  used int;
  mine int;
  discount numeric(10,2);
  subtotal numeric := (select total_price from public.bookings where id = p_booking_id);
  in_scope boolean := true;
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

  if spec.scope = 'services' then
    in_scope := p_service_slug = any (spec.service_slugs);
  elsif spec.scope = 'category' then
    select exists (
      select 1
      from public.services s
      join public.categories c on c.id = s.category_id
      where s.slug = p_service_slug
        and c.slug = spec.service_category
    ) into in_scope;
  end if;

  if not in_scope then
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
