-- 20261219110000_realtime_cancellation_feedback.sql
-- Additive: put cancellation_requests and booking_feedback in the Realtime
-- publication so the Overview and desk queues refresh when a customer requests
-- a cancellation or leaves feedback. Set replica identity full (required for
-- filtered UPDATE/DELETE events).

alter table public.cancellation_requests replica identity full;
alter table public.booking_feedback replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'cancellation_requests'
  ) then
    alter publication supabase_realtime add table public.cancellation_requests;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'booking_feedback'
  ) then
    alter publication supabase_realtime add table public.booking_feedback;
  end if;
end $$;
