-- Club 2 goes through about 4-5 jars of trail mix a week, so the numbers from
-- Club 3's spreadsheet (Reorder at 2, Par 4) ran out between orders. Set by the
-- club's operations manager: Reorder at 4, Par 8. Only changed if nobody has
-- set different numbers in the app since.

update public.item_site_settings s
set par_level = 4, restock_to = 8
from public.items i
where i.id = s.item_id
  and i.name = 'Fisher mixed nuts - indulgent'
  and not i.is_archived
  and s.site_id = (select id from public.sites where not is_archived order by created_at, id limit 1)
  and s.par_level = 2 and s.restock_to = 4;
