-- =====================================================================
-- Bermuda Club Inventory · Phase 1A · Starting data
-- The first club site, its location tree, and the category list.
-- Everything here can be renamed, moved or archived in the app later.
-- Runs only on an empty database.
-- =====================================================================

create function pg_temp.add_location(p_site uuid, p_parent uuid, p_name text, p_sort integer)
returns uuid
language sql
as $$
  insert into public.locations (site_id, parent_id, name, sort_order)
  values (p_site, p_parent, p_name, p_sort)
  returning id;
$$;

do $$
declare
  v_site uuid;
  v_parent uuid;
  v_child uuid;
  v_sim text;
  v_i integer := 0;
begin
  if exists (select 1 from public.sites) then
    raise notice 'Starting data already present; skipping.';
    return;
  end if;

  insert into public.sites (name) values ('Bermuda Club') returning id into v_site;

  -- Front Area
  v_parent := pg_temp.add_location(v_site, null, 'Front Area', 10);
  perform pg_temp.add_location(v_site, v_parent, 'Retail space', 10);
  perform pg_temp.add_location(v_site, v_parent, 'Bike storage', 20);
  v_child := pg_temp.add_location(v_site, v_parent, 'Front desk', 30);
  perform pg_temp.add_location(v_site, v_child, 'Top cabinet', 10);
  perform pg_temp.add_location(v_site, v_child, 'Bottom cabinet', 20);
  perform pg_temp.add_location(v_site, v_child, 'Hidden cabinet', 30);
  perform pg_temp.add_location(v_site, v_child, 'On desk', 40);

  perform pg_temp.add_location(v_site, null, 'Front office', 20);

  -- Closet 1
  v_parent := pg_temp.add_location(v_site, null, 'Closet 1', 30);
  perform pg_temp.add_location(v_site, v_parent, 'Back shelf', 10);
  perform pg_temp.add_location(v_site, v_parent, 'Left shelf', 20);
  perform pg_temp.add_location(v_site, v_parent, 'Right shelf', 30);

  -- Speakeasy
  v_parent := pg_temp.add_location(v_site, null, 'Speakeasy', 40);
  perform pg_temp.add_location(v_site, v_parent, 'Bar', 10);
  perform pg_temp.add_location(v_site, v_parent, 'Shuffleboard / darts', 20);
  perform pg_temp.add_location(v_site, v_parent, 'Fridge', 30);
  perform pg_temp.add_location(v_site, v_parent, 'Ball storage', 40);
  perform pg_temp.add_location(v_site, v_parent, 'Golf bag', 50);
  perform pg_temp.add_location(v_site, v_parent, 'Desktop', 60);
  perform pg_temp.add_location(v_site, v_parent, 'Sim', 70);

  -- Simulator bays share one layout
  foreach v_sim in array array['Sim 1', 'Sim 2', 'Sim 3', 'Sim 4'] loop
    v_i := v_i + 1;
    v_parent := pg_temp.add_location(v_site, null, v_sim, 50 + v_i);
    perform pg_temp.add_location(v_site, v_parent, 'Ball storage', 10);
    perform pg_temp.add_location(v_site, v_parent, 'Golf bag', 20);
    perform pg_temp.add_location(v_site, v_parent, 'Desktop', 30);
    perform pg_temp.add_location(v_site, v_parent, 'Sim', 40);
  end loop;

  perform pg_temp.add_location(v_site, null, 'Main area', 60);

  v_parent := pg_temp.add_location(v_site, null, 'Offices', 70);
  perform pg_temp.add_location(v_site, v_parent, 'Phone booth', 10);
  perform pg_temp.add_location(v_site, v_parent, 'Porthole', 20);

  perform pg_temp.add_location(v_site, null, 'Courtyard', 80);
  perform pg_temp.add_location(v_site, null, 'Backyard', 90);
  perform pg_temp.add_location(v_site, null, 'Wellness area', 100);
  perform pg_temp.add_location(v_site, null, 'Gym', 110);
  perform pg_temp.add_location(v_site, null, 'Lounge', 120);
  perform pg_temp.add_location(v_site, null, 'Closet 2', 130);
  perform pg_temp.add_location(v_site, null, 'Closet 3', 140);
  perform pg_temp.add_location(v_site, null, 'Laundry room', 150);
  perform pg_temp.add_location(v_site, null, 'Bathrooms', 160);
  perform pg_temp.add_location(v_site, null, 'Locker rooms', 170);
  perform pg_temp.add_location(v_site, null, 'Back offices', 180);

  -- Categories (icon = Lucide icon name used by the app)
  insert into public.categories (name, description, icon, sort_order) values
    ('Cleaning Supplies', 'Disinfectants, glass cleaner, mops, sponges', 'spray-can', 10),
    ('Bathroom Supplies', 'Shampoo, conditioner, body wash, soap', 'bath', 20),
    ('Paper Products', 'Toilet paper, paper towels, tissues, napkins', 'scroll-text', 30),
    ('Towels & Linens', 'Bath towels, hand towels, washcloths', 'layers', 40),
    ('Laundry Supplies', 'Detergent, softener, stain remover', 'washing-machine', 50),
    ('Office Supplies', 'Pens, paper, staplers, printer ink', 'paperclip', 60),
    ('Front Desk Supplies', 'Business cards, signage, member materials', 'concierge-bell', 70),
    ('Member Amenities', 'Complimentary products, toiletries, other member offerings', 'gift', 80),
    ('Retail Merchandise', 'Items sold to members', 'shopping-bag', 90),
    ('Golf & Simulator', 'Balls, tees, gloves, hitting mats, screens, projector parts', 'flag', 100),
    ('Fitness Equipment', 'Weights, mats, resistance bands, accessories', 'dumbbell', 110),
    ('Sauna Supplies', 'Buckets, ladles, thermometers, hygrometers', 'flame', 120),
    ('Cold Plunge Supplies', 'Filters, chemicals, cleaning tools', 'snowflake', 130),
    ('Pool Supplies', 'Cleaning equipment, maintenance supplies', 'waves', 140),
    ('Kitchen & Lounge Supplies', 'Cups, plates, utensils, coffee supplies', 'coffee', 150),
    ('Safety & First Aid', 'First aid kits, gloves, safety equipment', 'cross', 160),
    ('Maintenance & Repair', 'Tools, hardware, replacement parts', 'wrench', 170),
    ('Furniture & Fixtures', 'Chairs, tables, shelving, storage', 'armchair', 180),
    ('Electronics & Technology', 'Tablets, chargers, TVs, remotes', 'monitor-smartphone', 190),
    ('Event Supplies', 'Decorations, serving supplies, event equipment', 'party-popper', 200),
    ('Seasonal & Decorations', 'Holiday and event decorations', 'sparkles', 210);
end;
$$;
