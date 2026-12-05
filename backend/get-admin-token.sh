#!/bin/bash
set -a
cd backend/supabase && . ./.env.local && set +a

echo "=== 1. login as admin ==="
LOGIN=$(curl -s -X POST "http://127.0.0.1:54321/functions/v1/api/staff/login" \
  -H "Content-Type: application/json" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
  -d '{"surface":"admin","email":"admin@gabfix.ug","password":"gabfix2026"}')
echo "$LOGIN"

DEBUG_CODE=$(echo "$LOGIN" | grep -o '"debugCode":"[^"]*"' | cut -d'"' -f4)
CHALLENGE_ID=$(echo "$LOGIN" | grep -o '"challengeId":"[^"]*"' | cut -d'"' -f4)
echo "debugCode=$DEBUG_CODE challengeId=$CHALLENGE_ID"

if [ -z "$DEBUG_CODE" ] || [ -z "$CHALLENGE_ID" ]; then
  echo "FAILED to parse login response"
  exit 1
fi

echo "=== 2. verify OTP ==="
VERIFY=$(curl -s -X POST "http://127.0.0.1:54321/functions/v1/api/staff/otp/verify" \
  -H "Content-Type: application/json" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
  -d "{\"challengeId\":\"$CHALLENGE_ID\",\"code\":\"$DEBUG_CODE\"}")
echo "$VERIFY"

ADMIN_TOKEN=$(echo "$VERIFY" | grep -o '"accessToken":"[^"]*"' | cut -d'"' -f4)
echo "admin_token_len=${#ADMIN_TOKEN}"

if [ -n "$ADMIN_TOKEN" ]; then
  echo "$ADMIN_TOKEN" > /tmp/admin-token.txt
  echo "admin token saved"
fi
