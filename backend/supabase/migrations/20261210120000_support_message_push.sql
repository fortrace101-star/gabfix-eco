-- Support chat had no push. The console writes replies straight to
-- `support_messages` (no API call), and only `booking_messages` had a notify
-- trigger, so a technician could answer a customer and the phone stayed silent
-- even with a live `device_tokens` row.
--
-- Mirrors `notify_booking_message()`: a push only, no row in the Alerts list —
-- the conversation itself is the record. A customer's own message is skipped;
-- the console already surfaces it in-app.

create or replace function public.notify_support_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conversation public.support_conversations;
  v_sender text;
  v_title text;
  v_body text;
begin
  select * into v_conversation
  from public.support_conversations
  where id = new.conversation_id;

  if v_conversation.id is null then
    return new;
  end if;

  if new.sender_id = v_conversation.customer_id then
    return new;
  end if;

  select nullif(btrim(p.full_name), '') into v_sender
  from public.profiles p
  where p.id = new.sender_id;

  v_title := format('%s · Support', coalesce(v_sender, 'Gabfix'));
  v_body := left(btrim(new.body), 140);

  perform public.queue_expo_push(
    v_conversation.customer_id,
    v_title,
    v_body,
    jsonb_build_object(
      'type', 'support',
      'conversationId', v_conversation.id,
      'reference', v_conversation.reference
    )
  );

  return new;
end;
$$;

drop trigger if exists support_messages_notify on public.support_messages;
create trigger support_messages_notify
  after insert on public.support_messages
  for each row execute function public.notify_support_message();
