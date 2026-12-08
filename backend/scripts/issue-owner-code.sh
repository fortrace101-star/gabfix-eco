#!/usr/bin/env bash
# issue-owner-code.sh — developer helper for Auth 2 owner codes.
#
# Usage:
#   ./backend/scripts/issue-owner-code.sh --surface signup|recovery --label "initial owner"
#
# Shows the plain code ONCE, in-band, and never stores it in the database.
# The database stores only the SHA-256 hash.
#
# Requires: DATABASE_URL env var (postgres connection), psql client, sha256sum.
# Run with: DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
#            ./backend/scripts/issue-owner-code.sh --surface signup --label "first owner"
#
# Security: the plain code is emitted only to stdout, never to the database. Do not run
# where command output is captured or logged (Auth 2.md §7). Do not read the code from any
# log or temp file; the script does not write the plain code anywhere.
#
# This wrapper is for local developer use only. The remote (production) bootstrap uses
# backend/scripts/setup-remote-owner-code.sql directly, with the operator computing the
# hash offline from the same plain code before sending it to the database.

set -euo pipefail

usage() {
    echo "Usage: $0 --surface signup|recovery --label <label>"
    echo ""
    echo "Example:"
    echo "  DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:54322/postgres' \\"
    echo "    $0 --surface signup --label 'first owner'"
    exit 1
}

SURFACE=""
LABEL=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        --surface)
            SURFACE="$2"
            shift 2
            ;;
        --label)
            LABEL="$2"
            shift 2
            ;;
        *)
            echo "Unknown option: $1" >&2
            usage
            ;;
    esac
done

if [[ -z "$SURFACE" || -z "$LABEL" ]]; then
    usage
fi

if [[ "$SURFACE" != "signup" && "$SURFACE" != "recovery" ]]; then
    echo "Error: --surface must be 'signup' or 'recovery'." >&2
    exit 1
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
    echo "Error: DATABASE_URL environment variable is required." >&2
    exit 1
fi

# Generate a 20-character random alphanumeric code, formatted as GBX-XXXX-XXXX-XXXX-XXXX-XXXX.
# 256 random bytes yield ~60 alphanumerics, more than the 20 we keep. cut reads to end of
# input, so no stage is killed by SIGPIPE under `set -o pipefail`.
CODE_RAW=$(dd if=/dev/urandom bs=256 count=1 2>/dev/null | LC_ALL=C tr -dc 'A-Za-z0-9' | cut -c1-20)

if [[ ${#CODE_RAW} -ne 20 ]]; then
    echo "Error: could not generate a 20-character code (got ${#CODE_RAW})." >&2
    exit 1
fi

CODE_FORMAT="GBX-$(printf '%s' "$CODE_RAW" | sed -E 's/(.{4})(.{4})(.{4})(.{4})(.{4})/\1-\2-\3-\4-\5/')"
CODE_HASH=$(printf '%s' "$CODE_RAW" | sha256sum | cut -d' ' -f1)

# Run the same SQL file we intend to carry to the remote database, so a local run
# exercises the production statement. The wrapper exists only so a local operator
# does not have to compute the hash by hand before running psql.
psql "$DATABASE_URL" \
    -v "code_hash=$CODE_HASH" \
    -v "surface=$SURFACE" \
    -v "label=$LABEL" \
    -v "code_format=$CODE_FORMAT" \
    -f backend/scripts/setup-remote-owner-code.sql

echo ""
echo "To hand over: share $CODE_FORMAT with the owner via a secure out-of-band channel."
echo "To view later: select * from public.owner_codes_overview where status = 'open';"
echo "To revoke:     select public.revoke_owner_code('$CODE_HASH', '$LABEL');"
echo ""
echo "Note: This code is single-use and expires in 24 hours. It is shown only here, once."
echo "Do not save it in a log or command history."
