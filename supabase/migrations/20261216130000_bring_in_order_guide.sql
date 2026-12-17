-- =====================================================================
-- 3A-3: bring in the weekly order spreadsheet, once.
--
-- Items come from the 12/14 tab of Bermuda_Club_Weekly_Order_Guide.xlsx.
-- Anything already in the app (same name, or matched by hand below) is put on
-- the weekly order and only has its blanks filled in; nothing the club has
-- typed is changed. No stock counts are added: the first weekly count in the
-- app records how many there are and where each item is kept.
--
-- Prices are left out where the product on the sheet changed but its price
-- didn't (Fisher nuts, Tide pods). Past orders come from the Order History tab
-- and keep the name of the product that was really bought.
-- Safe to run again: existing items and history are never added twice.
-- =====================================================================

do $$
declare
  v_site uuid;
  v_vendor uuid;
  v_item uuid;
  v_order uuid;
  v_keys jsonb := '{}'::jsonb;
  r record;
  d record;
begin
  select id into v_site from public.sites where not is_archived order by created_at, id limit 1;
  if v_site is null then
    return;
  end if;

  select id into v_vendor from public.vendors
  where lower(btrim(name)) in ('amazon business', 'amazon') order by is_archived, lower(name) desc limit 1;
  if v_vendor is null then
    insert into public.vendors (name, website) values ('Amazon Business', 'https://business.amazon.com/')
    returning id into v_vendor;
  end if;

  for r in
    select * from (values
      ('pretzels', 'Peanut Butter Filled Pretzels, 50 oz tub', null, 'tub', null, 'Kitchen & Lounge Supplies', 1, 3, 27.39, 'https://www.amazon.com/s?k=Peanut+Butter+Filled+Pretzels+50+oz+tub', 'Avg ~1.4 tubs/week.'),
      ('goldfish', 'Goldfish Cheddar Crackers, 27.3 oz carton', null, 'carton', null, 'Kitchen & Lounge Supplies', 2, 4, 7.45, 'https://www.amazon.com/s?k=Goldfish+Cheddar+27.3+oz+carton', 'Avg ~1.6 cartons/week.'),
      ('fisher_indulgent', 'Fisher mixed nuts - indulgent', null, 'bag', null, 'Kitchen & Lounge Supplies', 2, 4, null, 'https://www.amazon.com/s?k=Fisher+mixed+nuts+indulgent', 'Avg ~1.8 bags/week.'),
      ('fisher', 'Fisher mixed nuts', null, 'bag', null, 'Kitchen & Lounge Supplies', 2, 4, null, 'https://www.amazon.com/s?k=Fisher+mixed+nuts', 'Avg ~1.5 bags/week.'),
      ('cups4', 'BIRCHIO 4 oz Disposable Paper Cups, 100-pack', null, 'pack', '100 cups', 'Kitchen & Lounge Supplies', 1, 3, 12.98, 'https://www.amazon.com/s?k=BIRCHIO+4oz+Disposable+Paper+Cups+100-Pack', 'Avg ~1.75 packs every 2 weeks.'),
      ('cups12', 'VPACKDUO 12 oz Paper Coffee Cups, 300-pack', null, 'pack', '300 cups', 'Kitchen & Lounge Supplies', 1, 2, 24.98, 'https://www.amazon.com/s?k=VPACKDUO+12+oz+300+Pack+Paper+Coffee+Cups', 'This pack has no lids (the RACETOP 100-pack from Sep 28 did). Confirm you have lids.'),
      ('almond', 'Califia Farms Almond Barista Blend, 32 oz, 6-pack', 'Almond Milk Barista Blend', 'case', '6 cartons', 'Kitchen & Lounge Supplies', 0.5, 1, 28.02, 'https://www.amazon.com/s?k=Califia+Farms+Almond+Barista+Blend+32+Oz+Pack+of+6', 'Only ordered once; confirm usage or other source.'),
      ('oat', 'Califia Farms Oat Barista Blend, 32 oz, 6-pack', 'Oat Milk Barista Blend Pack of 6', 'case', '6 cartons', 'Kitchen & Lounge Supplies', 0.5, 1, 23.4, 'https://www.amazon.com/s?k=Califia+Farms+Oat+Barista+Blend+32+Oz+Pack+of+6', 'Only ordered once; confirm usage or other source.'),
      ('tea', 'Twinings Herbal Tea Variety Pack, 48 bags', null, 'box', '48 bags', 'Kitchen & Lounge Supplies', 0.5, 1, 20.15, 'https://www.amazon.com/s?k=Twinings+48+Tea+Bags+Herbal+Variety+Pack', null),
      ('sugar', 'Bulk Sugar Packets, 500 ct', null, 'box', '500 packets', 'Kitchen & Lounge Supplies', 0.5, 1, 21.77, 'https://www.amazon.com/s?k=Bulk+Sugar+Packets+500+Count', null),
      ('laundry', 'Tide pods', null, 'tub', '112 pods', 'Laundry Supplies', 1, 2, null, 'https://a.co/d/06ih5hZe', null),
      ('bags30', 'Delxo 30-33 Gal Trash Bags, 250 ct', null, 'box', '250 bags', 'Cleaning Supplies', 1, 2, 41.39, 'https://www.amazon.com/s?k=Delxo+30-33+Gallon+Trash+Bags+250+Count', 'Ordered Oct 6 and Nov 2 (about monthly). Price varies $32-41.'),
      ('bags13', 'Reli. SuperValue 13 Gal Trash Bags, 1000 ct', null, 'box', '1000 bags', 'Cleaning Supplies', 0.5, 1, 54.99, 'https://www.amazon.com/s?k=Reli+SuperValue+13+Gallon+Trash+Bags+1000+Count', 'Big box, so it lasts a while. Reorder when about half the box is gone.'),
      ('bags55', 'Reli. 55-60 Gal Heavy Duty Trash Bags, 150 ct', null, 'box', '150 bags', 'Cleaning Supplies', 0.5, 1, 49.99, 'https://www.amazon.com/s?k=Reli+55-60+Gallon+Trash+Bags+Heavy+Duty+150', 'Last bought in August. Reorder when about half the box is gone.'),
      ('towels', 'Paper towels', null, 'pack', '12 rolls', 'Paper Products', 1, 2, 16.24, 'https://www.amazon.com/s?k=Amazon+Basics+2-Ply+Flex-Sheets+Paper+Towels+12+Rolls', 'Also bought Scott Choose-A-Sheet 6-roll once (Sep 14). Use either.'),
      ('dishpacs', 'Amazon Basics Dishwasher Pacs, 90 ct', null, 'tub', '90 pacs', 'Cleaning Supplies', 0.5, 1, 21.93, 'https://www.amazon.com/s?k=Amazon+Basics+Triple+Action+Dishwasher+Pacs+90+Count', 'Ordered once; check usage.'),
      ('dishsoap', 'Amazon Basics Liquid Dish Soap, 30 oz', null, 'bottle', null, 'Cleaning Supplies', 1, 2, 2.64, 'https://www.amazon.com/s?k=Amazon+Basics+Liquid+Dish+Soap+30+Fl+Oz', 'Ordered once; cheap to keep a spare on hand.'),
      ('sponges', 'AIDEA Non-Scratch Scrub Sponges, 24 ct', null, 'pack', '24 sponges', 'Cleaning Supplies', 0.5, 1, 9.49, 'https://www.amazon.com/s?k=AIDEA+Non+Scratch+Scrub+Sponge+24+Count', 'Ordered once; check usage.'),
      ('wipes', 'Gym & Yoga Mat Cleaner Wipes, 500 ct (plant-based)', null, 'pack', '500 wipes', 'Cleaning Supplies', 0.5, 1, 33.99, 'https://www.amazon.com/s?k=Gym+Yoga+Mat+Cleaner+Wipes+Plant+Based+500', 'Ordered once; confirm whether wipes are coming from another vendor.'),
      ('tp', 'Amazon Basics 2-Ply Toilet Paper, 30 Ultra Rolls', null, 'pack', '30 rolls', 'Paper Products', 1, 2, 27.35, 'https://www.amazon.com/s?k=Amazon+Basics+Soft+and+Strong+2-Ply+Toilet+Paper+30+Ultra+Rolls', null),
      ('tork', 'Tork Multifold Hand Towel H2, 16 x 250 (MB540A)', null, 'case', '4,000 towels', 'Paper Products', 1, 2, 35.99, 'https://www.amazon.com/s?k=Tork+Multifold+Hand+Towel+H2+MB540A', 'Ordered Aug 25 and Oct 6 (about every 6 weeks).'),
      ('seatcovers', 'Reli. Flushable Toilet Seat Covers, 2000 ct', null, 'case', '8 packs of 250', 'Paper Products', 0.5, 1, 34.99, 'https://www.amazon.com/s?k=Reli+Toilet+Seat+Covers+2000+Flushable', 'Reorder when you''re down to about 4 of the 8 packs.'),
      ('urinal', 'Splash Hog Urinal Screens, Clean Scent, 6-pack', null, 'pack', '6 screens', 'Bathroom Supplies', 0, 1, 49.5, 'https://www.amazon.com/s?k=Splash+Hog+Urinal+Screen+Clean+Scent+6+Pack', 'Swapped about every 6 weeks (Aug 24, Oct 6), so the next swap is around mid-Nov. Keep 1 spare pack.'),
      ('kleenex', 'Kleenex Professional Facial Tissue, 12 boxes', null, 'case', '12 boxes', 'Paper Products', 0.5, 1, 27.99, 'https://www.amazon.com/s?k=Kleenex+Professional+Facial+Tissue+12+Boxes+03076', 'Reorder when you''re down to about 6 boxes.'),
      ('shampoo', 'Ginger Lily Farms Club & Fitness Shampoo, 128 oz (Aloe)', null, 'gallon', null, 'Bathroom Supplies', 1, 2, 21.64, 'https://www.amazon.com/s?k=Ginger+Lily+Farms+Club+Fitness+Shampoo+128oz+Aloe+Vera', null),
      ('conditioner', 'Ginger Lily Farms Club & Fitness Conditioner, 128 oz (Aloe)', null, 'gallon', null, 'Bathroom Supplies', 1, 2, 21.64, 'https://www.amazon.com/s?k=Ginger+Lily+Farms+Club+Fitness+Conditioner+128oz+Aloe+Vera', null),
      ('mens3in1', 'Ginger Lily Farms Men''s 3-in-1 Shampoo, 1 gal (Energizing)', null, 'gallon', null, 'Bathroom Supplies', 1, 2, 29.99, 'https://www.amazon.com/s?k=Ginger+Lily+Farms+Men%27s+3-In-1+Shampoo+1+gallon+Energizing', null),
      ('bodywash', 'Suave Body Wash, Cocoa Butter & Shea, 1 gal', null, 'gallon', null, 'Bathroom Supplies', 1, 2, 19.98, 'https://www.amazon.com/s?k=Suave+Nourishing+Bulk+Body+Wash+Cocoa+Butter+Shea+1+Gallon', null),
      ('handsoap', 'Ginger Lily Farms Club & Fitness Hand Soap, 128 oz (Fragrance Free)', null, 'gallon', null, 'Bathroom Supplies', 1, 2, 19.99, 'https://www.amazon.com/s?k=Ginger+Lily+Farms+Club+Fitness+Hand+Soap+128oz+Fragrance+Free', null),
      ('dove', 'Dove Men Dry Spray Antiperspirant, Clean Comfort, 3-pack', null, 'pack', '3 cans', 'Member Amenities', 0.5, 1, 14.46, 'https://www.amazon.com/s?k=Dove+Men+Antiperspirant+Dry+Spray+Clean+Comfort+3+Pack', 'Reorder when 1-2 cans are left.'),
      ('tampax', 'Tampax Radiant, Regular/Super, 84 ct', null, 'box', '84 ct', 'Member Amenities', 0.5, 1, 21.94, 'https://www.amazon.com/s?k=Tampax+Radiant+Tampons+Multipack+84+Count', null),
      ('always', 'Always Ultra Thin Pads, Size 4 Overnight, 96 ct', null, 'box', '96 ct', 'Member Amenities', 0.5, 1, 21.96, 'https://www.amazon.com/s?k=Always+Ultra+Thin+Pads+Size+4+Overnight+96+Count', null),
      ('barbicide', 'BARBICIDE Disinfectant Concentrate, half gallon, 2-pack', null, 'pack', '2 bottles', 'Bathroom Supplies', 0.5, 1, 49.49, 'https://www.amazon.com/s?k=BARBICIDE+Half+Gallon+Disinfectant+Concentrate+2+Pack', 'Reorder when you''re down to 1 bottle.'),
      ('eucalyptus', 'Majestic Pure Eucalyptus Essential Oil, 4 oz (sauna)', null, 'bottle', null, 'Sauna Supplies', 1, 2, 8.07, 'https://www.amazon.com/s?k=Majestic+Pure+Eucalyptus+Essential+Oil+4+Fl+Oz', null),
      ('saunacleaner', 'Sauna Cleaner Concentrate, 32 oz (makes 4 gal)', null, 'bottle', null, 'Sauna Supplies', 0.5, 1, 15.67, 'https://www.amazon.com/s?k=Sauna+Cleaner+Concentrate+32+oz+Wood+Cleaner', null),
      ('inkblack', 'Canon PG-275 Black Ink Cartridge', null, 'cartridge', null, 'Office Supplies', 1, 2, 18, 'https://www.amazon.com/s?k=Canon+PG-275+Black+Ink+Cartridge', 'Ordered Sep 2 and Oct 6 (about monthly), so the next order is likely due now.'),
      ('inkcolor', 'Canon CL-276 Color Ink Cartridge', null, 'cartridge', null, 'Office Supplies', 1, 2, 23.74, 'https://www.amazon.com/s?k=Canon+CL-276+Color+Ink+Cartridge', 'Ordered Sep 2 and Oct 6 (about monthly).'),
      ('copypaper', 'Amazon Basics Copy Paper, 8.5 x 11, 500 sheets', null, 'ream', null, 'Office Supplies', 1, 2, 8.8, 'https://www.amazon.com/s?k=Amazon+Basics+Multipurpose+Copy+Printer+Paper+500+Sheets', 'A 10-ream case is cheaper per ream if you have storage.'),
      ('aa', 'Amazon Basics AA Batteries, 48 ct', null, 'pack', '48 batteries', 'Office Supplies', 0.5, 1, 12.36, 'https://www.amazon.com/s?k=Amazon+Basics+48-Pack+AA+Alkaline+Batteries', null),
      ('aaa', 'Amazon Basics AAA Batteries, 36 ct', null, 'pack', '36 batteries', 'Office Supplies', 0.5, 1, 11.11, 'https://www.amazon.com/s?k=Amazon+Basics+AAA+Alkaline+Batteries+36-Count', null)
    ) as t(key, name, existing_name, unit, pack, category, reorder_at, par, price, url, notes)
  loop
    v_item := null;
    select id into v_item from public.items
    where not is_archived and lower(btrim(name)) in (lower(r.name), lower(r.existing_name))
    order by lower(btrim(name)) = lower(r.name) desc
    limit 1;

    if v_item is null then
      insert into public.items (name, unit, description, category_id, vendor_id, purchase_url, notes)
      values (
        r.name, r.unit, r.pack,
        (select c.id from public.categories c where c.name = r.category and not c.is_archived),
        v_vendor, r.url, r.notes
      )
      returning id into v_item;
    else
      update public.items i set
        description = coalesce(i.description, r.pack),
        category_id = coalesce(i.category_id, (select c.id from public.categories c where c.name = r.category and not c.is_archived)),
        vendor_id = coalesce(i.vendor_id, v_vendor),
        purchase_url = coalesce(i.purchase_url, r.url),
        notes = coalesce(i.notes, r.notes),
        aliases = case
          when lower(i.name) = lower(r.name) or r.name = any (i.aliases) then i.aliases
          else i.aliases || r.name
        end
      where i.id = v_item;
    end if;
    v_keys := v_keys || jsonb_build_object(r.key, v_item);

    if r.price is not null then
      insert into public.item_costs (item_id, unit_cost) values (v_item, r.price)
      on conflict (item_id) do nothing;
    end if;

    insert into public.item_site_settings as s (item_id, site_id, par_level, restock_to, on_order_guide)
    values (v_item, v_site, r.reorder_at, r.par, true)
    on conflict (item_id, site_id) do update set
      par_level = coalesce(s.par_level, excluded.par_level),
      restock_to = greatest(coalesce(s.restock_to, excluded.restock_to), coalesce(s.par_level, excluded.par_level)),
      on_order_guide = true;
  end loop;

  if exists (select 1 from public.purchase_orders where site_id = v_site and is_imported) then
    return;
  end if;
  create temporary table order_history_import on commit drop as
    select * from (values
      (date '2026-08-24', 'urinal', 1, null),
      (date '2026-08-24', 'barbicide', 1, null),
      (date '2026-08-25', 'tork', 1, null),
      (date '2026-08-25', 'dishpacs', 1, null),
      (date '2026-08-25', 'sponges', 1, null),
      (date '2026-08-25', 'seatcovers', 1, null),
      (date '2026-08-25', 'handsoap', 1, null),
      (date '2026-08-25', 'aa', 1, null),
      (date '2026-08-25', 'aaa', 1, null),
      (date '2026-08-27', 'pretzels', 2, null),
      (date '2026-08-27', 'goldfish', 2, null),
      (date '2026-08-27', 'fisher_indulgent', 4, 'Southern Style Nuts Honey Roasted Hunter Trail Mix, 23 oz'),
      (date '2026-08-27', 'fisher', 1, 'Yupik Mixed Nuts, 2.2 lb'),
      (date '2026-08-27', 'wipes', 1, null),
      (date '2026-08-28', 'almond', 1, null),
      (date '2026-08-28', 'oat', 1, null),
      (date '2026-08-28', 'tea', 1, null),
      (date '2026-08-28', 'sugar', 1, null),
      (date '2026-08-28', 'saunacleaner', 1, null),
      (date '2026-08-29', 'tampax', 1, null),
      (date '2026-08-29', 'always', 1, null),
      (date '2026-08-31', 'pretzels', 2, null),
      (date '2026-08-31', 'goldfish', 2, null),
      (date '2026-08-31', 'fisher_indulgent', 4, 'Southern Style Nuts Honey Roasted Hunter Trail Mix, 23 oz'),
      (date '2026-08-31', 'fisher', 4, 'Yupik Mixed Nuts, 2.2 lb'),
      (date '2026-08-31', 'dishsoap', 1, null),
      (date '2026-08-31', 'kleenex', 1, null),
      (date '2026-08-31', 'shampoo', 1, null),
      (date '2026-08-31', 'conditioner', 1, null),
      (date '2026-08-31', 'dove', 1, null),
      (date '2026-09-02', 'inkblack', 1, null),
      (date '2026-09-02', 'inkcolor', 1, null),
      (date '2026-09-02', 'copypaper', 1, null),
      (date '2026-09-08', 'cups4', 1, null),
      (date '2026-09-11', 'laundry', 1, 'Amazon Basics Concentrated Liquid Laundry Detergent, 82.5 oz'),
      (date '2026-09-14', 'goldfish', 2, null),
      (date '2026-09-14', 'towels', 1, 'Scott Choose-A-Sheet paper towels, 6 double rolls'),
      (date '2026-09-17', 'pretzels', 2, null),
      (date '2026-09-17', 'goldfish', 2, null),
      (date '2026-09-17', 'fisher_indulgent', 2, 'Southern Style Nuts Honey Roasted Hunter Trail Mix, 23 oz'),
      (date '2026-09-17', 'fisher', 2, 'Yupik Mixed Nuts, 2.2 lb'),
      (date '2026-09-17', 'mens3in1', 1, null),
      (date '2026-09-17', 'bodywash', 1, null),
      (date '2026-09-28', 'cups4', 2, null),
      (date '2026-09-28', 'cups12', 1, 'RACETOP 12 oz cups with lids, 100-pack'),
      (date '2026-09-29', 'pretzels', 2, null),
      (date '2026-09-29', 'goldfish', 2, null),
      (date '2026-09-29', 'fisher_indulgent', 2, 'Southern Style Nuts Honey Roasted Hunter Trail Mix, 23 oz'),
      (date '2026-09-29', 'fisher', 2, 'Yupik Mixed Nuts, 2.2 lb'),
      (date '2026-09-30', 'towels', 1, 'Amazon Basics 2-Ply Flex-Sheets Paper Towels, 12 rolls'),
      (date '2026-10-06', 'cups4', 2, null),
      (date '2026-10-06', 'bags30', 1, null),
      (date '2026-10-06', 'bags13', 1, null),
      (date '2026-10-06', 'tork', 1, null),
      (date '2026-10-06', 'urinal', 1, null),
      (date '2026-10-06', 'inkblack', 1, null),
      (date '2026-10-06', 'inkcolor', 1, null),
      (date '2026-10-09', 'goldfish', 2, null),
      (date '2026-10-09', 'fisher_indulgent', 2, 'Southern Style Nuts Honey Roasted Hunter Trail Mix, 23 oz'),
      (date '2026-10-09', 'fisher', 2, 'Yupik Mixed Nuts, 2.2 lb'),
      (date '2026-10-09', 'laundry', 1, 'Amazon Basics Concentrated Liquid Laundry Detergent, 82.5 oz'),
      (date '2026-10-13', 'pretzels', 2, null),
      (date '2026-10-13', 'cups12', 1, null),
      (date '2026-10-19', 'pretzels', 2, null),
      (date '2026-10-19', 'goldfish', 2, null),
      (date '2026-10-19', 'fisher_indulgent', 2, 'Southern Style Nuts Honey Roasted Hunter Trail Mix, 23 oz'),
      (date '2026-10-19', 'fisher', 2, 'Yupik Mixed Nuts, 2.2 lb'),
      (date '2026-10-21', 'cups4', 2, null),
      (date '2026-10-29', 'pretzels', 2, null),
      (date '2026-10-29', 'goldfish', 2, null),
      (date '2026-10-29', 'fisher_indulgent', 2, 'Southern Style Nuts Honey Roasted Hunter Trail Mix, 23 oz'),
      (date '2026-10-29', 'fisher', 2, 'Yupik Mixed Nuts, 2.2 lb'),
      (date '2026-10-29', 'laundry', 1, 'Amazon Basics Concentrated Liquid Laundry Detergent, 82.5 oz'),
      (date '2026-11-02', 'bags30', 1, null),
      (date '2026-11-02', 'eucalyptus', 2, null),
      (date '2026-11-02', 'tp', 1, null)
    ) as h(ordered_on, key, quantity, bought_name);

  for d in select distinct ordered_on from order_history_import order by ordered_on loop
    insert into public.purchase_orders (site_id, vendor_id, status, ordered_at, closed_at, note, is_imported)
    values (
      v_site, v_vendor, 'received',
      (d.ordered_on + time '12:00') at time zone 'America/New_York',
      (d.ordered_on + time '12:00') at time zone 'America/New_York',
      'From the order history spreadsheet', true
    )
    returning id into v_order;

    insert into public.purchase_order_lines (order_id, item_id, item_name, pack_unit, quantity, received_quantity)
    select v_order, i.id, coalesce(h.bought_name, i.name), i.unit, h.quantity, h.quantity
    from order_history_import h
    join public.items i on i.id = (v_keys ->> h.key)::uuid
    where h.ordered_on = d.ordered_on;
  end loop;
  drop table order_history_import;
end;
$$;
