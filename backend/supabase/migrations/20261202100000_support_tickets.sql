-- J1 — The client's ticket centre lived on the phone: `/help` created a `GBT-` ticket in
-- local storage, the customer could never get a real reply, and nothing reached the desk.
-- This adds
--
--   1. `support_tickets` — one row per ticket the customer sends, addressed by a
--      human-readable reference (`GBT-XXXXXX`), the category, the optional booking and
--      the status the app shows (open / in progress / resolved),
--   2. `support_ticket_messages` — the thread, including replies from the desk,
--   3. ownership-scoped RLS so a customer only ever sees their own tickets and messages.
--
-- `support_conversations` stays the single always-open chat thread; tickets are the
-- structured requests that no longer fit a chat message. Screenshot attachments still
-- stay on the device until the upload target is decided (Open item 23).

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique
    default ('GBT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  category text not null default 'general'
    check (category in ('general', 'booking', 'payments', 'account', 'cleaner', 'app')),
  subject text not null check (length(btrim(subject)) between 4 and 80),
  booking_id uuid references public.bookings (id) on delete set null,
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'resolved')),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index support_tickets_customer_idx
  on public.support_tickets (customer_id, last_message_at desc);
create index support_tickets_status_idx
  on public.support_tickets (status, last_message_at desc);

create table public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  sender_id uuid not null references public.profiles (id),
  body text not null check (length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index support_ticket_messages_ticket_idx
  on public.support_ticket_messages (ticket_id, created_at);

create trigger support_tickets_audit
  after insert or update or delete on public.support_tickets
  for each row execute function public.audit_row();

create trigger support_tickets_touch_updated_at
  before update on public.support_tickets
  for each row execute function public.touch_updated_at();

-- A message bumps its ticket so the desk inbox orders correctly, and moves the status:
-- a desk reply is in progress, a customer reply reopens a resolved ticket.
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
         updated_at = now()
   where id = new.ticket_id;
  return new;
end;
$$;

create trigger support_ticket_messages_touch_ticket
  after insert on public.support_ticket_messages
  for each row execute function public.touch_support_ticket();

-- RLS -------------------------------------------------------------------------

create or replace function public.can_view_ticket(p_ticket uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.support_tickets t
    where t.id = p_ticket
      and (t.customer_id = public.my_profile_id() or public.is_desk())
  );
$$;

revoke all on function public.can_view_ticket(uuid) from public;
grant execute on function public.can_view_ticket(uuid) to authenticated;

alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;

create policy "tickets read own or desk"
  on public.support_tickets for select to authenticated
  using (customer_id = public.my_profile_id() or public.is_desk());

create policy "tickets create own"
  on public.support_tickets for insert to authenticated
  with check (customer_id = public.my_profile_id() or public.is_desk());

create policy "tickets update own or desk"
  on public.support_tickets for update to authenticated
  using (customer_id = public.my_profile_id() or public.is_desk())
  with check (customer_id = public.my_profile_id() or public.is_desk());

create policy "ticket messages read"
  on public.support_ticket_messages for select to authenticated
  using (public.can_view_ticket(ticket_id));

create policy "ticket messages insert"
  on public.support_ticket_messages for insert to authenticated
  with check (
    sender_id = public.my_profile_id()
    and public.can_view_ticket(ticket_id)
  );
