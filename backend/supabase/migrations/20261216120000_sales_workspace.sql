-- Phase 6 sales workspace (Notifs & State §9.3, §10 Phase 6; owner answers 2026-12-16).
-- Stages: Lead -> Contacted -> Proposal -> Won/Lost. A commission entry is created
-- when a lead is marked Won. Commission amounts are admin-only; a sales operator
-- reads only their own amount and status.

create type public.sales_stage as enum ('lead', 'contacted', 'proposal', 'won', 'lost');
create type public.proposal_status as enum ('proposed', 'confirmed', 'declined', 'cancelled');
create type public.commission_status as enum ('pending', 'approved', 'paid', 'rejected');

create table public.sales_leads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  customer_id uuid references public.profiles (id) on delete set null,
  name text not null check (length(btrim(name)) > 0),
  phone text,
  stage public.sales_stage not null default 'lead',
  source text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index sales_leads_owner_idx on public.sales_leads (owner_id, stage);
create index sales_leads_stage_idx on public.sales_leads (stage);

create table public.sales_proposals (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.sales_leads (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  title text,
  description text,
  amount numeric(10, 2) not null default 0 check (amount >= 0),
  status public.proposal_status not null default 'proposed',
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index sales_proposals_lead_idx on public.sales_proposals (lead_id);
create index sales_proposals_owner_idx on public.sales_proposals (owner_id, status);

create table public.sales_follow_ups (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.sales_leads (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  due_at timestamptz not null,
  done_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);

create index sales_follow_ups_owner_idx on public.sales_follow_ups (owner_id, due_at);

create table public.commission_entries (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null unique references public.sales_leads (id) on delete cascade,
  proposal_id uuid references public.sales_proposals (id) on delete set null,
  booking_id uuid references public.bookings (id) on delete set null,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  amount numeric(10, 2) not null default 0 check (amount >= 0),
  status public.commission_status not null default 'pending',
  computed_at timestamptz not null default now(),
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  paid_by uuid references public.profiles (id),
  paid_at timestamptz
);

create index commission_entries_owner_idx on public.commission_entries (owner_id, status);

alter table public.sales_leads enable row level security;
alter table public.sales_proposals enable row level security;
alter table public.sales_follow_ups enable row level security;
alter table public.commission_entries enable row level security;

-- Leads: the owner works their own leads; the desk can read all. -----------------
create policy "sales leads read" on public.sales_leads for select to authenticated
  using (
    owner_id = public.my_profile_id()
    or public.auth_role() in ('manager', 'admin')
  );

create policy "sales leads insert" on public.sales_leads for insert to authenticated
  with check (
    owner_id = public.my_profile_id()
    and public.auth_role() in ('sales_operator', 'admin')
  );

create policy "sales leads update" on public.sales_leads for update to authenticated
  using (
    owner_id = public.my_profile_id()
    or public.auth_role() in ('manager', 'admin')
  )
  with check (
    owner_id = public.my_profile_id()
    or public.auth_role() in ('manager', 'admin')
  );

create policy "sales leads delete" on public.sales_leads for delete to authenticated
  using (owner_id = public.my_profile_id() or public.auth_role() = 'admin');

-- Proposals: own row for the sales operator; manager and admin decide. -----------
create policy "sales proposals read" on public.sales_proposals for select to authenticated
  using (
    owner_id = public.my_profile_id()
    or public.auth_role() in ('manager', 'admin')
  );

create policy "sales proposals insert" on public.sales_proposals for insert to authenticated
  with check (
    owner_id = public.my_profile_id()
    and public.auth_role() in ('sales_operator', 'admin')
  );

create policy "sales proposals update" on public.sales_proposals for update to authenticated
  using (
    owner_id = public.my_profile_id()
    or public.auth_role() in ('manager', 'admin')
  )
  with check (
    owner_id = public.my_profile_id()
    or public.auth_role() in ('manager', 'admin')
  );

-- Follow-ups are the sales operator's private calendar. --------------------------
create policy "sales follow ups own" on public.sales_follow_ups for all to authenticated
  using (owner_id = public.my_profile_id())
  with check (owner_id = public.my_profile_id());

-- Commission: the operator reads own row only; no client inserts or updates. -----
create policy "commission entries read" on public.commission_entries for select to authenticated
  using (
    owner_id = public.my_profile_id()
    or public.auth_role() = 'admin'
  );

-- RPCs ---------------------------------------------------------------------------

create or replace function public.set_sales_lead_stage(
  p_lead uuid,
  p_stage public.sales_stage
)
returns public.sales_leads
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lead public.sales_leads;
  v_proposal public.sales_proposals;
  v_base numeric;
  v_amount numeric;
begin
  if not public.has_capability('manage_leads') then
    raise exception 'not allowed to change sales leads' using errcode = '42501';
  end if;

  select * into v_lead from public.sales_leads where id = p_lead for update;
  if v_lead.id is null then
    raise exception 'lead % not found', p_lead using errcode = 'P0002';
  end if;
  if v_lead.owner_id <> public.my_profile_id() and public.auth_role() not in ('manager', 'admin') then
    raise exception 'not your lead' using errcode = '42501';
  end if;

  update public.sales_leads
  set stage = p_stage,
      updated_at = now()
  where id = p_lead
  returning * into v_lead;

  -- Commission is created once, when the lead first moves to Won.
  if p_stage = 'won' then
    select * into v_proposal
    from public.sales_proposals
    where lead_id = p_lead
    order by (status = 'confirmed') desc, updated_at desc
    limit 1;

    if v_proposal.id is not null then
      select coalesce(
        (select b.total_price from public.bookings b where b.id = v_proposal.booking_id),
        v_proposal.amount,
        0
      ) into v_base;
      v_amount := round(v_base * 0.03, 2);

      if v_amount > 0 and not exists (
        select 1 from public.commission_entries where lead_id = p_lead
      ) then
        insert into public.commission_entries (lead_id, proposal_id, booking_id, owner_id, amount)
        values (p_lead, v_proposal.id, v_proposal.booking_id, v_lead.owner_id, v_amount);
      end if;
    end if;
  end if;

  return v_lead;
end;
$$;

create or replace function public.decide_sales_proposal(
  p_proposal uuid,
  p_approve boolean
)
returns public.sales_proposals
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.sales_proposals;
begin
  if public.auth_role() not in ('manager', 'admin') then
    raise exception 'only a manager or admin can decide a proposal' using errcode = '42501';
  end if;

  select * into v_row from public.sales_proposals where id = p_proposal for update;
  if v_row.id is null then
    raise exception 'proposal % not found', p_proposal using errcode = 'P0002';
  end if;

  update public.sales_proposals
  set status = (case when p_approve then 'confirmed' else 'declined' end)::public.proposal_status,
      decided_by = public.my_profile_id(),
      decided_at = now(),
      updated_at = now()
  where id = p_proposal
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.decide_commission_entry(
  p_entry uuid,
  p_approve boolean
)
returns public.commission_entries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.commission_entries;
begin
  if public.auth_role() <> 'admin' then
    raise exception 'only an admin can decide commission' using errcode = '42501';
  end if;

  select * into v_row from public.commission_entries where id = p_entry for update;
  if v_row.id is null then
    raise exception 'commission entry % not found', p_entry using errcode = 'P0002';
  end if;
  if v_row.status <> 'pending' then
    return v_row;
  end if;

  update public.commission_entries
  set status = (case when p_approve then 'approved' else 'rejected' end)::public.commission_status,
      approved_by = public.my_profile_id(),
      approved_at = now()
  where id = p_entry
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.pay_commission_entry(p_entry uuid)
returns public.commission_entries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.commission_entries;
begin
  if public.auth_role() <> 'admin' then
    raise exception 'only an admin can mark commission paid' using errcode = '42501';
  end if;

  update public.commission_entries
  set status = 'paid',
      paid_by = public.my_profile_id(),
      paid_at = now()
  where id = p_entry
    and status = 'approved'
  returning * into v_row;

  if v_row.id is null then
    raise exception 'commission entry % is not approved', p_entry using errcode = 'P0002';
  end if;

  return v_row;
end;
$$;

revoke all on function public.set_sales_lead_stage(uuid, public.sales_stage) from public;
revoke all on function public.decide_sales_proposal(uuid, boolean) from public;
revoke all on function public.decide_commission_entry(uuid, boolean) from public;
revoke all on function public.pay_commission_entry(uuid) from public;
grant execute on function public.set_sales_lead_stage(uuid, public.sales_stage) to authenticated;
grant execute on function public.decide_sales_proposal(uuid, boolean) to authenticated;
grant execute on function public.decide_commission_entry(uuid, boolean) to authenticated;
grant execute on function public.pay_commission_entry(uuid) to authenticated;
