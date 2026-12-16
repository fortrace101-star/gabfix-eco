-- Multi-account, multi-role end-to-end test against the local Supabase stack
-- (Notifs & State Phase 7). Runs in one transaction and rolls back, so it
-- leaves no rows behind. Run with:
--   PGPASSWORD=postgres /c/pgsql/bin/psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -f backend/tests/multi-role-e2e.sql
--
-- Accounts (local seed):
--   Manuel Admin        49f0d4bd-675d-4968-8cbd-841dc3b5c3ad  11111111-1111-4111-8111-111111111111
--   Sarah Manager       d133889f-6bd9-43b8-ac54-082b4392ba12  11111111-1111-4111-8111-222222222222
--   Ruth Desk           d8c86ca1-bc60-4039-9e3a-db5a9cded516  11111111-1111-4111-8111-333333333333
--   Peter Sales         82409110-3c54-4e3a-b07f-7ca1bf13b53c  11111111-1111-4111-8111-444444444444
--   Grace Laundry       b3969c3a-e7b6-49e5-b4ed-dc2f891da690  11111111-1111-4111-8111-555555555555
--   Daniel Cleaner      c9a61f5b-18d7-42c2-a473-34c5d0fac285  11111111-1111-4111-8111-666666666666
--   Alice Customer      709ef5d6-0cd7-487e-9185-67c6f51c0364  11111111-1111-4111-8111-888888888888

\set ON_ERROR_STOP on

begin;

-- Keep pg_net quiet during the test.
update public.push_settings set enabled = false;

