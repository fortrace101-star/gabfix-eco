-- Which part of the uploaded service photo the app keeps in view when it crops
-- the photo to a card. Null keeps the card default (top).
alter table public.services
  add column if not exists image_focus text;

alter table public.services
  drop constraint if exists services_image_focus_check;

alter table public.services
  add constraint services_image_focus_check
  check (image_focus is null or image_focus in ('top', 'center', 'bottom'));
