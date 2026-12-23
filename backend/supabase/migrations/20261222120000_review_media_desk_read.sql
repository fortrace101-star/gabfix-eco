-- Desk read access to the private `review-media` bucket (S-3). The admin console
-- lists app reviews and needs short-lived signed links for the photos attached to
-- a service rating. The client app still reads them through the API with the
-- service role; the bucket stays private and unreachable without a signed link.

drop policy if exists "review media desk read" on storage.objects;

create policy "review media desk read"
  on storage.objects for select to authenticated
  using (bucket_id = 'review-media' and public.is_desk());
