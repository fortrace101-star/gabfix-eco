-- GabFix Script C: create the in-app Laundry service with the poster prices.
-- Run ONLY after migration 20270102100000 is applied and the new app is released.
-- One transaction. Running it twice changes nothing.

begin;

create temporary table poster (n int, grp text, name text, price int) on commit drop;
insert into poster values
    (1, 'Men''s Wear', 'Suit 2 pieces', 20000),
    (2, 'Men''s Wear', 'Suit 3 pieces', 25000),
    (3, 'Men''s Wear', 'Trousers', 5000),
    (4, 'Men''s Wear', 'Jeans', 6000),
    (5, 'Men''s Wear', 'Linen Trouser', 10000),
    (6, 'Men''s Wear', 'Shirts', 6000),
    (7, 'Men''s Wear', 'Linen Shirts', 8000),
    (8, 'Men''s Wear', 'Coats', 10000),
    (9, 'Men''s Wear', 'Trench', 10000),
    (10, 'Men''s Wear', 'Kanzu', 8000),
    (11, 'Men''s Wear', 'Jackets', 10000),
    (12, 'Men''s Wear', 'Nigerian costume', 20000),
    (13, 'Men''s Wear', 'Shorts', 6000),
    (14, 'Men''s Wear', 'Socks (pair)', 2000),
    (15, 'Men''s Wear', 'Sweater', 5000),
    (16, 'Men''s Wear', 'Tie', 3000),
    (17, 'Men''s Wear', 'T-shirt', 5000),
    (18, 'Men''s Wear', 'Track suit', 12000),
    (19, 'Men''s Wear', 'Boxers', 4000),
    (20, 'Men''s Wear', 'Vests', 3000),
    (21, 'Men''s Wear', 'Graduation Gown', 15000),
    (22, 'Women''s Wear', 'Ladies suit', 15000),
    (23, 'Women''s Wear', 'Trouser', 8000),
    (24, 'Women''s Wear', 'Coat', 8000),
    (25, 'Women''s Wear', 'Trench', 10000),
    (26, 'Women''s Wear', 'Dress', 8000),
    (27, 'Women''s Wear', 'Linen Blouse', 6000),
    (28, 'Women''s Wear', 'Gomesi Bridal', 20000),
    (29, 'Women''s Wear', 'Gomesi Normal', 10000),
    (30, 'Women''s Wear', 'Mushanana', 15000),
    (31, 'Women''s Wear', 'Blouse/Tops', 4000),
    (32, 'Women''s Wear', 'Skirts', 5000),
    (33, 'Women''s Wear', 'Kitenge', 10000),
    (34, 'Women''s Wear', 'Muslim wear', 10000),
    (35, 'Women''s Wear', 'Nigerian/Indian wear', 20000),
    (36, 'Women''s Wear', 'Linen suit', 20000),
    (37, 'Women''s Wear', 'Gowns', 50000),
    (38, 'Women''s Wear', 'Changing dress', 30000),
    (39, 'Women''s Wear', 'Gomesi belt', 7000),
    (40, 'Women''s Wear', 'Graduation Gown', 15000),
    (41, 'Children''s', 'Kids suit 3 pieces', 15000),
    (42, 'Children''s', 'Junior suit', 10000),
    (43, 'Children''s', 'Dress', 4000),
    (44, 'Children''s', 'Shirt', 4000),
    (45, 'Children''s', 'Trouser', 4000),
    (46, 'Bedding', 'Bed Sheets', 10000),
    (47, 'Bedding', 'Pillow Cases', 3000),
    (48, 'Bedding', 'Duvet Big', 25000),
    (49, 'Bedding', 'Duvet Medium', 20000),
    (50, 'Bedding', 'Duvet Small', 18000),
    (51, 'Bedding', 'Pillow', 8000),
    (52, 'Bedding', 'Bathrobes', 6000),
    (53, 'Home Textiles', 'Curtains Large', 20000),
    (54, 'Home Textiles', 'Curtains Medium', 15000),
    (55, 'Home Textiles', 'Carpets Large', 70000),
    (56, 'Home Textiles', 'Carpets Medium', 50000),
    (57, 'Home Textiles', 'Carpets Small', 30000),
    (58, 'Home Textiles', 'Table cloth', 12000),
    (59, 'Home Textiles', 'Sofa covers', 10000),
    (60, 'Shoes', 'Sneakers', 10000),
    (61, 'Shoes', 'Canvas', 12000),
    (62, 'Shoes', 'School Shoes', 7000),
    (63, 'Shoes', 'Sports Shoes', 10000),
    (64, 'Shoes', 'Boots', 7000),
    (65, 'Shoes', 'Sandals', 4000);

do $$
declare v_category uuid; v_service uuid;
begin
  if exists (select 1 from public.services where slug = 'laundry') then
    raise exception 'The laundry service already exists. Nothing was changed.';
  end if;
  select category_id into strict v_category from public.services where slug = 'curtains-cleaning';

  insert into public.services
    (category_id, slug, name, description, pricing_type, price, duration_minutes, active,
     hero_icon, items_title, booking_mode, express_percent)
  values (v_category, 'laundry', 'Laundry & Dry Cleaning',
    'Wash, dry cleaning, folding and ironing. Free pickup and delivery in Kampala.',
    'fixed', 2000, 60, true, 'sparkles', 'Choose your items', 'pickup', 20)
  returning id into v_service;

  insert into public.service_options
    (service_id, name, group_name, price, duration_minutes, max_quantity, display_order, active)
  select v_service, name, grp, price, 1, 50, n, true from poster;

  insert into public.service_skills (service_id, skill_id)
  select v_service, ss.skill_id from public.service_skills ss
    join public.services s on s.id = ss.service_id where s.slug = 'curtains-cleaning';

  insert into public.service_form_definitions (service_id, version, is_current, schema)
  values (v_service, 1, true, '{
    "id":"laundry","version":1,"heading":"Your laundry","layout":"single","mediaRequired":false,
    "booking":{"details":{"showFrequency":false,"showMaterials":false},"extras":{"enabled":false,"items":[]}},
    "sections":[{"id":"notes","title":"Notes","fields":[
      {"id":"care","type":"textarea","label":"Stains or special care","required":false}]}]}'::jsonb);
end $$;

commit;

select group_name, count(*) as items, min(o.price) as cheapest, max(o.price) as dearest
  from public.service_options o join public.services s on s.id = o.service_id
 where s.slug = 'laundry' group by group_name order by min(display_order);
