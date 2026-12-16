-- 20261216140000_realtime_sales_laundry.sql
-- Additive: put the sales and laundry tables in the Realtime publication so
-- the ERP LiveProvider can refresh those screens without polling. Set
-- replica identity full (required for filtered UPDATE/DELETE events).

alter table public.sales_leads replica identity full;
alter table public.sales_proposals replica identity full;
alter table public.sales_follow_ups replica identity full;
alter table public.commission_entries replica identity full;

alter table public.laundry_orders replica identity full;
alter table public.laundry_order_events replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sales_leads'
  ) then
    alter publication supabase_realtime add table public.sales_leads;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sales_proposals'
  ) then
    alter publication supabase_realtime add table public.sales_proposals;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sales_follow_ups'
  ) then
    alter publication supabase_realtime add table public.sales_follow_ups;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'commission_entries'
  ) then
    alter publication supabase_realtime add table public.commission_entries;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'laundry_orders'
  ) then
    alter publication supabase_realtime add table public.laundry_orders;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'laundry_order_events'
  ) then
    alter publication supabase_realtime add table public.laundry_order_events;
  end if;
end $$;
