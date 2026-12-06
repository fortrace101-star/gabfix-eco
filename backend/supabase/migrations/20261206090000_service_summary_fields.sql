-- Booking.md Section 2.3: Service summary page new columns
-- Adds hero_icon, highlights, how_it_works, prep, duration_label, area_label, guarantee, cta_caption, cta_label

alter table public.services
  add column if not exists hero_icon text,
  add column if not exists highlights text[],
  add column if not exists how_it_works jsonb,
  add column if not exists prep text[],
  add column if not exists duration_label text,
  add column if not exists area_label text,
  add column if not exists guarantee text,
  add column if not exists cta_caption text,
  add column if not exists cta_label text;

comment on column public.services.hero_icon is 'Hero icon name for the service tile (lucide icon name)';
comment on column public.services.highlights is 'Good to know bullets, one per item (shown with ℹ)';
comment on column public.services.how_it_works is 'Array of up to 3 {title, body} steps for How it works section';
comment on column public.services.prep is 'Before we arrive bullets, one per item (shown with ☐)';
comment on column public.services.duration_label is 'Typical duration chip label';
comment on column public.services.area_label is 'Service area chip label';
comment on column public.services.guarantee is 'Guarantee line shown in a banner';
comment on column public.services.cta_caption is 'Footer caption shown left of the button';
comment on column public.services.cta_label is 'Footer button label';

-- Enable update of these columns as JSONB for how_it_works
grant update on table public.services to service_role;
