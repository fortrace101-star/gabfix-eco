-- Notifs & State — session 6 follow-up: every new notification carries `section`.
--
-- `emit_event` wrote `type`, `route` and ids, but not `section`. This replaces
-- the helper (additive migration, no edits to already-applied files) and fixes
-- existing rows that the first back-fill missed because `notifications.type`
-- stores the app data type (`booking`, `cash`, `support`, ...), not the event
-- type (`booking_updated`, `cash_handover`, ...).

begin;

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
    else 'booking'
  end;

  -- Every notification row and push carries the part of the target page it is
  -- about. Chat has no section (the thread is the whole screen).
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

-- Back-fill rows that still have no section, using the data type they store.
update public.notifications n
   set data = n.data || jsonb_build_object(
         'section',
         public.push_section(coalesce(n.data ->> 'type', ''), n.data)
       )
 where coalesce(n.data ->> 'section', '') = ''
   and public.push_section(coalesce(n.data ->> 'type', ''), n.data) is not null;

commit;
