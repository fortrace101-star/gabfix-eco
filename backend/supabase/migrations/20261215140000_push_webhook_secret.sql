-- Notifs & State — Phase 2 follow-up: require the shared webhook secret.
--
-- The database generates the secret once and stores it in `push_settings`
-- (no literal secret in the repo). The triggers already send it as
-- `x-push-secret`; `push-dispatch` and `push-receipts` read it from
-- `push_settings` and reject calls without it.

update public.push_settings
   set webhook_secret = encode(extensions.gen_random_bytes(24), 'hex'),
       updated_at = now()
 where id = true
   and coalesce(webhook_secret, '') = '';
