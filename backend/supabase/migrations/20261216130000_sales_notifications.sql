-- Phase 6 sales notifications (Notifs & State §9.3, §10 Phase 6).
--
-- Adds the sales events to the notification pipeline:
--   * proposal decided (sales operator)
--   * commission approved/rejected (entry owner)
--   * commission paid (entry owner)
--   * follow-up due reminder (follow-up owner), sent by a 5-minute cron job
--
-- Sales events use category `sales`. Quiet hours apply to the category, so a
-- follow-up reminder that falls inside the user's quiet window is skipped as a
-- push (the row stays in the Alerts list).

begin;

-- Follow-ups: mark the row once its reminder has been written. -------------------
alter table public.sales_follow_ups
  add column if not exists reminded_at timestamptz;

create index if not exists sales_follow_ups_due_idx
  on public.sales_follow_ups (due_at)
  where done_at is null and reminded_at is null;

-- Recipient resolution: add the sales events with a named recipient. -----------
create or replace function public.event_recipients(
  p_type text,
  p_booking_id uuid,
  p_payload jsonb default '{}'::jsonb
)
returns table (user_id uuid, audience text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with b as (
    select * from public.bookings where id = p_booking_id
  ),
  staff as (
    select id, role::text as role from public.profiles where status = 'active'
  ),
  active_techs as (
    select distinct ja.technician_id as id
    from public.job_assignments ja
    where ja.booking_id = p_booking_id
      and ja.status not in ('removed', 'declined')
  )
  -- Customer
  select b.customer_id, 'customer'
    from b
   where b.customer_id is not null
     and p_type in (
       'booking_status_changed', 'booking_rescheduled', 'booking_updated',
       'assignment_assigned', 'quote_changed', 'payment_received',
       'inspection_required', 'inspection_scheduled', 'inspection_submitted'
     )
  union
  -- Assigned technicians on job-wide events and cancellation
  select t.id, 'technician'
    from active_techs t
   where p_type in ('booking_rescheduled', 'booking_updated')
      or (p_type = 'booking_status_changed' and coalesce(p_payload ->> 'status', '') = 'cancelled')
  union
  -- One technician named in the payload (assignment, removal, dispute, inspection)
  select p.id, 'technician'
    from public.profiles p
   where p.id = nullif(p_payload ->> 'technicianId', '')::uuid
     and p.status = 'active'
     and p_type in (
       'assignment_assigned', 'assignment_removed', 'cash_dispute',
       'inspection_required', 'inspection_scheduled', 'inspection_submitted'
     )
  union
  -- Explicit recipients (booking chat participants, support-message customer)
  select r.id, coalesce(nullif(r.audience, ''), 'customer')
    from jsonb_to_recordset(coalesce(p_payload -> 'recipients', '[]'::jsonb))
      as r(id uuid, audience text)
   where r.id is not null
     and p_type in ('chat_message', 'support_message')
  union
  -- One named sales recipient (proposal decided, commission, follow-up reminder)
  select p.id, coalesce(nullif(p_payload ->> 'audience', ''), 'sales_operator')
    from public.profiles p
   where p.id = nullif(p_payload ->> 'recipientId', '')::uuid
     and p.status = 'active'
     and p_type in (
       'sales_proposal_decided', 'commission_decided', 'commission_paid',
       'sales_follow_up_reminder'
     )
  union
  -- Manager: every progress step and workflow event
  select s.id, 'manager'
    from staff s
   where s.role = 'manager'
     and p_type in (
       'booking_created', 'booking_status_changed', 'booking_rescheduled',
       'booking_updated', 'assignment_assigned', 'assignment_removed',
       'assignment_accepted', 'assignment_declined', 'quote_changed',
       'cash_handover', 'cleaner_request', 'payment_received', 'payment_failed',
       'cash_dispute', 'inspection_required', 'inspection_scheduled',
       'inspection_submitted'
     )
  union
  -- Admin: current volume kept, plus exceptions and job-cost rows
  select s.id, 'admin'
    from staff s
   where s.role = 'admin'
     and p_type in (
       'booking_created', 'booking_status_changed', 'cash_handover',
       'support_ticket', 'cleaner_request', 'assignment_declined',
       'payment_failed', 'cash_dispute', 'job_cost'
     )
  union
  -- Customer relations: new bookings, support tickets, own cancellations
  select s.id, 'customer_relations'
    from staff s
   where s.role = 'customer_relations'
     and (
       p_type in ('booking_created', 'support_ticket')
       or (
         p_type = 'booking_status_changed'
         and coalesce(p_payload ->> 'status', '') = 'cancelled'
         and exists (select 1 from b where b.created_by = s.id)
       )
     )
$$;

revoke all on function public.event_recipients(text, uuid, jsonb) from public;

-- Section helper: sales events have no page section. ----------------------------
create or replace function public.push_section(
  p_type text,
  p_payload jsonb
)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_type = 'chat_message' or coalesce(p_payload ->> 'type', '') = 'chat' then null
    when p_type like 'sales_%' or p_type like 'commission_%' then null
    when p_type in ('support_message', 'support_ticket')
      or coalesce(p_payload ->> 'type', '') = 'support' then 'thread'
    when p_type like 'inspection_%' then 'inspection'
    when p_type like 'payment_%' then 'payment'
    when p_type = 'cash_dispute' then 'dispute'
    when p_type = 'cash_handover' then 'handover'
    when p_type = 'job_cost' then 'cost'
    when p_type = 'cleaner_request' then 'cleaner'
    when p_type like 'quote%' or coalesce(p_payload ->> 'type', '') = 'quote' then 'quote'
    else 'booking'
  end;
$$;

revoke all on function public.push_section(text, jsonb) from public;
grant execute on function public.push_section(text, jsonb) to authenticated, service_role;

-- emit_event: sales events get category `sales`. --------------------------------
create or replace function public.emit_event(
  p_event_key text,
  p_type text,
  p_actor uuid,
  p_booking uuid,
  p_title_by_audience jsonb,
  p_payload jsonb default '{}'::jsonb,
  p_push boolean default true
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event_id uuid;
  v_category text;
  v_inserted integer := 0;
  v_data jsonb := coalesce(p_payload, '{}'::jsonb);
  v_section text;
  r record;
  v_text jsonb;
  v_title text;
  v_body text;
  v_push_state text;
begin
  if p_event_key is null or btrim(p_event_key) = '' or p_type is null then
    return 0;
  end if;

  v_category := case
    when p_type in ('support_ticket', 'support_message') then 'support'
    when p_type like 'cash_%' then 'cash'
    when p_type like 'inspection_%' then 'inspection'
    when p_type like 'sales_%' or p_type like 'commission_%' then 'sales'
    else 'booking'
  end;

  -- Every notification row and push carries the part of the target page it is
  -- about. Chat and sales have no section (the page is the whole screen).
  v_section := public.push_section(p_type, v_data);
  if v_section is not null and coalesce(v_data ->> 'section', '') = '' then
    v_data := v_data || jsonb_build_object('section', v_section);
  end if;

  insert into public.events (event_key, type, booking_id, actor_id, payload)
  values (p_event_key, p_type, p_booking, p_actor, v_data)
  on conflict (event_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    return 0;
  end if;

  for r in
    select er.user_id, er.audience
      from public.event_recipients(p_type, p_booking, v_data) er
     where er.user_id is not null
       and (p_actor is null or er.user_id <> p_actor)
  loop
    v_text := coalesce(p_title_by_audience -> r.audience, p_title_by_audience -> '*');
    if v_text is null then
      continue;
    end if;

    v_title := coalesce(v_text ->> 'title', 'Gabfix');
    v_body := coalesce(v_text ->> 'body', '');
    v_push_state := case
      when p_push
        and not coalesce((v_text -> 'rowOnly') = 'true'::jsonb, false)
        then 'pending'
      else 'row_only'
    end;

    insert into public.notifications (
      user_id, title, body, type, category, data, event_key, actor_id, push_state
    )
    values (
      r.user_id,
      v_title,
      v_body,
      coalesce(nullif(v_data ->> 'type', ''), 'general'),
      v_category,
      v_data || jsonb_build_object('audience', r.audience),
      p_event_key,
      p_actor,
      v_push_state
    )
    on conflict (user_id, event_key) where event_key is not null do nothing;

    if found then
      v_inserted := v_inserted + 1;
      insert into public.event_recipients (event_id, user_id, event_key)
      values (v_event_id, r.user_id, p_event_key)
      on conflict (user_id, event_key) do nothing;
    end if;
  end loop;

  return v_inserted;
end;
$$;

revoke all on function public.emit_event(text, text, uuid, uuid, jsonb, jsonb, boolean) from public;

-- Sales RPCs now emit events ----------------------------------------------------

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
  v_lead_name text;
  v_title text;
  v_body text;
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

  select l.name into v_lead_name from public.sales_leads l where l.id = v_row.lead_id;

  v_title := case when p_approve then 'Proposal confirmed' else 'Proposal declined' end;
  v_body := format(
    '%s%s for %s.',
    coalesce(nullif(btrim(v_row.title), ''), 'Proposal'),
    case when p_approve then ' was confirmed' else ' was declined' end,
    coalesce(v_lead_name, 'your lead')
  );

  perform public.emit_event(
    'sales_proposal:' || p_proposal::text || ':' || v_row.status::text || ':'
      || extract(epoch from clock_timestamp())::bigint::text,
    'sales_proposal_decided',
    public.my_profile_id(),
    null,
    jsonb_build_object('*', jsonb_build_object('title', v_title, 'body', v_body)),
    jsonb_build_object(
      'type', 'sales',
      'route', '/leads',
      'proposalId', p_proposal,
      'leadId', v_row.lead_id,
      'status', v_row.status,
      'recipientId', v_row.owner_id,
      'audience', 'sales_operator'
    )
  );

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
  v_title text;
  v_body text;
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

  v_title := case when p_approve then 'Commission approved' else 'Commission rejected' end;
  v_body := format(
    'Your commission of UGX %s was %s.',
    trim(to_char(v_row.amount, 'FM999,999,999,990.00')),
    case when p_approve then 'approved' else 'rejected' end
  );

  perform public.emit_event(
    'commission:' || p_entry::text || ':' || v_row.status::text || ':'
      || extract(epoch from clock_timestamp())::bigint::text,
    'commission_decided',
    public.my_profile_id(),
    null,
    jsonb_build_object('*', jsonb_build_object('title', v_title, 'body', v_body)),
    jsonb_build_object(
      'type', 'commission',
      'route', '/commission',
      'entryId', p_entry,
      'status', v_row.status,
      'recipientId', v_row.owner_id,
      'audience', 'sales_operator'
    )
  );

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
  v_body text;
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

  v_body := format(
    'Your commission of UGX %s was paid.',
    trim(to_char(v_row.amount, 'FM999,999,999,990.00'))
  );

  perform public.emit_event(
    'commission:' || p_entry::text || ':paid:'
      || extract(epoch from clock_timestamp())::bigint::text,
    'commission_paid',
    public.my_profile_id(),
    null,
    jsonb_build_object('*', jsonb_build_object('title', 'Commission paid', 'body', v_body)),
    jsonb_build_object(
      'type', 'commission',
      'route', '/commission',
      'entryId', p_entry,
      'status', 'paid',
      'recipientId', v_row.owner_id,
      'audience', 'sales_operator'
    )
  );

  return v_row;
end;
$$;

-- Follow-up reminders -----------------------------------------------------------

create or replace function public.dispatch_sales_follow_up_reminders()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  v_inserted integer := 0;
  v_body text;
begin
  for r in
    select f.id, f.owner_id, f.due_at, f.note,
           l.name as lead_name
      from public.sales_follow_ups f
      join public.sales_leads l on l.id = f.lead_id
      join public.profiles p on p.id = f.owner_id
     where f.done_at is null
       and f.reminded_at is null
       and f.due_at <= now()
       and p.status = 'active'
     order by f.due_at
     limit 200
  loop
    v_body := format(
      'Follow up with %s%s.',
      coalesce(nullif(btrim(r.lead_name), ''), 'your lead'),
      case when r.note is not null and btrim(r.note) <> ''
        then ' · ' || left(btrim(r.note), 120)
        else ''
      end
    );

    perform public.emit_event(
      'sales_follow_up:' || r.id::text || ':reminder',
      'sales_follow_up_reminder',
      null,
      null,
      jsonb_build_object('*', jsonb_build_object('title', 'Follow-up due', 'body', v_body)),
      jsonb_build_object(
        'type', 'sales',
        'route', '/follow-ups',
        'followUpId', r.id,
        'recipientId', r.owner_id,
        'audience', 'sales_operator'
      )
    );

    update public.sales_follow_ups
       set reminded_at = now()
     where id = r.id;

    v_inserted := v_inserted + 1;
  end loop;

  return v_inserted;
end;
$$;

revoke all on function public.dispatch_sales_follow_up_reminders() from public;

do $outer$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid)
      from cron.job
     where jobname = 'sales-follow-up-reminders';

    perform cron.schedule(
      'sales-follow-up-reminders',
      '*/5 * * * *',
      $job$select public.dispatch_sales_follow_up_reminders();$job$
    );
  end if;
end
$outer$;

commit;
