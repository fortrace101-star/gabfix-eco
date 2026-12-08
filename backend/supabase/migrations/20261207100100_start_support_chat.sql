-- F10: one atomic helper for a desk-started chat.
--
-- `support_conversations.customer_id` is unique, so two inserts (or a race with the
-- customer opening their own chat) would fail. This function reuses the single row:
-- an active thread is returned untouched so the desk jumps into it instead of sending
-- a duplicate message; a resolved or empty row is reopened before the first message.

create or replace function public.start_support_chat(
  p_customer uuid,
  p_message  text,
  p_category public.support_category default 'other',
  p_subject  text default null
)
returns table (conversation_id uuid, reference text, created boolean, sent boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := public.my_profile_id();
  v_body  text := btrim(coalesce(p_message, ''));
  v_conv  public.support_conversations;
  v_new   boolean := false;
  v_has   boolean;
begin
  if not public.is_desk() then
    raise exception 'only the support desk can start a chat' using errcode = '42501';
  end if;
  if v_body = '' then
    raise exception 'write the first message before starting the chat' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_customer) then
    raise exception 'customer not found' using errcode = 'P0002';
  end if;

  insert into public.support_conversations (customer_id, category, subject)
  values (p_customer, p_category, nullif(btrim(coalesce(p_subject, '')), ''))
  on conflict (customer_id) do nothing
  returning * into v_conv;

  v_new := v_conv.id is not null;

  if not v_new then
    select * into v_conv from public.support_conversations
    where customer_id = p_customer for update;

    select exists (select 1 from public.support_messages sm where sm.conversation_id = v_conv.id) into v_has;

    -- Already an active chat: do not send, tell the caller so it can open that chat instead.
    if v_has and v_conv.status <> 'resolved' then
      return query select v_conv.id, v_conv.reference, false, false;
      return;
    end if;

    -- Resolved or empty: reuse the single row for this customer.
    update public.support_conversations
       set status = 'open',
           category = p_category,
           subject = coalesce(nullif(btrim(coalesce(p_subject, '')), ''), subject)
     where id = v_conv.id;
  end if;

  insert into public.support_messages (conversation_id, sender_id, body)
  values (v_conv.id, v_actor, v_body);
  -- `touch_support_conversation` sets last_message_at and moves the status to
  -- 'waiting_on_customer' for a desk message; nothing more to do here.

  return query select v_conv.id, v_conv.reference, v_new, true;
end;
$$;

revoke all on function public.start_support_chat(uuid, text, public.support_category, text) from public;
grant execute on function public.start_support_chat(uuid, text, public.support_category, text) to authenticated;

comment on function public.start_support_chat(uuid, text, public.support_category, text) is
  'Start or reuse the single support conversation for a customer and send the desk first message. An active thread is returned with sent = false.';
