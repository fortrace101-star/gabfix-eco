-- Low-rating follow-up for the desk: mark a guest feedback row as followed up
-- so it drops out of the "Low ratings" queue on the Overview rail.

alter table public.booking_feedback
  add column if not exists followed_up_at timestamptz,
  add column if not exists followed_up_by uuid references public.profiles (id) on delete set null;

create index if not exists booking_feedback_followup_idx
  on public.booking_feedback (followed_up_at)
  where followed_up_at is null;

-- Desk staff may mark a feedback row as followed up (and reopen it by clearing).
drop policy if exists "guest feedback desk followup" on public.booking_feedback;
create policy "guest feedback desk followup" on public.booking_feedback
  for update to authenticated
  using (public.is_desk())
  with check (public.is_desk());