create function pg_temp.act(p_auth uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.ok(p_cond boolean, p_msg text) returns void
language plpgsql as $$
begin
  if p_cond is not true then
    raise exception 'FAIL: %', p_msg;
  end if;
  raise notice 'ok: %', p_msg;
end $$;

-- 1. Sales operator creates a lead -------------------------------------------------
select pg_temp.act('11111111-1111-4111-8111-444444444444'); -- Peter in

insert into public.sales_leads (id, owner_id, name, phone, stage)
values ('e2e00000-0000-4000-8000-000000000001', public.my_profile_id(),
        'E2E Lead One', '0700999001', 'lead');

do $$ begin
  perform pg_temp.ok(
    (select count(*) = 1 from public.sales_leads where id = 'e2e00000-0000-4000-8000-000000000001'),
    'sales operator sees own lead');
end $$;

-- 2. Other roles do not see the sales tables ---------------------------------------
select pg_temp.act('11111111-1111-4111-8111-222222222222'); -- Sarah (manager) in
do $$ begin
  perform pg_temp.ok((select count(*) = 1 from public.sales_leads),
    'manager reads the lead');
  perform pg_temp.ok((select count(*) = 0 from public.commission_entries),
    'manager reads no commission rows');
end $$;

select pg_temp.act('11111111-1111-4111-8111-333333333333'); -- Ruth (customer_relations)
do $$ begin
  perform pg_temp.ok((select count(*) = 0 from public.sales_leads),
    'customer relations reads no leads');
  perform pg_temp.ok((select count(*) = 0 from public.commission_entries),
    'customer relations reads no commission rows');
end $$;

select pg_temp.act('11111111-1111-4111-8111-666666666666'); -- Daniel (technician)
do $$ begin
  perform pg_temp.ok((select count(*) = 0 from public.sales_leads),
    'technician reads no leads');
end $$;

select pg_temp.act('11111111-1111-4111-8111-555555555555'); -- Grace (laundry)
do $$ begin
  perform pg_temp.ok((select count(*) = 0 from public.sales_leads),
    'laundry operator reads no leads');
end $$;

select pg_temp.act('11111111-1111-4111-8111-888888888888'); -- Alice (customer)
do $$ begin
  perform pg_temp.ok((select count(*) = 0 from public.sales_leads),
    'customer reads no leads');
end $$;

-- Another operator's lead is invisible to Peter.
reset role;
insert into public.sales_leads (id, owner_id, name, stage)
values ('e2e00000-0000-4000-8000-000000000009',
        'd133889f-6bd9-43b8-ac54-082b4392ba12', 'E2E Other Lead', 'lead');

select pg_temp.act('11111111-1111-4111-8111-444444444444'); -- Peter in
do $$ begin
  perform pg_temp.ok((select count(*) = 1 from public.sales_leads),
    'sales operator sees only own leads');
end $$;

-- 3. Stage flow Lead -> Contacted -> Proposal, add proposal -------------------------
select public.set_sales_lead_stage('e2e00000-0000-4000-8000-000000000001', 'contacted');
select public.set_sales_lead_stage('e2e00000-0000-4000-8000-000000000001', 'proposal');

insert into public.sales_proposals (id, lead_id, owner_id, title, amount)
values ('e2e00000-0000-4000-8000-000000000002', 'e2e00000-0000-4000-8000-000000000001',
        public.my_profile_id(), 'E2E Proposal One', 1000000);

do $$ begin
  perform pg_temp.ok(
    (select stage = 'proposal' from public.sales_leads where id = 'e2e00000-0000-4000-8000-000000000001'),
    'lead stage is proposal');
end $$;

-- 4. Sales operator cannot decide a proposal or commission; manager can decide the proposal
do $$
begin
  begin
    perform public.decide_sales_proposal('e2e00000-0000-4000-8000-000000000002', true);
    raise exception 'FAIL: sales operator decided a proposal';
  exception when insufficient_privilege then
    raise notice 'ok: sales operator decision on proposal denied';
  end;
end $$;

select pg_temp.act('11111111-1111-4111-8111-222222222222'); -- Sarah in
select public.decide_sales_proposal('e2e00000-0000-4000-8000-000000000002', true);

do $$ begin
  perform pg_temp.ok(
    (select status = 'confirmed' and decided_by = 'd133889f-6bd9-43b8-ac54-082b4392ba12'
       from public.sales_proposals where id = 'e2e00000-0000-4000-8000-000000000002'),
    'manager confirmed the proposal');
end $$;

-- 5. Manager marks Won: commission = 3% of proposal amount = 30,000 ------------------
select public.set_sales_lead_stage('e2e00000-0000-4000-8000-000000000001', 'won');

-- The manager cannot read commission rows (admin-only), so check as the database owner.
reset role;
select id as comm1 from public.commission_entries
 where lead_id = 'e2e00000-0000-4000-8000-000000000001' \gset
select set_config('test.comm1', :'comm1', true);
do $$ begin
  perform pg_temp.ok(
    (select count(*) = 1 from public.commission_entries
      where lead_id = 'e2e00000-0000-4000-8000-000000000001'),
    'commission entry created once at Won');
  perform pg_temp.ok(
    (select amount = 30000 and status = 'pending'
       from public.commission_entries where lead_id = 'e2e00000-0000-4000-8000-000000000001'),
    'commission is 3% of the proposal amount and pending');
end $$;

-- One commission entry only, even when Won is set again.
select pg_temp.act('11111111-1111-4111-8111-222222222222'); -- Sarah in
select public.set_sales_lead_stage('e2e00000-0000-4000-8000-000000000001', 'won');
reset role;
do $$ begin
  perform pg_temp.ok(
    (select count(*) = 1 from public.commission_entries
      where lead_id = 'e2e00000-0000-4000-8000-000000000001'),
    'second Won does not duplicate the commission entry');
end $$;

-- Manager cannot decide commission (admin only).
select pg_temp.act('11111111-1111-4111-8111-222222222222'); -- Sarah in
do $$
begin
  begin
    perform public.decide_commission_entry(current_setting('test.comm1')::uuid, true);
    raise exception 'FAIL: manager decided commission';
  exception when insufficient_privilege then
    raise notice 'ok: manager decision on commission denied';
  end;
end $$;

-- 6. Sales operator reads own commission but cannot change it ------------------------
select pg_temp.act('11111111-1111-4111-8111-444444444444'); -- Peter in
do $$
declare v int;
begin
  perform pg_temp.ok(
    (select count(*) = 1 and (select amount = 30000 and status = 'pending'
       from public.commission_entries where lead_id = 'e2e00000-0000-4000-8000-000000000001')
     from public.commission_entries),
    'sales operator reads own commission');
  update public.commission_entries set status = 'approved'
  where lead_id = 'e2e00000-0000-4000-8000-000000000001';
  get diagnostics v = row_count;
  perform pg_temp.ok(v = 0, 'sales operator cannot update commission');
  begin
    perform public.decide_commission_entry(
      (select id from public.commission_entries where lead_id = 'e2e00000-0000-4000-8000-000000000001'), true);
    raise exception 'FAIL: sales operator decided commission';
  exception when insufficient_privilege then
    raise notice 'ok: sales operator decision on commission denied';
  end;
end $$;

-- 7. Admin approves and pays the commission ------------------------------------------
select pg_temp.act('11111111-1111-4111-8111-111111111111'); -- Manuel (admin) in
select public.decide_commission_entry(
  (select id from public.commission_entries where lead_id = 'e2e00000-0000-4000-8000-000000000001'), true);
select public.pay_commission_entry(
  (select id from public.commission_entries where lead_id = 'e2e00000-0000-4000-8000-000000000001'));

do $$ begin
  perform pg_temp.ok(
    (select status = 'paid' and approved_by = '49f0d4bd-675d-4968-8cbd-841dc3b5c3ad'
       from public.commission_entries where lead_id = 'e2e00000-0000-4000-8000-000000000001'),
    'admin approved and paid the commission');
end $$;

-- 8. Booking-linked proposal: commission uses the booking total (120,000 * 3% = 3,600)
select pg_temp.act('11111111-1111-4111-8111-444444444444'); -- Peter in
insert into public.sales_leads (id, owner_id, name, phone, stage)
values ('e2e00000-0000-4000-8000-000000000003', public.my_profile_id(),
        'E2E Lead Two', '0700999002', 'proposal');
insert into public.sales_proposals (id, lead_id, owner_id, booking_id, title, amount)
values ('e2e00000-0000-4000-8000-000000000004', 'e2e00000-0000-4000-8000-000000000003',
        public.my_profile_id(), 'aaaaaaaa-0000-4000-8000-000000000002', 'E2E Proposal Two', 500000);

select pg_temp.act('11111111-1111-4111-8111-222222222222'); -- Sarah in
select public.decide_sales_proposal('e2e00000-0000-4000-8000-000000000004', true);
select public.set_sales_lead_stage('e2e00000-0000-4000-8000-000000000003', 'won');
reset role;
do $$ begin
  perform pg_temp.ok(
    (select amount = 3600 from public.commission_entries
      where lead_id = 'e2e00000-0000-4000-8000-000000000003'),
    'commission uses the linked booking total (3,600)');
end $$;

-- 9. Alerts written for the sales events ----------------------------------------------
do $$
declare
  v_peter uuid := '82409110-3c54-4e3a-b07f-7ca1bf13b53c';
begin
  perform pg_temp.ok(
    exists (select 1 from public.notifications
             where user_id = v_peter and category = 'sales'
               and data->>'type' = 'sales' and data->>'route' = '/leads'
               and data->>'proposalId' = 'e2e00000-0000-4000-8000-000000000002'),
    'alert: proposal decided goes to the owner at /leads');
  perform pg_temp.ok(
    exists (select 1 from public.notifications
             where user_id = v_peter and category = 'sales'
               and data->>'type' = 'commission' and data->>'route' = '/commission'
               and data->>'entryId' = current_setting('test.comm1')
               and data->>'status' = 'approved'),
    'alert: commission decided goes to the owner at /commission');
  perform pg_temp.ok(
    exists (select 1 from public.notifications
             where user_id = v_peter and category = 'sales'
               and data->>'type' = 'commission' and data->>'route' = '/commission'
               and data->>'entryId' = current_setting('test.comm1')
               and data->>'status' = 'paid'),
    'alert: commission paid goes to the owner at /commission');
  perform pg_temp.ok(
    not exists (select 1 from public.notifications
                 where user_id = 'd133889f-6bd9-43b8-ac54-082b4392ba12'
                   and data->>'type' = 'commission'),
    'manager gets no commission alerts');
end $$;

-- 10. Staff activation is admin-only ---------------------------------------------------
select pg_temp.act('11111111-1111-4111-8111-222222222222'); -- Sarah in
do $$
begin
  begin
    perform public.set_staff_active('c9a61f5b-18d7-42c2-a473-34c5d0fac285', false);
    raise exception 'FAIL: manager changed staff access';
  exception when insufficient_privilege then
    raise notice 'ok: manager change of staff access denied';
  end;
end $$;

select pg_temp.act('11111111-1111-4111-8111-444444444444'); -- Peter in
do $$
begin
  begin
    perform public.set_staff_active('c9a61f5b-18d7-42c2-a473-34c5d0fac285', false);
    raise exception 'FAIL: sales operator changed staff access';
  exception when insufficient_privilege then
    raise notice 'ok: sales operator change of staff access denied';
  end;
end $$;

select pg_temp.act('11111111-1111-4111-8111-111111111111'); -- Manuel in
do $$
begin
  begin
    perform public.set_staff_active('49f0d4bd-675d-4968-8cbd-841dc3b5c3ad', false);
    raise exception 'FAIL: admin deactivated self';
  exception when invalid_parameter_value then
    raise notice 'ok: admin cannot deactivate own account';
  end;
end $$;

select public.set_staff_active('c9a61f5b-18d7-42c2-a473-34c5d0fac285', false);
reset role;
do $$ begin
  perform pg_temp.ok(
    (select status = 'deactivated' from public.profiles
      where id = 'c9a61f5b-18d7-42c2-a473-34c5d0fac285'),
    'admin deactivated the technician profile');
  perform pg_temp.ok(
    (select active = false from public.technician_profiles
      where user_id = 'c9a61f5b-18d7-42c2-a473-34c5d0fac285'),
    'technician roster marked inactive');
end $$;

select pg_temp.act('11111111-1111-4111-8111-111111111111'); -- Manuel in
select public.set_staff_active('c9a61f5b-18d7-42c2-a473-34c5d0fac285', true);
reset role;
do $$ begin
  perform pg_temp.ok(
    (select status = 'active' from public.profiles
      where id = 'c9a61f5b-18d7-42c2-a473-34c5d0fac285'),
    'admin reactivated the technician profile');
  perform pg_temp.ok(
    (select active = true from public.technician_profiles
      where user_id = 'c9a61f5b-18d7-42c2-a473-34c5d0fac285'),
    'technician roster marked active again');
end $$;

select 'ALL MULTI-ROLE E2E CHECKS PASSED' as result;

rollback;
