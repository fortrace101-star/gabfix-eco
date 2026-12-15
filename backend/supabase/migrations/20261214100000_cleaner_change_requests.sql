-- P17 “Request a different cleaner”.
-- The customer asks for another cleaner on a recurring plan. The desk decides, and the
-- request covers every visit of the plan. The plan keeps its current cleaner until then.

create table if not exists public.cleaner_change_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  -- Roster reference the app shows. The roster is not a profiles row yet, so this is text.
  preferred_cleaner_ref text,
  preferred_cleaner_name text,
  -- Every request covers each visit of the plan. Kept as a column so a later single-visit
  -- request can be added without a second table.
  scope text not null default 'all_visits',
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint cleaner_change_requests_scope_check check (scope in ('all_visits', 'next_visit'))
);

create index if not exists cleaner_change_requests_booking_idx
  on public.cleaner_change_requests (booking_id, created_at desc);

-- One open request per booking, so the desk sees a single row to answer.
create unique index if not exists cleaner_change_requests_one_pending_idx
  on public.cleaner_change_requests (booking_id)
  where status = 'pending';

alter table public.cleaner_change_requests enable row level security;

create policy "cleaner requests read own or desk"
  on public.cleaner_change_requests for select to authenticated
  using (customer_id = public.my_profile_id() or public.is_desk());

create policy "cleaner requests insert own"
  on public.cleaner_change_requests for insert to authenticated
  with check (customer_id = public.my_profile_id());

create policy "cleaner requests delete own"
  on public.cleaner_change_requests for delete to authenticated
  using (customer_id = public.my_profile_id() and status = 'pending');

create policy "cleaner requests decide"
  on public.cleaner_change_requests for update to authenticated
  using (public.is_desk())
  with check (public.is_desk());

-- Tell the desk when a customer asks for another cleaner.
create or replace function public.notify_cleaner_change_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reference text;
  v_name text;
begin
  select b.reference, nullif(btrim(p.full_name), '')
    into v_reference, v_name
  from public.bookings b
  left join public.profiles p on p.id = new.customer_id
  where b.id = new.booking_id;

  perform public.notify_admins(
    'Cleaner change requested',
    format(
      '%s%s asks for %s on every visit.',
      coalesce(v_reference, 'Booking'),
      case when v_name is not null then ' · ' || v_name else '' end,
      coalesce(new.preferred_cleaner_name, 'another cleaner')
    ),
    'booking',
    jsonb_build_object(
      'type', 'cleaner_request',
      'requestId', new.id,
      'bookingId', new.booking_id,
      'reference', v_reference
    ),
    new.customer_id
  );

  return new;
end;
$$;

revoke all on function public.notify_cleaner_change_request() from public;

drop trigger if exists cleaner_change_requests_notify on public.cleaner_change_requests;
create trigger cleaner_change_requests_notify
  after insert on public.cleaner_change_requests
  for each row execute function public.notify_cleaner_change_request();
