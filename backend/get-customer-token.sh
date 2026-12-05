#!/bin/bash
set -a
cd backend/supabase && . ./.env.local && set +a

# Sign in as customer
echo "=== signing in as customer ==="
TOKEN=$(curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "Content-Type: application/json" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -d "{\"email\":\"customer@gabfix.ug\",\"password\":\"gabfix2026\"}" | \
  grep -o '"access_token":"[^"]*"' | cut -d'"' -f4)

if [ -z "$TOKEN" ]; then
  echo "FAILED to get token"
  exit 1
fi

echo "token_len=${#TOKEN}"
echo "$TOKEN" > /tmp/customer-token.txt
echo "token saved to /tmp/customer-token.txt"

# Check customer profile
echo "=== customer profile ==="
curl -s "$SUPABASE_URL/rest/v1/profiles?select=id,full_name,phone,role&email=eq.customer@gabfix.ug" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $TOKEN" 2>&1
