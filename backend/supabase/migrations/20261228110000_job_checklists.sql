-- Trade checklists for jobs (ERP redesign, Phase 5).
--
-- Inspections already carry a checklist in `inspections.checklist`. Jobs did not.
-- This adds a short checklist per trade skill and stores one answer per item for
-- a booking. The first pilot trade is pest control: five ticks and one re-entry
-- time the customer may see.

create table public.job_checklist_items (
  id uuid primary key default gen_random_uuid(),
  skill_id uuid not null references public.skills (id) on delete cascade,
  label text not null,
  kind text not null default 'check' check (kind in ('check', 'text')),
  position int not null default 0,
  active boolean not null default true,
  customer_visible boolean not null default false,
  created_at timestamptz not null default now(),
  unique (skill_id, label)
);

create table public.job_checklist_answers (
  booking_id uuid not null references public.bookings (id) on delete cascade,
  item_id uuid not null references public.job_checklist_items (id) on delete cascade,
  value text not null,
  answered_by uuid not null default auth.uid(),
  answered_at timestamptz not null default now(),
  primary key (booking_id, item_id)
);

alter table public.job_checklist_items enable row level security;
alter table public.job_checklist_answers enable row level security;

create policy "checklist items read" on public.job_checklist_items
  for select to authenticated using (true);

create policy "checklist answers read" on public.job_checklist_answers
  for select to authenticated
  using (public.is_desk() or public.is_assigned_technician(booking_id));

-- Customers can read only the answers marked for them, on their own booking.
create policy "checklist answers customer read" on public.job_checklist_answers
  for select to authenticated
  using (
    public.owns_booking(booking_id)
    and exists (
      select 1 from public.job_checklist_items i
      where i.id = item_id and i.customer_visible
    )
  );

create policy "checklist answers insert" on public.job_checklist_answers
  for insert to authenticated
  with check (public.is_assigned_technician(booking_id) and answered_by = auth.uid());

create policy "checklist answers update" on public.job_checklist_answers
  for update to authenticated
  using (public.is_assigned_technician(booking_id))
  with check (public.is_assigned_technician(booking_id) and answered_by = auth.uid());

grant select on public.job_checklist_items to authenticated;
grant select, insert, update on public.job_checklist_answers to authenticated;

-- The checklist for one booking, matched through the booked services' skills.
-- The caller's role decides what is returned: desk staff and assigned techs see
-- every item; a customer sees only the items marked customer_visible.
create or replace function public.booking_checklist(p_booking uuid)
returns table (
  item_id uuid,
  label text,
  kind text,
  "position" int,
  customer_visible boolean,
  value text,
  answered_at timestamptz
)
language sql
stable
set search_path = public, pg_temp
as $$
  select
    i.id as item_id,
    i.label,
    i.kind,
    i.position,
    i.customer_visible,
    a.value,
    a.answered_at
  from public.job_checklist_items i
  left join public.job_checklist_answers a
    on a.booking_id = p_booking and a.item_id = i.id
  where i.active
    and i.skill_id in (
      select ss.skill_id
      from public.booking_items bi
      join public.service_skills ss on ss.service_id = bi.service_id
      where bi.booking_id = p_booking
    )
    and (
      public.is_desk()
      or public.is_assigned_technician(p_booking)
      or (i.customer_visible and public.owns_booking(p_booking))
    )
  order by i.position, i.label;
$$;

revoke all on function public.booking_checklist(uuid) from public;
grant execute on function public.booking_checklist(uuid) to authenticated;

comment on function public.booking_checklist(uuid) is
  'Checklist items for a booking, matched by the skills of its booked services, with saved answers.';

-- Pilot trade: pest control. The re-entry time is the one answer customers see.
insert into public.job_checklist_items (skill_id, label, kind, position, customer_visible)
select sk.id, v.label, v.kind, v.position, v.customer_visible
from public.skills sk
cross join (values
  ('Customer told what to expect', 'check', 1, false),
  ('Area inspected and pest confirmed', 'check', 2, false),
  ('Food, water and utensils covered or stored', 'check', 3, false),
  ('Treatment applied to every affected area', 'check', 4, false),
  ('Warning notice given to the customer', 'check', 5, false),
  ('Re-entry time (hours)', 'text', 6, true)
) as v(label, kind, position, customer_visible)
where sk.name = 'pest'
on conflict (skill_id, label) do nothing;
