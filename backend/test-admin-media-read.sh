#!/bin/bash
set -a
cd backend/supabase && . ./.env.local && set +a

echo "=== 1. login as admin ==="
LOGIN=$(curl -s -X POST "http://127.0.0.1:54321/functions/v1/api/staff/login" \
  -H "Content-Type: application/json" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
  -d '{"surface":"admin","email":"admin@gabfix.ug","password":"gabfix2026"}')
echo "$LOGIN" | head -c 200
echo

DEBUG_CODE=$(echo "$LOGIN" | grep -o '"debugCode":"[^"]*"' | cut -d'"' -f4)
CHALLENGE_ID=$(echo "$LOGIN" | grep -o '"challengeId":"[^"]*"' | cut -d'"' -f4)
echo "debugCode=$DEBUG_CODE challengeId=$CHALLENGE_ID"

echo "=== 2. verify OTP ==="
VERIFY=$(curl -s -X POST "http://127.0.0.1:54321/functions/v1/api/staff/otp/verify" \
  -H "Content-Type: application/json" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
  -d "{\"challengeId\":\"$CHALLENGE_ID\",\"code\":\"$DEBUG_CODE\"}")
echo "$VERIFY" | head -c 200
echo

ADMIN_TOKEN=$(echo "$VERIFY" | grep -o '"accessToken":"[^"]*"' | cut -d'"' -f4)
echo "admin_token_len=${#ADMIN_TOKEN}"

echo "=== 3. test booking_media read as admin ==="
curl -s "http://127.0.0.1:54321/rest/v1/booking_media?select=id,booking_id,storage_path,status,kind&booking_id=eq.8cfbcd96-4ce3-45b2-8350-327f02bed6ad" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $ADMIN_TOKEN" 2>&1
echo

echo "=== 4. test createSignedUrls for booking-media ==="
curl -s "http://127.0.0.1:54321/rest/v1/storage/booking-media?select=name" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $ADMIN_TOKEN" 2>&1 | head -c 300
echo
