#!/bin/bash
set -a
cd backend/supabase && . ./.env.local && set +a

ADMIN_TOKEN=$(cat /tmp/admin-token.txt)
echo "admin_token_len=${#ADMIN_TOKEN}"

echo "=== createSignedUrls ==="
curl -s -X POST "http://127.0.0.1:54321/storage/v1/hooks/createSignedUrls" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"bucketName":"booking-media","paths":["8cfbcd96-4ce3-45b2-8350-327f02bed6ad/049e583f-8fc4-4475-aa87-6130edac9ed8.jpg"],"expiresIn":3600}' 2>&1
echo

echo "=== test signed URL ==="
SIGNED=$(curl -s -X POST "http://127.0.0.1:54321/storage/v1/hooks/createSignedUrls" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"bucketName":"booking-media","paths":["8cfbcd96-4ce3-45b2-8350-327f02bed6ad/049e583f-8fc4-4475-aa87-6130edac9ed8.jpg"],"expiresIn":3600}' 2>&1 | grep -o '"signedUrl":"[^"]*"' | cut -d'"' -f4)
if [ -n "$SIGNED" ]; then
  echo "signed URL: $SIGNED"
  curl -s -o /dev/null -w "HTTP %{http_code}\n" "$SIGNED" 2>&1
else
  echo "no signed URL returned"
fi
