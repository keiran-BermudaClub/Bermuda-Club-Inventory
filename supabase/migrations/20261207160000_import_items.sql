-- =====================================================================
-- Spreadsheet import: add many items at once.
--
-- p_items is a list (JSON array, at most 500). Each entry is either:
--   * a new item: its details, plus where it's kept and how many, or
--   * an item already in the app (existing_item_id): only NEW places are
--     added. Its details are never changed, and places it's already in are
--     skipped, so running the same import twice adds nothing the second time.
-- Vendors are matched by name; new ones are added.
--
-- One call is all-or-nothing: if any entry fails, nothing from the call is
-- saved, and the error names the item that failed.
-- =====================================================================

create function public.import_items(p_site_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_entry jsonb;
  v_place jsonb;
  v_name text;
  v_item_id uuid;
  v_vendor_id uuid;
  v_vendor_name text;
  v_location_id uuid;
  v_items integer := 0;
  v_places integer := 0;
  v_vendors integer := 0;
begin
  if not private.is_manager() then
    raise exception 'Only managers and admins can import items.' using errcode = '42501';
  end if;
  if p_site_id is null or not private.can_manage_site(p_site_id) then
    raise exception 'You do not manage this club site.' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Nothing to import.';
  end if;
  if jsonb_array_length(p_items) > 500 then
    raise exception 'Import at most 500 items at a time.';
  end if;

  begin
    for v_entry in select value from jsonb_array_elements(p_items) loop
      v_name := btrim(v_entry->>'name');
      v_item_id := nullif(v_entry->>'existing_item_id', '')::uuid;

      if v_item_id is null then
        -- Vendor by name (any spelling of capitals), added if new.
        v_vendor_id := null;
        v_vendor_name := nullif(btrim(v_entry->>'vendor_name'), '');
        if v_vendor_name is not null then
          select id into v_vendor_id from public.vendors
          where lower(btrim(name)) = lower(v_vendor_name)
          order by is_archived, created_at
          limit 1;
          if v_vendor_id is null then
            insert into public.vendors (name) values (v_vendor_name) returning id into v_vendor_id;
            v_vendors := v_vendors + 1;
          end if;
        end if;

        select s.id into v_item_id from public.save_item(
          p_name => v_name,
          p_site_id => p_site_id,
          p_category_id => nullif(v_entry->>'category_id', '')::uuid,
          p_item_type => coalesce(nullif(v_entry->>'item_type', ''), 'consumable')::public.item_type,
          p_unit => coalesce(nullif(btrim(v_entry->>'unit'), ''), 'each'),
          p_aliases => coalesce(array(
            select jsonb_array_elements_text(
              case when jsonb_typeof(v_entry->'aliases') = 'array' then v_entry->'aliases' else '[]'::jsonb end
            )
          ), '{}'),
          p_description => v_entry->>'description',
          p_order_unit => v_entry->>'order_unit',
          p_units_per_order => (v_entry->>'units_per_order')::integer,
          p_vendor_id => v_vendor_id,
          p_vendor_sku => v_entry->>'vendor_sku',
          p_purchase_url => v_entry->>'purchase_url',
          p_retail_price => (v_entry->>'retail_price')::numeric,
          p_barcode => v_entry->>'barcode',
          p_notes => v_entry->>'notes',
          p_unit_cost => (v_entry->>'unit_cost')::numeric,
          p_par_level => (v_entry->>'par_level')::numeric
        ) s;
        v_items := v_items + 1;
      elsif not exists (select 1 from public.items where id = v_item_id and not is_archived) then
        raise exception 'This item is no longer in the app. Check the file again and retry.';
      end if;

      for v_place in
        select value from jsonb_array_elements(
          case when jsonb_typeof(v_entry->'places') = 'array' then v_entry->'places' else '[]'::jsonb end
        )
      loop
        v_location_id := (v_place->>'location_id')::uuid;
        if not exists (
          select 1 from public.locations where id = v_location_id and site_id = p_site_id
        ) then
          raise exception 'One of its locations is not at this club.';
        end if;
        -- Already kept there: leave the existing count alone.
        continue when exists (
          select 1 from public.stock where item_id = v_item_id and location_id = v_location_id
        );
        perform public.record_stock_change(
          v_item_id, v_location_id, 'initial',
          coalesce((v_place->>'quantity')::numeric, 0),
          'Imported from a spreadsheet'
        );
        v_places := v_places + 1;
      end loop;
    end loop;
  exception when others then
    -- Undo the whole call and say which item it stopped at, in plain words.
    if sqlerrm like '%items_name_key%' then
      raise exception 'There''s already an item called “%”. Import the file again: items already in the app are only placed, not added twice.', v_name
        using errcode = sqlstate;
    elsif sqlerrm like '%items_barcode_key%' then
      raise exception 'Another item already has the barcode given for “%”.', v_name using errcode = sqlstate;
    else
      raise exception 'Couldn''t add “%”: %', coalesce(v_name, 'an item'), sqlerrm using errcode = sqlstate;
    end if;
  end;

  return jsonb_build_object('items', v_items, 'places', v_places, 'vendors', v_vendors);
end;
$$;

revoke all on function public.import_items(uuid, jsonb) from public, anon;
grant execute on function public.import_items(uuid, jsonb) to authenticated;
