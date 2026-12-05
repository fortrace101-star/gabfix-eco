#!/bin/bash
set -a
cd backend/supabase && . ./.env.local && set +a
TOKEN=$(cat /tmp/customer-token.txt)
API="http://127.0.0.1:54321/functions/v1/api"
BOOKING_REF="GBX-7QQHT9VA57"

echo "=== getting media upload targets ==="
TARGETS=$(curl -s -X POST "$API/bookings/$BOOKING_REF/media/targets" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"items":[{"kind":"image","mimeType":"image/jpeg","bytes":70,"clientId":"photo-1"}]}')
echo "$TARGETS"

MEDIA_ID=$(echo "$TARGETS" | grep -o '"mediaId":"[^"]*"' | head -1 | cut -d'"' -f4)
UPLOAD_URL=$(echo "$TARGETS" | grep -o '"uploadUrl":"[^"]*"' | head -1 | cut -d'"' -f4)

echo "media_id=$MEDIA_ID"
echo "upload_url=$UPLOAD_URL"

if [ -n "$UPLOAD_URL" ]; then
  echo "=== PUTting photo to signed URL ==="
  curl -s -X PUT "$UPLOAD_URL" \
    -H "Content-Type: image/jpeg" \
    -H "x-upsert: false" \
    --data-binary @/tmp/test-photo.jpg \
    2>&1 | head -c 200
  echo
fi

echo "=== completing media upload ==="
if [ -n "$MEDIA_ID" ]; then
  curl -s -X POST "$API/bookings/$BOOKING_REF/media/$MEDIA_ID/complete" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"bytesUploaded":70,"clientId":"photo-1"}' \
    2>&1 | head -c 400
  echo
fi

echo "=== listing booking media ==="
curl -s "$API/bookings/$BOOKING_REF/media" \
  -H "Authorization: Bearer $TOKEN" \
  2>&1 | head -c 400
