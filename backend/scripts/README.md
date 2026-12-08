# Owner code bootstrap

`setup-remote-owner-code.sql` is the file we carry to the remote (production) database.
It inserts one Auth 2 owner code and prints the plain code once. It takes its values as
psql variables:

```
psql "$DATABASE_URL" \
  -v code_hash=<sha256 of the raw 20 chars> \
  -v surface=signup \
  -v label='initial admin' \
  -v code_format=GBX-XXXX-XXXX-XXXX-XXXX-XXXX \
  -f backend/scripts/setup-remote-owner-code.sql
```

`issue-owner-code.sh` is a local wrapper around that same script. It generates the code,
formats it, computes the SHA-256, and passes all four values, so a local operator never
hashes by hand. Local use only.

Prerequisite: the migration `20261207120000_owner_access_codes.sql` must already be applied,
so `public.owner_access_codes`, `owner_codes_overview` and `revoke_owner_code()` exist.

The database never stores the plain code; it keeps only `code_hash`. `code_format` must
match `GBX(-[A-Za-z0-9]{4}){5}`, which `owner_code_code_format_check` enforces. Codes are
single-use and expire 24 hours after issue.
