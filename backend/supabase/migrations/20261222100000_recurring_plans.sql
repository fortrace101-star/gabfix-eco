-- K2: recurring plans and visit scheduler.
-- D16: weekly, several-times-a-week, monthly, custom intervals (days/weeks).
-- Each visit is its own booking. Generate a rolling window of next week's visits.

create type public.plan_frequency as enum (
  'weekly', 'twice_weekly', 'thrice_weekly', 'monthly', 'custom'
);

create type public.plan_status as enum (
  'active', 'paused', 'ended'
);

create table public.recurring_plans (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  service_id uuid not null references public.services(id) on delete restrict,
  address_id uuid not null references public.addresses(id) on delete restrict,
  frequency public.plan_frequency not null,
  interval_days integer not null default 7 check (interval_days > 0),
  visit_weekdays smallint[] not null default '{}',
  preferred_start_time time not null default '10:00',
  preferred_duration_minutes integer not null default 120 check (preferred_duration_minutes > 0),
  preferred_technician_id uuid references public.profiles(id) on delete set null,
  repeat_discount_pct numeric(5,2) not null default 3.00 check (repeat_discount_pct >= 0 and repeat_discount_pct <= 100),
  status public.plan_status not null default 'active',
  next_visit_date date,
  last_generated_through date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ended_at timestamptz,
  pause_reason text
);

create index recurring_plans_customer_idx on public.recurring_plans (customer_id);
create index recurring_plans_status_idx on public.recurring_plans (status) where status = 'active';

create table public.plan_visits (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.recurring_plans(id) on delete cascade,
  booking_id uuid references public.bookings(id) on delete set null,
  visit_date date not null,
  visit_time time not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'skipped', 'completed', 'cancelled')),
  skip_reason text,
  created_at timestamptz not null default now(),
  unique (plan_id, visit_date)
);

create index plan_visits_plan_idx on public.plan_visits (plan_id);
create index plan_visits_date_idx on public.plan_visits (visit_date);

-- RLS
alter table public.recurring_plans enable row level security;
alter table public.plan_visits enable row level security;

create policy recurring_plans_customer_read on public.recurring_plans
  for select using (customer_id = public.my_profile_id() or public.is_desk());
create policy recurring_plans_customer_write on public.recurring_plans
  for insert with check (customer_id = public.my_profile_id() or public.is_desk());
create policy recurring_plans_customer_update on public.recurring_plans
  for update using (customer_id = public.my_profile_id() or public.is_desk());

create policy plan_visits_read on public.plan_visits
  for select using (
    exists (select 1 from public.recurring_plans p where p.id = plan_id and (p.customer_id = public.my_profile_id() or public.is_desk()))
  );

-- RPC: create a recurring plan
create or replace function public.create_recurring_plan(
  p_service uuid,
  p_address uuid,
  p_frequency public.plan_frequency,
  p_interval_days integer default 7,
  p_visit_weekdays smallint[] default '{}',
  p_start_time time default '10:00',
  p_duration_minutes integer default 120,
  p_preferred_technician uuid default null,
  p_first_visit_date date default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_plan uuid;
  v_customer uuid := public.my_profile_id();
  v_first date;
begin
  if v_customer is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_first_visit_date is null then
    v_first := (current_date + interval '3 days')::date;
  else
    v_first := p_first_visit_date;
  end if;
  insert into public.recurring_plans (
    customer_id, service_id, address_id, frequency, interval_days,
    visit_weekdays, preferred_start_time, preferred_duration_minutes,
    preferred_technician_id, next_visit_date, last_generated_through
  ) values (
    v_customer, p_service, p_address, p_frequency, p_interval_days,
    p_visit_weekdays, p_start_time, p_duration_minutes,
    p_preferred_technician, v_first, current_date
  ) returning id into v_plan;
  return v_plan;
end;
$$;

-- RPC: pause a plan
create or replace function public.pause_recurring_plan(p_plan uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.recurring_plans
  set status = 'paused', pause_reason = p_reason, updated_at = now()
  where id = p_plan and (customer_id = public.my_profile_id() or public.is_desk());
  if not found then raise exception 'plan not found' using errcode = 'P0002'; end if;
end;
$$;

-- RPC: resume a plan
create or replace function public.resume_recurring_plan(p_plan uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.recurring_plans
  set status = 'active', pause_reason = null, updated_at = now()
  where id = p_plan and (customer_id = public.my_profile_id() or public.is_desk());
  if not found then raise exception 'plan not found' using errcode = 'P0002'; end if;
end;
$$;

-- RPC: end a plan
create or replace function public.end_recurring_plan(p_plan uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.recurring_plans
  set status = 'ended', ended_at = now(), updated_at = now()
  where id = p_plan and (customer_id = public.my_profile_id() or public.is_desk());
  if not found then raise exception 'plan not found' using errcode = 'P0002'; end if;
end;
$$;

-- RPC: skip a visit
create or replace function public.skip_plan_visit(p_visit uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.plan_visits
  set status = 'skipped', skip_reason = p_reason
  where id = p_visit and exists (
    select 1 from public.recurring_plans p where p.id = plan_id and (p.customer_id = public.my_profile_id() or public.is_desk())
  );
  if not found then raise exception 'visit not found' using errcode = 'P0002'; end if;
end;
$$;

-- RPC: generate next week's visits for active plans (idempotent)
create or replace function public.generate_plan_visits(p_through date default null)
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_through date := coalesce(p_through, current_date + interval '7 days');
  v_plan record;
  v_date date;
  v_count integer := 0;
begin
  for v_plan in
    select * from public.recurring_plans where status = 'active'
  loop
    v_date := greatest(v_plan.next_visit_date, v_plan.last_generated_through + interval '1 day');
    -- advance to first matching weekday if weekdays specified
    if v_plan.visit_weekdays <> '{}' then
      while not ((extract(dow from v_date)::smallint) = any(v_plan.visit_weekdays)) and v_date <= v_through loop
        v_date := v_date + interval '1 day';
      end loop;
    end if;
    while v_date <= v_through loop
      insert into public.plan_visits (plan_id, visit_date, visit_time)
      values (v_plan.id, v_date, v_plan.preferred_start_time)
      on conflict (plan_id, visit_date) do nothing;
      v_count := v_count + 1;
      v_date := v_date + v_plan.interval_days;
    end loop;
    update public.recurring_plans
    set last_generated_through = v_through, updated_at = now()
    where id = v_plan.id;
  end loop;
  return v_count;
end;
$$;

grant execute on function public.create_recurring_plan(uuid,uuid,public.plan_frequency,integer,smallint[],time,integer,uuid,date) to authenticated;
grant execute on function public.pause_recurring_plan(uuid,text) to authenticated;
grant execute on function public.resume_recurring_plan(uuid) to authenticated;
grant execute on function public.end_recurring_plan(uuid) to authenticated;
grant execute on function public.skip_plan_visit(uuid,text) to authenticated;
grant execute on function public.generate_plan_visits(date) to authenticated;
