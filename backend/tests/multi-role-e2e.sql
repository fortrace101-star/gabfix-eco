-- Multi-account, multi-role end-to-end test against the local Supabase stack
-- (Notifs & State Phase 7). Runs in one transaction and rolls back, so it
-- leaves no rows behind. Run with:
--   PGPASSWORD=postgres /c/pgsql/bin/psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -f backend/tests/multi-role-e2e.sql
--
-- Accounts (local seed):
--   Manuel Admin        a146ccdc-9212-43a8-b712-bfdda86bd9da  11111111-1111-4111-8111-111111111111
--   Sarah Manager       2a8f9b00-2e61-4e97-9753-7d2286bf6397  11111111-1111-4111-8111-222222222222
--   Ruth Desk           a62bad22-eb2e-49fe-a94d-08fa8e2cb9de  11111111-1111-4111-8111-333333333333
--   Peter Sales         ff6104e0-534e-48ae-89c5-21e640a68a3d  11111111-1111-4111-8111-444444444444
--   Grace Laundry       331dfc79-6ecc-4a14-85cf-279f26e3f768  11111111-1111-4111-8111-555555555555
--   Daniel Cleaner      1abab191-0554-49b9-90cc-c0bc733c8e8e  11111111-1111-4111-8111-666666666666
--   Alice Customer      50bfbb48-0c3c-4fb5-9c4a-57c3e270389d  11111111-1111-4111-8111-888888888888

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
        '2a8f9b00-2e61-4e97-9753-7d2286bf6397', 'E2E Other Lead', 'lead');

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
    (select status = 'confirmed' and decided_by = '2a8f9b00-2e61-4e97-9753-7d2286bf6397'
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
    (select status = 'paid' and approved_by = 'a146ccdc-9212-43a8-b712-bfdda86bd9da'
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
  v_peter uuid := 'ff6104e0-534e-48ae-89c5-21e640a68a3d';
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
                 where user_id = '2a8f9b00-2e61-4e97-9753-7d2286bf6397'
                   and data->>'type' = 'commission'),
    'manager gets no commission alerts');
end $$;

-- 10. Staff activation is admin-only ---------------------------------------------------
select pg_temp.act('11111111-1111-4111-8111-222222222222'); -- Sarah in
do $$
begin
  begin
    perform public.set_staff_active('1abab191-0554-49b9-90cc-c0bc733c8e8e', false);
    raise exception 'FAIL: manager changed staff access';
  exception when insufficient_privilege then
    raise notice 'ok: manager change of staff access denied';
  end;
end $$;

select pg_temp.act('11111111-1111-4111-8111-444444444444'); -- Peter in
do $$
begin
  begin
    perform public.set_staff_active('1abab191-0554-49b9-90cc-c0bc733c8e8e', false);
    raise exception 'FAIL: sales operator changed staff access';
  exception when insufficient_privilege then
    raise notice 'ok: sales operator change of staff access denied';
  end;
end $$;

select pg_temp.act('11111111-1111-4111-8111-111111111111'); -- Manuel in
do $$
begin
  begin
    perform public.set_staff_active('a146ccdc-9212-43a8-b712-bfdda86bd9da', false);
    raise exception 'FAIL: admin deactivated self';
  exception when invalid_parameter_value then
    raise notice 'ok: admin cannot deactivate own account';
  end;
end $$;

select public.set_staff_active('1abab191-0554-49b9-90cc-c0bc733c8e8e', false);
reset role;
do $$ begin
  perform pg_temp.ok(
    (select status = 'deactivated' from public.profiles
      where id = '1abab191-0554-49b9-90cc-c0bc733c8e8e'),
    'admin deactivated the technician profile');
  perform pg_temp.ok(
    (select active = false from public.technician_profiles
      where user_id = '1abab191-0554-49b9-90cc-c0bc733c8e8e'),
    'technician roster marked inactive');
end $$;

select pg_temp.act('11111111-1111-4111-8111-111111111111'); -- Manuel in
select public.set_staff_active('1abab191-0554-49b9-90cc-c0bc733c8e8e', true);
reset role;
do $$ begin
  perform pg_temp.ok(
    (select status = 'active' from public.profiles
      where id = '1abab191-0554-49b9-90cc-c0bc733c8e8e'),
    'admin reactivated the technician profile');
  perform pg_temp.ok(
    (select active = true from public.technician_profiles
      where user_id = '1abab191-0554-49b9-90cc-c0bc733c8e8e'),
    'technician roster marked active again');
end $$;

select 'ALL MULTI-ROLE E2E CHECKS PASSED' as result;

rollback;
