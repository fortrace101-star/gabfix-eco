-- Support replies arrive as "Gabfix Support", never as the staff member who
-- happened to answer. The in-app thread already labels staff that way
-- (client-app/src/store/messages.ts); this makes the push title match, so a
-- customer who saw "Daniel Cleaner · Support" sees "Gabfix Support" instead.
-- Booking-chat messages are untouched: those still arrive under the
-- technician's own name via notify_booking_message().

create or replace function public.notify_support_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conversation public.support_conversations;
  v_title text := 'Gabfix Support';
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
