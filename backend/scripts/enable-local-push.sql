-- Point the local stack's notification pipeline at the local Edge Functions.
--
-- `supabase db reset` seeds push_settings with the hosted project URLs while the
-- webhook secret is generated fresh for the local database, so triggers sent
-- local notifications to production and got 401. Run this once after a reset:
--
--   docker exec -i supabase_db_backend psql -U postgres -d postgres \
--     < backend/scripts/enable-local-push.sql
--
-- Do NOT run this against the hosted project: there the URLs are correct.

update public.push_settings
   set function_url = 'http://kong:8000/functions/v1/push-dispatch',
       receipts_url = 'http://kong:8000/functions/v1/push-receipts',
       enabled = true,
       updated_at = now()
 where id = true;
