-- Support page redesign (support.md §5.1, §5.2).
--
-- Tickets had no desk read marker: a brand-new ticket looked the same as one
-- answered yesterday, and the page's attention tiles could not count it. Add
-- `support_tickets.last_read_by_staff_at` with the same meaning as the chat
-- marker, make a desk reply stamp it, stop customers from clearing it, and
-- stream both ticket tables through Realtime so the console updates itself.

alter table public.support_tickets
  add column if not exists last_read_by_staff_at timestamptz;

-- Backfill: resolved tickets and tickets whose last message came from staff are
-- read. A ticket whose last message is from the customer stays null (shows NEW).
update public.support_tickets t
   set last_read_by_staff_at = t.last_message_at
 where t.status = 'resolved'
    or (
      select m.sender_id <> t.customer_id
        from public.support_ticket_messages m
       where m.ticket_id = t.id
       order by m.created_at desc
       limit 1
    ) is true;

-- A desk reply counts as read and moves the ticket to in progress; a customer
-- reply reopens a resolved ticket and leaves the desk marker untouched.
create or replace function public.touch_support_ticket()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.support_tickets
     set last_message_at = new.created_at,
         status = case
           when public.is_desk() then 'in_progress'
           when status = 'resolved' then 'open'
           else status
         end,
         last_read_by_staff_at = case
           when public.is_desk() then new.created_at
           else last_read_by_staff_at
         end,
         updated_at = now()
   where id = new.ticket_id;
  return new;
end;
$$;

-- Only the desk may move the ticket marker: the RLS update policy lets a
-- customer update their own ticket row, so reset the marker for non-desk writes.
create or replace function public.guard_support_ticket_read_marker()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not public.is_desk() then
    new.last_read_by_staff_at := old.last_read_by_staff_at;
  end if;
  return new;
end;
$$;

drop trigger if exists support_tickets_guard_read_marker on public.support_tickets;
create trigger support_tickets_guard_read_marker
  before update on public.support_tickets
  for each row execute function public.guard_support_ticket_read_marker();

-- The chat table has the same customer-writable policy; guard its marker too.
create or replace function public.guard_support_conversation_read_marker()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not public.is_desk() then
    new.last_read_by_staff_at := old.last_read_by_staff_at;
  end if;
  return new;
end;
$$;

drop trigger if exists support_conversations_guard_read_marker on public.support_conversations;
create trigger support_conversations_guard_read_marker
  before update on public.support_conversations
  for each row execute function public.guard_support_conversation_read_marker();

-- Realtime: the console must hear about new tickets and ticket messages.
do $$
declare
  v_table text;
  v_tables text[] := array['support_tickets', 'support_ticket_messages'];
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  foreach v_table in array v_tables loop
    execute format('alter table public.%I replica identity full', v_table);

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;
