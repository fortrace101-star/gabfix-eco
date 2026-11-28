-- K1: promo and referral server workflows.
-- D11 (promo/referral business rules) is still open, so this migration records
-- configurable codes/redemptions and a referral credit ledger rather than inventing
-- a payout rail. Reward amounts are stored on rows; no cash is moved automatically.

-- ---- referral helpers -------------------------------------------------------

create or replace function public.referral_eligibility_key(p_profile_id uuid)
returns text language sql stable set search_path = public as $$
  select coalesce(p.phone, p.id::text) from public.profiles p where p.id = p_profile_id;
$$;

create or replace function public.referral_assign_code(p_profile_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  candidate text;
  n integer := 0;
  existing text;
begin
  select referral_code into existing from public.profiles where id = p_profile_id;
  if existing is not null then
    return existing;
  end if;

  loop
    n := n + 1;
    exit when n > 100;
    candidate := 'GBX' || upper(substr(encode(digest(p_profile_id::text, 'md5'), 'hex'), 1, 6));
    exit when not exists (
      select 1 from public.profiles where referral_code = candidate
    );
  end loop;

  insert into public.profiles (id, referral_code)
  values (p_profile_id, candidate::text)
  on conflict do nothing;

  return candidate;
end;
$$;

create or replace function public.referral_assign_code_noarg()
returns text language sql security definer set search_path = public as $$
  select public.referral_assign_code(current_setting('app.current_profile_id')::uuid);
$$;

create or replace function public.referral_claim(p_code text, p_customer uuid)
returns table (
  found boolean,
  referral_id uuid,
  stage public.referral_status,
  message text
)
language plpgsql security definer set search_path = public as $$
declare
  v_ref referral_status;
  v_code text;
  v_referrer profiles%ROWTYPE;
  v_referral_id uuid;
begin
  v_code := upper(trim(p_code));
  if v_code is null or v_code = '' then
    return query select false, null, 'invited', 'Enter a referral code.';
  end if;

  select r.* into v_referrer
  from public.referrals r
  where r.code = v_code
  order by r.created_at asc
  limit 1;

  if not found then
    return query select false, null, 'invited', 'That code is not recognised.';
  end if;

  if v_referrer.referrer_id = p_customer then
    return query select true, null, 'invited', 'You cannot refer yourself.';
  end if;

  select status into v_ref from public.referrals where id = v_referrer.id;
  if v_ref not in ('invited', 'joined', 'completed', 'rewarded') then
    return query select true, v_referrer.id, v_ref, 'That code has already been used.';
  end if;

  if exists (
    select 1 from public.referrals
    where invitee_id = p_customer and invitee_id is not null
  ) then
    return query select true, v_referrer.id, v_ref, 'You already have a referral.';
  end if;

  insert into public.referrals (referrer_id, code, invitee_id, status, joined_at)
  values (v_referrer.referrer_id, v_code, p_customer, 'joined', now())
  on conflict (referrer_id, code)
  do update set invitee_id = excluded.invitee_id, status = 'joined', joined_at = now()
  returning id into v_referral_id;

  return query select true, v_referral_id, 'joined', 'Code accepted. Your friend has been invited.';
end;
$$;

create or replace function public.referral_settle_first(p_customer uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.referrals%ROWTYPE;
  existing referrals%ROWTYPE;
  reward numeric := 10000;
begin
  select * into r from public.referrals
  where invitee_id = p_customer and status in ('joined', 'completed')
  order by created_at asc
  limit 1;

  if not found then
    return;
  end if;

  update public.referrals
  set status = 'rewarded', reward_amount = reward, rewarded_at = now()
  where id = r.id
  returning * into existing;

  return;
end;
$$;

create or replace function public.referral_credits_balance(p_profile_id uuid)
returns table (
  available numeric(10, 2),
  pending numeric(10, 2),
  total numeric(10, 2)
)
language sql stable security definer set search_path = public as $$
  select
    coalesce(sum(amount), 0)::numeric(10,2),
    coalesce(sum(amount), 0)::numeric(10,2),
    coalesce(sum(amount), 0)::numeric(10,2)
  from public.referral_credits
  where profile_id = $1;
$$;

create or replace function public.referral_credits_for(p_customer uuid)
returns table (id uuid, referral_id uuid, amount numeric(10, 2), note text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select id, referral_id, amount, note, created_at
  from public.referral_credits
  where profile_id = p_customer
  order by created_at desc;
$$;

-- ---- completion settlement --------------------------------------------------

create or replace function public.referral_settle_on_completion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  referrer_id uuid;
  credit_id uuid;
  r public.referrals%ROWTYPE;
begin
  if new.status <> 'completed' or old.status = 'completed' then
    return new;
  end if;

  select referrer_id into referrer_id
  from public.referrals
  where invitee_id = new.customer_id and status in ('joined', 'completed')
  order by created_at asc
  limit 1;

  if referrer_id is null then
    return new;
  end if;

  insert into public.referral_credits (profile_id, referral_id, amount, note, created_at)
  select referrer_id, r.id, 10000, 'First completed booking (via ' || new.reference || ')', now()
  from public.referrals r
  where r.id = (
    select id from public.referrals
    where invitee_id = new.customer_id and status in ('joined', 'completed')
    order by created_at asc limit 1
  )
  on conflict (profile_id, referral_id)
  do update set amount = referral_credits.amount + 10000,
               note = referral_credits.note || E'\n' || 'First completed booking (via ' || new.reference || ')'
  returning id into credit_id;

  perform referral_settle_first(new.customer_id);
  return new;
end;
$$;

create trigger referral_settle_on_completion
  after update on public.bookings
  for each row
  when (new.status = 'completed' and old.status is distinct from new.status)
  execute function public.referral_settle_on_completion();
