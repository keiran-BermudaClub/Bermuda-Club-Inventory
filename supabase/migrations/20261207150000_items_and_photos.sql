-- Phase 1C: items, photos and first quantities.
--
--   * A "photos" storage bucket. Photos are shrunk on the phone before
--     upload. Anyone signed in to the app can view them; only managers and
--     admins can add or remove them. File names are long random codes.
--   * save_item(): saves an item, its unit cost, its par level for one club
--     and (for a new item) where it is kept, all at once. Runs with the
--     caller's own permissions, so the existing security rules still apply.
--   * Two new rules: no two active items share a name, and an item can't be
--     archived while some are still on hand (same rule as locations).

-- ---------------------------------------------------------------------
-- Photo storage
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy "photos: managers upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] in ('items', 'locations')
    and (select private.is_manager())
  );

create policy "photos: managers read" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and (select private.is_manager()));

create policy "photos: managers delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (select private.is_manager()));

-- ---------------------------------------------------------------------
-- Item rules
-- ---------------------------------------------------------------------

-- "Shampoo" can't be added twice. Archived names can be reused.
create unique index items_name_key on public.items (lower(btrim(name))) where not is_archived;

-- Like locations: count or move stock out before archiving. Security definer
-- so it also sees stock at clubs the person can't access.
create function private.items_guard_archive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_archived and not old.is_archived and exists (
    select 1 from public.stock s where s.item_id = new.id and s.quantity > 0
  ) then
    raise exception 'This item still has stock on hand. Set those quantities to zero first.';
  end if;
  return new;
end;
$$;

create trigger items_guard_archive before update on public.items
  for each row execute function private.items_guard_archive();

-- ---------------------------------------------------------------------
-- Save an item in one step.
--   p_id null            → add a new item, otherwise update that item
--   p_site_id            → the club the par level applies to
--   p_unit_cost null     → no cost on file
--   p_first_location_id  → new items only: where it's kept, with
--                          p_first_quantity as the starting count
-- ---------------------------------------------------------------------
create function public.save_item(
  p_name text,
  p_id uuid default null,
  p_site_id uuid default null,
  p_category_id uuid default null,
  p_item_type public.item_type default 'consumable',
  p_unit text default 'each',
  p_aliases text[] default '{}',
  p_description text default null,
  p_order_unit text default null,
  p_units_per_order integer default null,
  p_vendor_id uuid default null,
  p_vendor_sku text default null,
  p_purchase_url text default null,
  p_retail_price numeric default null,
  p_barcode text default null,
  p_photo_path text default null,
  p_notes text default null,
  p_unit_cost numeric default null,
  p_par_level numeric default null,
  p_first_location_id uuid default null,
  p_first_quantity numeric default null
)
returns public.items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item public.items;
begin
  if not private.is_manager() then
    raise exception 'Only managers and admins can add or edit items.' using errcode = '42501';
  end if;
  if p_site_id is not null and not private.can_manage_site(p_site_id) then
    raise exception 'You do not manage this club site.' using errcode = '42501';
  end if;
  if p_first_location_id is not null and p_id is not null then
    raise exception 'Use Place in a location to add an existing item somewhere new.';
  end if;

  if p_id is null then
    insert into public.items (
      name, category_id, item_type, unit, aliases, description,
      order_unit, units_per_order, vendor_id, vendor_sku, purchase_url,
      retail_price, barcode, photo_path, notes
    ) values (
      p_name, p_category_id, coalesce(p_item_type, 'consumable'), coalesce(nullif(btrim(p_unit), ''), 'each'),
      coalesce(p_aliases, '{}'), nullif(btrim(p_description), ''),
      nullif(btrim(p_order_unit), ''), p_units_per_order, p_vendor_id,
      nullif(btrim(p_vendor_sku), ''), nullif(btrim(p_purchase_url), ''),
      p_retail_price, nullif(btrim(p_barcode), ''), p_photo_path, nullif(btrim(p_notes), '')
    )
    returning * into v_item;
  else
    update public.items set
      name = p_name,
      category_id = p_category_id,
      item_type = coalesce(p_item_type, 'consumable'),
      unit = coalesce(nullif(btrim(p_unit), ''), 'each'),
      aliases = coalesce(p_aliases, '{}'),
      description = nullif(btrim(p_description), ''),
      order_unit = nullif(btrim(p_order_unit), ''),
      units_per_order = p_units_per_order,
      vendor_id = p_vendor_id,
      vendor_sku = nullif(btrim(p_vendor_sku), ''),
      purchase_url = nullif(btrim(p_purchase_url), ''),
      retail_price = p_retail_price,
      barcode = nullif(btrim(p_barcode), ''),
      photo_path = p_photo_path,
      notes = nullif(btrim(p_notes), '')
    where id = p_id
    returning * into v_item;
    if not found then
      raise exception 'That item was not found.';
    end if;
  end if;

  if p_unit_cost is null then
    delete from public.item_costs where item_id = v_item.id;
  else
    insert into public.item_costs (item_id, unit_cost)
    values (v_item.id, p_unit_cost)
    on conflict (item_id) do update
      set unit_cost = excluded.unit_cost, updated_by = auth.uid();
  end if;

  if p_site_id is not null then
    insert into public.item_site_settings (item_id, site_id, par_level)
    values (v_item.id, p_site_id, p_par_level)
    on conflict (item_id, site_id) do update
      set par_level = excluded.par_level,
          restock_to = case
            when public.item_site_settings.restock_to < excluded.par_level then null
            else public.item_site_settings.restock_to
          end,
          updated_by = auth.uid();
  end if;

  if p_first_location_id is not null then
    perform public.record_stock_change(
      v_item.id, p_first_location_id, 'initial', coalesce(p_first_quantity, 0), null
    );
  end if;

  return v_item;
end;
$$;

revoke all on function public.save_item(
  text, uuid, uuid, uuid, public.item_type, text, text[], text, text, integer,
  uuid, text, text, numeric, text, text, text, numeric, numeric, uuid, numeric
) from public, anon;
grant execute on function public.save_item(
  text, uuid, uuid, uuid, public.item_type, text, text[], text, text, integer,
  uuid, text, text, numeric, text, text, text, numeric, numeric, uuid, numeric
) to authenticated;
