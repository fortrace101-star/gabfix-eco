-- Completing a job aborted with: column reference "referrer_id" is ambiguous
-- DETAIL: It could refer to either a PL/pgSQL variable or a table column.
--
-- `referral_settle_on_completion()` declared a variable with the same name as the
-- `referrals.referrer_id` column it selected, so every booking that moved to
-- `completed` failed inside the trigger and the change rolled back. Rename the
-- variable and qualify the select.

create or replace function public.referral_settle_on_completion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_referrer_id uuid;
  credit_id uuid;
  r public.referrals%ROWTYPE;
begin
  if new.status <> 'completed' or old.status = 'completed' then
    return new;
  end if;

  select ref.referrer_id into v_referrer_id
  from public.referrals ref
  where ref.invitee_id = new.customer_id and ref.status in ('joined', 'completed')
  order by ref.created_at asc
  limit 1;

  if v_referrer_id is null then
    return new;
  end if;

  insert into public.referral_credits (profile_id, referral_id, amount, note, created_at)
  select v_referrer_id, r.id, 10000, 'First completed booking (via ' || new.reference || ')', now()
  from public.referrals r
  where r.id = (
    select ref2.id from public.referrals ref2
    where ref2.invitee_id = new.customer_id and ref2.status in ('joined', 'completed')
    order by ref2.created_at asc limit 1
  )
  on conflict (profile_id, referral_id)
  do update set amount = referral_credits.amount + 10000,
               note = referral_credits.note || E'\n' || 'First completed booking (via ' || new.reference || ')'
  returning id into credit_id;

  perform public.referral_settle_first(new.customer_id);
  return new;
end;
$$;
