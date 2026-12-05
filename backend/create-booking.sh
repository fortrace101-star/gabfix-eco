#!/bin/bash
set -a
cd backend/supabase && . ./.env.local && set +a
TOKEN=$(cat /tmp/customer-token.txt)
API="http://127.0.0.1:54321/functions/v1/api"

# Use a date tomorrow at 09:00 EAT
TOMORROW=$(date -u -d "tomorrow" +"%Y-%m-%d" 2>/dev/null || date -v+1d -u +"%Y-%m-%d" 2>/dev/null)
echo "booking date: $TOMORROW"

echo "=== creating booking ==="
curl -s -X POST "$API/bookings" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"serviceSlug\":\"home-clean\",\"schedule\":{\"dateISO\":\"$TOMORROW\",\"startTime\":\"09:00\"},\"location\":{\"street\":\"Kampala Road\",\"area\":\"Kampala\"}}" \
  2>&1 | head -c 600
