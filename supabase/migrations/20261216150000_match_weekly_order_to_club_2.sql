-- =====================================================================
-- 3A-5: make the weekly order Club 2's (Sorrento Valley).
--
-- The spreadsheet behind the list came from Club 3's Amazon account. This
-- changes it to what Club 2 really buys, from Club 2's own Amazon Business
-- order report (Dec 16, 2026). Approved line by line by the club:
--   * 20 items become the product Club 2 buys, with its link and last price.
--   * 4 items Club 2 doesn't buy come off the weekly order. They stay in the app.
--   * 13 prices become what Club 2 last paid.
--   * Reorder at and Par change for 4 items whose pack is a very different size.
--   * Notes that described Club 3's buying are replaced or cleared.
--   * Club 2's past orders replace the 21 that came from Club 3.
--
-- The order placed on Dec 16 hadn't shipped when the report was made, so it
-- comes in as still on its way. Each order keeps the name of the product that
-- was really bought. Nothing else is touched: an item, price or note that no
-- longer matches the spreadsheet was changed by someone, and is left alone.
-- Safe to run again.
-- =====================================================================

do $$
declare
  v_site uuid;
  v_vendor uuid;
  v_order uuid;
  v_note constant text := 'From Club 2''s Amazon order report';
  d record;
begin
  select id into v_site from public.sites where not is_archived order by created_at, id limit 1;
  if v_site is null then
    return;
  end if;

  -- 20 items become what Club 2 buys ------------------------------------
  create temporary table club_2_swaps on commit drop as
    select * from (values
      ('Peanut Butter Filled Pretzels, 50 oz tub', 'Amazon Fresh Peanut Butter Filled Pretzels, 44 oz', 'tub', null, 'B076HVVQ9T', 7.66, 'Avg ~1.7 tubs/week.'),
      ('BIRCHIO 4 oz Disposable Paper Cups, 100-pack', 'Vplus 4 oz Souffle Cups, 800-pack', 'pack', '800 cups', 'B0CY2F2MX5', 48.49, null),
      ('VPACKDUO 12 oz Paper Coffee Cups, 300-pack', 'Dixie PerfecTouch 12 oz Coffee Cups, 500 ct', 'case', '500 cups', 'B00F2PCKQK', 68.99, 'Check you have lids. The 100-pack from Sep 28 came with them, but this listing doesn''t mention any.'),
      ('Twinings Herbal Tea Variety Pack, 48 bags', 'Taylors of Harrogate Assorted Tea Sampler, 48 ct', 'box', '48 bags', 'B0062JSYEW', 10.76, null),
      ('Bulk Sugar Packets, 500 ct', 'Workbrew Sweetener Packets Variety Pack, 400 ct', 'box', '400 packets', 'B0HH21NK1V', 19.99, null),
      ('Reli. SuperValue 13 Gal Trash Bags, 1000 ct', 'Amazon Basics 13 Gal Trash Bags, 200 ct', 'box', '200 bags', 'B09CD6Z7GB', 19.11, null),
      ('Amazon Basics Dishwasher Pacs, 90 ct', 'Cascade Platinum Plus Dishwasher Pods, 62 ct', 'tub', '62 pods', 'B0FDBJW9ND', 20.49, null),
      ('AIDEA Non-Scratch Scrub Sponges, 24 ct', 'AIDEA Scrub Sponges, 50-pack', 'pack', '50 sponges', 'B0C3B1ZNXZ', 13.99, null),
      ('Gym & Yoga Mat Cleaner Wipes, 500 ct (plant-based)', 'Wipex Gym & Yoga Mat Cleaner Wipes, 400 ct', 'pack', '400 wipes', 'B08BTQ9NGR', 37.43, null),
      ('Kleenex Professional Facial Tissue, 12 boxes', 'Kleenex Expressions Facial Tissue, 12 boxes', 'case', '12 boxes', 'B09N9WLCNM', 28.75, 'Reorder when you''re down to about 6 boxes.'),
      ('Ginger Lily Farms Club & Fitness Shampoo, 128 oz (Aloe)', 'Terra Pure Shampoo, 1 gal', 'gallon', null, 'B0998Y4LC9', 32.32, null),
      ('Ginger Lily Farms Club & Fitness Conditioner, 128 oz (Aloe)', 'Terra Pure Conditioner, 1 gal', 'gallon', null, 'B0998YDQZ5', 32.65, null),
      ('Ginger Lily Farms Club & Fitness Hand Soap, 128 oz (Fragrance Free)', 'Clean Revolution Hand Soap Refill, 1 gal (Spring Air)', 'gallon', null, 'B0CV8XYCX2', 20.23, null),
      ('Suave Body Wash, Cocoa Butter & Shea, 1 gal', 'Terra Pure Body Wash & Hand Soap, 1 gal', 'gallon', null, 'B0998YB54X', 31.98, null),
      ('Dove Men Dry Spray Antiperspirant, Clean Comfort, 3-pack', 'Degree Men Dry Spray Antiperspirant, Black + White, 3-pack', 'pack', '3 cans', 'B08VY41ZL5', 15.59, 'Reorder when 1-2 cans are left.'),
      ('Tampax Radiant, Regular/Super, 84 ct', 'Tampax Pearl, Light/Regular/Super, 94 ct', 'box', '94 ct', 'B0B33LJX6N', 20.49, null),
      ('Majestic Pure Eucalyptus Essential Oil, 4 oz (sauna)', 'Handcraft Blends Eucalyptus Essential Oil, 4 oz (sauna)', 'bottle', null, 'B0757Y3MF9', 8.49, null),
      ('Sauna Cleaner Concentrate, 32 oz (makes 4 gal)', 'Bathology Sauna Wood Cleaner, 1 gal', 'bottle', null, 'B0BWKZ8HYQ', 49.99, null),
      ('Amazon Basics Copy Paper, 8.5 x 11, 500 sheets', 'Amazon Basics Copy Paper, 8.5 x 11, 10-ream case', 'case', '10 reams (5,000 sheets)', 'B01FV0F13E', 48.99, null),
      ('Amazon Basics AAA Batteries, 36 ct', 'Energizer MAX AAA Batteries, 48 ct', 'pack', '48 batteries', 'B079GS4YQS', 20.56, null)
    ) as t(old_name, name, unit, pack, asin, price, notes);

  create temporary table club_2_swapped on commit drop as
    select i.id as item_id, s.*
    from club_2_swaps s
    join public.items i on i.name = s.old_name and not i.is_archived;

  insert into public.item_costs as c (item_id, unit_cost)
  select item_id, price from club_2_swapped
  on conflict (item_id) do update set unit_cost = excluded.unit_cost;

  update public.items i
  set name = s.name, unit = s.unit, description = s.pack, notes = s.notes,
      purchase_url = 'https://www.amazon.com/dp/' || s.asin
  from club_2_swapped s
  where i.id = s.item_id;

  -- A very different pack size needs its own numbers ----------------------
  update public.item_site_settings t
  set par_level = n.reorder_at, restock_to = n.par
  from (values
      ('Amazon Basics 13 Gal Trash Bags, 200 ct', 2, 6),
      ('Vplus 4 oz Souffle Cups, 800-pack', 0.5, 1),
      ('Dixie PerfecTouch 12 oz Coffee Cups, 500 ct', 0.5, 1),
      ('Amazon Basics Copy Paper, 8.5 x 11, 10-ream case', 0.5, 1)
    ) as n(name, reorder_at, par)
  join club_2_swapped s on s.name = n.name
  where t.item_id = s.item_id and t.site_id = v_site;

  -- Not bought by Club 2 ------------------------------------------------
  update public.item_site_settings t
  set on_order_guide = false
  from public.items i
  where i.id = t.item_id and t.site_id = v_site and t.on_order_guide
    and i.name in (
      'Canon PG-275 Black Ink Cartridge',
      'Canon CL-276 Color Ink Cartridge',
      'Delxo 30-33 Gal Trash Bags, 250 ct',
      'Ginger Lily Farms Men''s 3-in-1 Shampoo, 1 gal (Energizing)'
    )
    -- Only with the rest of this change, so running it again can't undo putting one back.
    and exists (select 1 from club_2_swapped);

  -- Same product, Club 2's latest price ---------------------------------
  update public.item_costs c
  set unit_cost = p.new_price
  from (values
      ('Almond Milk Barista Blend', 28.02, 32.94),
      ('Oat Milk Barista Blend Pack of 6', 23.40, 26.94),
      ('Goldfish Cheddar Crackers, 27.3 oz carton', 7.45, 7.99),
      ('Amazon Basics 2-Ply Toilet Paper, 30 Ultra Rolls', 27.35, 18.93),
      ('Amazon Basics AA Batteries, 48 ct', 12.36, 11.95),
      ('Always Ultra Thin Pads, Size 4 Overnight, 96 ct', 21.96, 21.02),
      ('Reli. Flushable Toilet Seat Covers, 2000 ct', 34.99, 35.99)
      -- The other six already match: paper towels, dish soap, BARBICIDE, 55-60 gal bags, urinal screens, Tork towels.
    ) as p(name, old_price, new_price)
  join public.items i on i.name = p.name and not i.is_archived
  where c.item_id = i.id and c.unit_cost = p.old_price;

  -- Notes about Club 3's buying -----------------------------------------
  update public.items i
  set notes = n.new_note
  from (values
      ('Only ordered once; confirm usage or other source.', null),
      ('Avg ~1.6 cartons/week.', 'Avg ~1.7 cartons/week.'),
      ('Avg ~1.5 bags/week.', 'Avg ~1.2 a week.'),
      ('Avg ~1.8 bags/week.', 'Avg ~4.4 a week.'),
      ('Ordered once; cheap to keep a spare on hand.', 'Cheap to keep a spare on hand.'),
      ('Last bought in August. Reorder when about half the box is gone.', 'Reorder when about half the box is gone.'),
      ('Also bought Scott Choose-A-Sheet 6-roll once (Sep 14). Use either.', 'Also bought Bounty Quick Size, 16 rolls (Sep 28 and Nov 5). Use either.'),
      ('Swapped about every 6 weeks (Aug 24, Oct 6), so the next swap is around mid-Nov. Keep 1 spare pack.', 'Keep 1 spare pack.'),
      ('Ordered Aug 25 and Oct 6 (about every 6 weeks).', null)
    ) as n(old_note, new_note)
  where i.notes = n.old_note;

  -- Club 2's orders replace Club 3's ------------------------------------
  create temporary table club_2_order_lines on commit drop as
    select h.ordered_on, i.id as item_id, coalesce(h.bought_name, i.name) as item_name, i.unit, h.quantity, h.price
    from (values
      (date '2026-09-07', 'towels', 3, 5.64, 'Bounty Select-A-Size Paper Towels, 2 triple rolls'),
      (date '2026-09-08', 'barbicide', 1, 49.49, null),
      (date '2026-09-11', 'tp', 1, 49.99, 'Angel Soft Toilet Paper, 48 mega rolls'),
      (date '2026-09-11', 'kleenex', 1, 15.29, 'Kleenex Ultra Soft Facial Tissues, 8 cube boxes'),
      (date '2026-09-23', 'aaa', 1, 20.56, null),
      (date '2026-09-23', 'urinal', 1, 49.5, null),
      (date '2026-09-24', 'copypaper', 1, 48.99, null),
      (date '2026-09-28', 'dishpacs', 1, 21.92, null),
      (date '2026-09-28', 'eucalyptus', 1, 9.99, null),
      (date '2026-09-28', 'tp', 1, 35.49, 'Charmin Ultra Strong Toilet Paper, 24 family mega rolls'),
      (date '2026-09-28', 'handsoap', 1, 20.23, null),
      (date '2026-09-28', 'goldfish', 1, 8.76, null),
      (date '2026-09-28', 'pretzels', 4, 7.66, null),
      (date '2026-09-28', 'tork', 1, 35.99, null),
      (date '2026-09-28', 'bags55', 1, 49.99, null),
      (date '2026-09-28', 'cups12', 1, 31.98, 'LITOPAK 12 oz cups with lids, 100-pack'),
      (date '2026-09-28', 'tea', 2, 10.76, null),
      (date '2026-09-28', 'saunacleaner', 1, 49.99, null),
      (date '2026-09-28', 'fisher', 1, 20.55, 'Fisher Deluxe Mixed Nuts, 24 oz'),
      (date '2026-09-28', 'cups4', 1, 48.49, null),
      (date '2026-09-28', 'sugar', 1, 24.49, 'Sweetmo Sugar Packets Variety Pack, 300 ct'),
      (date '2026-09-28', 'seatcovers', 1, 35.99, null),
      (date '2026-09-28', 'oat', 1, 24, null),
      (date '2026-09-28', 'shampoo', 1, 32.98, null),
      (date '2026-09-28', 'sponges', 1, 13.99, null),
      (date '2026-09-28', 'bags13', 1, 19.98, null),
      (date '2026-09-28', 'towels', 1, 46.08, 'Bounty Quick Size Paper Towels, 16 family rolls'),
      (date '2026-09-28', 'laundry', 1, 27.24, null),
      (date '2026-09-28', 'almond', 1, 32.94, null),
      (date '2026-09-28', 'bodywash', 1, 32.98, null),
      (date '2026-09-28', 'dove', 1, 17.74, null),
      (date '2026-10-01', 'wipes', 4, 37.43, null),
      (date '2026-10-01', 'tampax', 1, 21.31, null),
      (date '2026-10-08', 'dishsoap', 1, 6.64, 'Dawn Platinum EZ-Squeeze Dish Soap, 2 x 18 oz'),
      (date '2026-10-08', 'goldfish', 4, 6.87, null),
      (date '2026-10-08', 'fisher', 4, 18.05, 'Fisher Deluxe Mixed Nuts, 24 oz'),
      (date '2026-10-16', 'fisher', 4, 17.17, 'Fisher Deluxe Mixed Nuts, 24 oz'),
      (date '2026-10-16', 'pretzels', 4, 7.66, null),
      (date '2026-10-28', 'conditioner', 1, 32.65, null),
      (date '2026-10-28', 'fisher', 4, 16.49, 'Fisher Deluxe Mixed Nuts, 24 oz'),
      (date '2026-10-29', 'dishpacs', 1, 20.49, null),
      (date '2026-10-29', 'kleenex', 1, 16.97, 'Kleenex Ultra Soft Facial Tissues, 8 cube boxes'),
      (date '2026-10-29', 'tork', 1, 33.83, null),
      (date '2026-10-29', 'goldfish', 4, 7.45, null),
      (date '2026-10-29', 'laundry', 1, 27.24, null),
      (date '2026-10-29', 'pretzels', 4, 7.66, null),
      (date '2026-10-29', 'tp', 1, 35.49, 'Charmin Ultra Strong Toilet Paper, 24 family mega rolls'),
      (date '2026-10-29', 'fisher_indulgent', 8, 17.28, 'Fisher Indulgent Trail Mix, 38 oz'),
      (date '2026-11-05', 'goldfish', 10, 6.42, null),
      (date '2026-11-05', 'bodywash', 2, 32.32, null),
      (date '2026-11-05', 'towels', 1, 43.49, 'Bounty Quick Size Paper Towels, 16 family rolls'),
      (date '2026-11-06', 'fisher_indulgent', 10, 16.87, 'Fisher Indulgent Trail Mix, 38 oz'),
      (date '2026-11-06', 'bags55', 1, 41.99, 'Delxo 55-60 Gal Trash Bags, 150 ct'),
      (date '2026-11-06', 'tork', 1, 35.99, null),
      (date '2026-11-12', 'eucalyptus', 1, 9.99, null),
      (date '2026-11-12', 'cups4', 1, 48.49, null),
      (date '2026-11-16', 'fisher_indulgent', 4, 18.31, 'Fisher Indulgent Trail Mix, 38 oz'),
      (date '2026-11-16', 'pretzels', 4, 7.66, null),
      (date '2026-11-17', 'laundry', 1, 24.05, null),
      (date '2026-11-23', 'kleenex', 1, 28.75, null),
      (date '2026-11-23', 'dove', 1, 15.59, null),
      (date '2026-11-23', 'saunacleaner', 1, 49.99, null),
      (date '2026-11-23', 'sugar', 1, 19.99, null),
      (date '2026-11-23', 'oat', 1, 26.94, null),
      (date '2026-11-23', 'fisher_indulgent', 4, 17.43, 'Fisher Indulgent Trail Mix, 38 oz'),
      (date '2026-11-23', 'shampoo', 2, 32.32, null),
      (date '2026-11-23', 'aa', 1, 11.95, null),
      (date '2026-11-23', 'eucalyptus', 1, 8.49, null),
      (date '2026-11-23', 'almond', 1, 23.77, 'Califia Farms Unsweetened Almond Milk, 6-pack'),
      (date '2026-11-23', 'tampax', 1, 20.49, null),
      (date '2026-11-23', 'tp', 1, 29.99, 'Charmin Ultra Strong Toilet Paper, 24 family mega rolls'),
      (date '2026-11-23', 'always', 1, 21.02, null),
      (date '2026-11-23', 'towels', 1, 16.24, 'Amazon Basics 2-Ply Flex-Sheets Paper Towels, 12 rolls'),
      (date '2026-12-01', 'tork', 1, 35.99, null),
      (date '2026-12-01', 'bodywash', 2, 31.98, null),
      (date '2026-12-01', 'pretzels', 3, 8.9, null),
      (date '2026-12-01', 'fisher_indulgent', 4, 16.59, 'Fisher Indulgent Trail Mix, 38 oz'),
      (date '2026-12-01', 'bags13', 6, 19.11, null),
      (date '2026-12-08', 'tp', 1, 18.93, null),
      (date '2026-12-08', 'towels', 1, 16.24, 'Amazon Basics 2-Ply Flex-Sheets Paper Towels, 12 rolls'),
      (date '2026-12-08', 'dishsoap', 1, 2.64, null),
      (date '2026-12-16', 'fisher', 3, 17.79, 'Amazon Grocery Deluxe Mixed Nuts, 44 oz'),
      (date '2026-12-16', 'fisher_indulgent', 6, 16.95, 'Fisher Sweet Nut Trail Mix, 38 oz'),
      (date '2026-12-16', 'pretzels', 2, 7.66, null),
      (date '2026-12-16', 'goldfish', 2, 7.99, null),
      (date '2026-12-16', 'cups12', 1, 68.99, null)
    ) as h(ordered_on, key, quantity, price, bought_name)
    join (values
      ('pretzels', 'Amazon Fresh Peanut Butter Filled Pretzels, 44 oz'),
      ('goldfish', 'Goldfish Cheddar Crackers, 27.3 oz carton'),
      ('fisher_indulgent', 'Fisher mixed nuts - indulgent'),
      ('fisher', 'Fisher mixed nuts'),
      ('cups4', 'Vplus 4 oz Souffle Cups, 800-pack'),
      ('cups12', 'Dixie PerfecTouch 12 oz Coffee Cups, 500 ct'),
      ('almond', 'Almond Milk Barista Blend'),
      ('oat', 'Oat Milk Barista Blend Pack of 6'),
      ('tea', 'Taylors of Harrogate Assorted Tea Sampler, 48 ct'),
      ('sugar', 'Workbrew Sweetener Packets Variety Pack, 400 ct'),
      ('laundry', 'Tide pods'),
      ('bags13', 'Amazon Basics 13 Gal Trash Bags, 200 ct'),
      ('bags55', 'Reli. 55-60 Gal Heavy Duty Trash Bags, 150 ct'),
      ('towels', 'Paper towels'),
      ('dishpacs', 'Cascade Platinum Plus Dishwasher Pods, 62 ct'),
      ('dishsoap', 'Amazon Basics Liquid Dish Soap, 30 oz'),
      ('sponges', 'AIDEA Scrub Sponges, 50-pack'),
      ('wipes', 'Wipex Gym & Yoga Mat Cleaner Wipes, 400 ct'),
      ('tp', 'Amazon Basics 2-Ply Toilet Paper, 30 Ultra Rolls'),
      ('tork', 'Tork Multifold Hand Towel H2, 16 x 250 (MB540A)'),
      ('seatcovers', 'Reli. Flushable Toilet Seat Covers, 2000 ct'),
      ('urinal', 'Splash Hog Urinal Screens, Clean Scent, 6-pack'),
      ('kleenex', 'Kleenex Expressions Facial Tissue, 12 boxes'),
      ('shampoo', 'Terra Pure Shampoo, 1 gal'),
      ('conditioner', 'Terra Pure Conditioner, 1 gal'),
      ('bodywash', 'Terra Pure Body Wash & Hand Soap, 1 gal'),
      ('handsoap', 'Clean Revolution Hand Soap Refill, 1 gal (Spring Air)'),
      ('dove', 'Degree Men Dry Spray Antiperspirant, Black + White, 3-pack'),
      ('tampax', 'Tampax Pearl, Light/Regular/Super, 94 ct'),
      ('always', 'Always Ultra Thin Pads, Size 4 Overnight, 96 ct'),
      ('barbicide', 'BARBICIDE Disinfectant Concentrate, half gallon, 2-pack'),
      ('eucalyptus', 'Handcraft Blends Eucalyptus Essential Oil, 4 oz (sauna)'),
      ('saunacleaner', 'Bathology Sauna Wood Cleaner, 1 gal'),
      ('copypaper', 'Amazon Basics Copy Paper, 8.5 x 11, 10-ream case'),
      ('aa', 'Amazon Basics AA Batteries, 48 ct'),
      ('aaa', 'Energizer MAX AAA Batteries, 48 ct')
    ) as k(key, name) on k.key = h.key
    join public.items i on i.name = k.name and not i.is_archived;

  if not exists (select 1 from club_2_order_lines)
     or exists (select 1 from public.purchase_orders where site_id = v_site and note = v_note) then
    return;
  end if;

  delete from public.purchase_orders
  where site_id = v_site and is_imported and note = 'From the order history spreadsheet';

  select id into v_vendor from public.vendors
  where lower(btrim(name)) in ('amazon business', 'amazon') order by is_archived, lower(name) desc limit 1;

  for d in
    select ordered_on, ordered_on = date '2026-12-16' as on_its_way,
           (ordered_on + time '12:00') at time zone 'America/Los_Angeles' as at_noon
    from club_2_order_lines group by ordered_on order by ordered_on
  loop
    insert into public.purchase_orders (site_id, vendor_id, status, ordered_at, closed_at, note, is_imported)
    values (
      v_site, v_vendor, case when d.on_its_way then 'ordered' else 'received' end,
      d.at_noon, case when d.on_its_way then null else d.at_noon end, v_note, true
    )
    returning id into v_order;

    insert into public.purchase_order_lines (order_id, item_id, item_name, pack_unit, quantity, pack_price, received_quantity)
    select v_order, l.item_id, l.item_name, l.unit, l.quantity, l.price, case when d.on_its_way then 0 else l.quantity end
    from club_2_order_lines l
    where l.ordered_on = d.ordered_on;
  end loop;
end;
$$;
