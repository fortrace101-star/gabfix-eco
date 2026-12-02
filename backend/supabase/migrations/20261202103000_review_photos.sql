-- B5 — Review photos: the rate screen has always let a customer attach up to three
-- photos, but they only ever reached local storage. This adds
--
--   1. `reviews.photo_paths` — storage paths for the photos on a service rating,
--   2. the private `review-media` bucket those paths live in (the API signs uploads
--      and short-lived reads with the service role, so no object policies are needed
--      and the bucket stays unreachable without a signed link).
--
-- Paths are `<profile_id>/<booking_id>/<uuid>.<ext>`, which is exactly what the review
-- route checks before it accepts a path.

alter table public.reviews
  add column photo_paths text[] not null default '{}';

create index reviews_photo_paths_idx on public.reviews using gin (photo_paths)
  where cardinality(photo_paths) > 0;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'review-media', 'review-media', false, 5242880,
  array['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;
