-- setup-remote-owner-code.sql
-- Remote (production) bootstrap for an Auth 2 admin code.
--
-- This is the file designed to run directly against the hosted database.
-- It assumes the migration 20261207120000_owner_access_codes.sql has already
-- been applied there, so owner_access_codes, revoke_owner_code() and
-- owner_codes_overview exist.
--
-- The operator must:
--   1. Generate a 20-character alphanumeric string locally (do NOT paste it into
--      any log, chat, or command history).
--   2. Format it as GBX-XXXX-XXXX-XXXX-XXXX-XXXX (GBX- plus five groups of four).
--   3. Compute the SHA-256 of the RAW 20-char string (not the formatted one).
--   4. Run this script with the parameters below.
--
-- Example invocation (operator computes the values first):
--   psql "$DATABASE_URL" \
--     -v code_hash=27d75c489377f7de958b5ac50df425783d48c2da79623e77075de8718f1eb273 \
--     -v surface=signup \
--     -v label='initial admin' \
--     -v code_format=GBX-eef5-1244-b1d4-6bdd-693d \
--     -f backend/scripts/setup-remote-owner-code.sql
--
-- code_format must match GBX- followed by five groups of four alphanumerics, or the
-- owner_code_code_format_check constraint rejects the insert.
--
-- The plain code (code_format) is handed to the admin out of band. The database
-- never stores it; it only keeps code_hash.

-- Abort on the first error. Without this psql keeps going after a rejected insert and
-- still prints the plain code, which reads like success on a production run.
\set ON_ERROR_STOP on

\set code_hash `echo :code_hash`
\set surface `echo :surface`
\set label `echo :label`
\set code_format `echo :code_format`

begin;

insert into public.owner_access_codes (code_hash, surface, audit_note, expires_at, code_format)
    values (:'code_hash', :'surface', :'label', now() + interval '24 hours', :'code_format')
returning owner_code_id;

\echo
\echo Plain owner code (show once; not stored in the database):
\echo :code_format

commit;

\echo
\echo Note: this code is single-use and expires in 24 hours.
\echo To view later:  select * from public.owner_codes_overview where status = 'open';
\echo To revoke:     select public.revoke_owner_code(':'code_hash', ':'label');
