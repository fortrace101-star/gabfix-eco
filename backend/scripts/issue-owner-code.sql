-- issue-owner-code.sql
-- Issue one Auth 2 owner access code and return it, for pasting into the Supabase SQL
-- editor (remote/hosted) or any SQL console. No psql variables, no bash, no pgcrypto
-- calls by hand: public.issue_owner_code() already generates the code, hashes it with
-- SHA-256, formats it as GBX-XXXX-XXXX-XXXX-XXXX-XXXX and inserts the row.
--
-- Unlike setup-remote-owner-code.sql (which takes a pre-computed hash and prints the
-- code with \echo), this file is pure SQL, so the result grid shows the plain code in
-- the `owner_code` column. Show it once, out of band, and do not save the output.
--
-- Prerequisite: migration 20261207120000_owner_access_codes.sql is applied, so
-- public.owner_access_codes and public.issue_owner_code() exist.
--
-- Usage: edit p_surface / p_label below, then run the whole file.
--   p_surface : 'signup' (first owner) or 'recovery' (existing owner regains access)
--   p_label   : free-text audit note, e.g. 'initial admin' or 'owner - recovery'
--
-- The database stores only the hash. This SELECT is the only place the plain code
-- appears; revisiting it later returns rows without the code, because code_format in
-- the table is the stored copy of the formatted code, and that is what is shown here.
-- Treat the grid result as the secret.
--
-- Single use, expires 24 hours after it is issued.

select
    owner_code_id,
    code_format as owner_code,      -- the plain code: hand this to the owner, show once
    surface,
    audit_note,
    created_at,
    expires_at,
    status
from public.issue_owner_code('signup', 'initial admin');

-- To re-run with different parameters, change the two literal arguments above:
--   from public.issue_owner_code('recovery', 'owner - recovery');
--
-- Check what is still open (no plain code shown, by design):
--   select owner_code_id, surface, created_at, expires_at, status, audit_note
--   from public.owner_codes_overview
--   where status = 'open';
--
-- Revoke a live code (needs the hash, which the overview lists):
--   select public.revoke_owner_code('<code_hash>', '<reason>');
