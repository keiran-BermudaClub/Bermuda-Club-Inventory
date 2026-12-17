-- =====================================================================
-- 3A-4: this is Club 2 (Sorrento Valley), and 16 items get real Amazon links.
--
-- The links come from Club 2's own Amazon Business order report (Dec 16, 2026),
-- checked with the club's operations manager. A link is only filled in where
-- the item still has the search link (or short link) the spreadsheet gave it,
-- so anything someone has since typed in the app is left alone. The same goes
-- for prices: only items without one get one.
-- Safe to run again.
-- =====================================================================

update public.sites
set name = 'Bermuda Club 2 – Sorrento Valley'
where id = (select id from public.sites where not is_archived order by created_at, id limit 1)
  and name = 'Bermuda Club';

create temporary table club_2_links as
  select * from (values
    ('Almond Milk Barista Blend', 'Califia Farms Almond Barista Blend, 32 oz, 6-pack', 'B01H0EQBAQ', null::numeric),
    ('Oat Milk Barista Blend Pack of 6', 'Califia Farms Oat Barista Blend, 32 oz, 6-pack', 'B07PBFNYXV', null),
    ('Goldfish Cheddar Crackers, 27.3 oz carton', null, 'B0BZB51C1R', null),
    ('Fisher mixed nuts', null, 'B089LJB5F5', 16.49),
    ('Fisher mixed nuts - indulgent', null, 'B08B4L8LLN', 16.59),
    ('Tide pods', null, 'B0BJMV9BXJ', 24.05),
    ('Paper towels', null, 'B09BWFX1L6', null),
    ('Amazon Basics 2-Ply Toilet Paper, 30 Ultra Rolls', null, 'B0CM37ZZLK', null),
    ('Amazon Basics Liquid Dish Soap, 30 oz', null, 'B09NQ42ZZT', null),
    ('Amazon Basics AA Batteries, 48 ct', null, 'B00MNV8E0C', null),
    ('Always Ultra Thin Pads, Size 4 Overnight, 96 ct', null, 'B0BG3G11V2', null),
    ('BARBICIDE Disinfectant Concentrate, half gallon, 2-pack', null, 'B00KTH6SF0', null),
    ('Reli. 55-60 Gal Heavy Duty Trash Bags, 150 ct', null, 'B07C4BMSH4', null),
    ('Reli. Flushable Toilet Seat Covers, 2000 ct', null, 'B09T1Z1DF4', null),
    ('Splash Hog Urinal Screens, Clean Scent, 6-pack', null, 'B07CRBV45V', null),
    ('Tork Multifold Hand Towel H2, 16 x 250 (MB540A)', null, 'B00M6XTBJK', null)
  ) as t(name, sheet_name, asin, price);

update public.items i
set purchase_url = 'https://www.amazon.com/dp/' || l.asin
from club_2_links l
where not i.is_archived
  and lower(btrim(i.name)) in (lower(l.name), lower(l.sheet_name))
  and (i.purchase_url is null or i.purchase_url ~ '^https://(www\.amazon\.com/s\?|a\.co/)');

insert into public.item_costs as c (item_id, unit_cost)
select i.id, l.price
from club_2_links l
join public.items i on lower(btrim(i.name)) = lower(l.name) and not i.is_archived
where l.price is not null
on conflict (item_id) do update set unit_cost = excluded.unit_cost
where c.unit_cost is null;

drop table club_2_links;
