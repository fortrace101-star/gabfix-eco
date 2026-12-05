#!/bin/bash
set -a
cd backend/supabase && . ./.env.local && set +a
TOKEN=$(cat /tmp/customer-token.txt)
echo "=== service slugs ==="
curl -s "http://127.0.0.1:54321/functions/v1/api/services" \
  -H "Authorization: Bearer $TOKEN" 2>&1 | grep -o '"slug":"[^"]*"' | head -15
echo "=== home-clean service ==="
curl -s "http://127.0.0.1:54321/functions/v1/api/services/home-clean" \
  -H "Authorization: Bearer $TOKEN" 2>&1 | head -c 500
