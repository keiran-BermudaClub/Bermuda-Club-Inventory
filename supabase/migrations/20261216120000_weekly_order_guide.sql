-- =====================================================================
-- 3A: Weekly order guide (replaces the weekly order spreadsheet)
--
--   item_site_settings   par_level  = "Reorder at"
--                        restock_to = "Par" (fill back up to)
--                        on_order_guide = on the weekly order at this club
--   order_counts         one row per weekly count. A place counts as done when
--                        stock.last_counted_at is on or after started_at, so
--                        the counts themselves are ordinary ledger entries.
--   purchase_orders      what was ordered, when and by whom
--     └─ purchase_order_lines   items, quantities and prices; what arrived
--
-- Anyone at the club can start, do and finish a count. Orders (they carry
-- prices) are for managers and admins. Orders and counts change only through
-- the functions below.
-- =====================================================================

alter table public.item_site_settings
  add column on_order_guide boolean not null default false;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table public.order_counts (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  started_at timestamptz not null default now(),
  started_by uuid references public.profiles (id) on delete set null,
  finished_at timestamptz,
  finished_by uuid references public.profiles (id) on delete set null
);
-- One count at a time per club, so two people walk the same list.
create unique index order_counts_one_open on public.order_counts (site_id) where finished_at is null;
create index order_counts_site_idx on public.order_counts (site_id, started_at desc);

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id),
  vendor_id uuid references public.vendors (id),
  status text not null default 'ordered' check (status in ('ordered', 'received', 'cancelled')),
  ordered_at timestamptz not null default now(),
  ordered_by uuid references public.profiles (id) on delete set null,
  closed_at timestamptz,
  closed_by uuid references public.profiles (id) on delete set null,
  note text check (note is null or char_length(note) <= 500),
  is_imported boolean not null default false,
  created_at timestamptz not null default now()
);
create index purchase_orders_site_idx on public.purchase_orders (site_id, ordered_at desc);

-- Quantities are in packs (whatever it's bought by). Name, unit and pack size
-- are copied at the time, so renaming an item never rewrites an old order.
create table public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.purchase_orders (id) on delete cascade,
  item_id uuid not null references public.items (id),
  item_name text not null,
  pack_unit text not null,
  units_per_pack integer not null default 1 check (units_per_pack > 0),
  quantity numeric(12, 2) not null check (quantity > 0),
  pack_price numeric(10, 2) check (pack_price is null or pack_price >= 0),
  received_quantity numeric(12, 2) not null default 0 check (received_quantity >= 0),
  unique (order_id, item_id)
);
create index purchase_order_lines_item_idx on public.purchase_order_lines (item_id);

alter table public.order_counts enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_lines enable row level security;

create policy "order_counts: members read" on public.order_counts
  for select to authenticated using (private.can_access_site(site_id));
create policy "purchase_orders: managers read" on public.purchase_orders
  for select to authenticated using (private.can_manage_site(site_id));
create policy "purchase_order_lines: managers read" on public.purchase_order_lines
  for select to authenticated using (
    exists (
      select 1 from public.purchase_orders o
      where o.id = order_id and private.can_manage_site(o.site_id)
    )
  );

revoke all on public.order_counts, public.purchase_orders, public.purchase_order_lines from anon, authenticated;
grant select on public.order_counts, public.purchase_orders, public.purchase_order_lines to authenticated;

-- ---------------------------------------------------------------------
-- The weekly count
-- ---------------------------------------------------------------------

-- Opens this week's count, or returns the one already open.
-- p_fresh: close an old unfinished one and start again.
create function public.start_order_count(p_site_id uuid, p_fresh boolean default false)
returns public.order_counts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count public.order_counts;
begin
  if not private.can_access_site(p_site_id) then
    raise exception 'You do not have access to this club site.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('order_count:' || p_site_id::text));

  select * into v_count from public.order_counts where site_id = p_site_id and finished_at is null;
  if found and not coalesce(p_fresh, false) then
    return v_count;
  end if;
  update public.order_counts
  set finished_at = now(), finished_by = auth.uid()
  where site_id = p_site_id and finished_at is null;

  insert into public.order_counts (site_id, started_by)
  values (p_site_id, auth.uid())
  returning * into v_count;
  return v_count;
end;
$$;

create function public.finish_order_count(p_count_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count public.order_counts;
begin
  select * into v_count from public.order_counts where id = p_count_id for update;
  if not found or not private.can_access_site(v_count.site_id) then
    raise exception 'That count was not found.' using errcode = '42501';
  end if;
  update public.order_counts
  set finished_at = now(), finished_by = auth.uid()
  where id = p_count_id and finished_at is null;
end;
$$;

-- ---------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------

-- Saves what was just ordered. p_lines: [{item_id, quantity, pack_price}],
-- quantities in packs. A new price becomes the item's cost (last price paid).
-- Also finishes the open count, since its order has been placed.
create function public.place_order(
  p_site_id uuid,
  p_lines jsonb,
  p_vendor_id uuid default null,
  p_note text default null
)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.purchase_orders;
  v_entry jsonb;
  v_item public.items;
  v_quantity numeric;
  v_price numeric;
  v_per_pack integer;
  v_cost numeric;
begin
  if not private.can_manage_site(p_site_id) then
    raise exception 'Only managers and admins can place orders.' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'There is nothing to order.';
  end if;
  if jsonb_array_length(p_lines) > 300 then
    raise exception 'Order at most 300 items at a time.';
  end if;

  insert into public.purchase_orders (site_id, vendor_id, ordered_by, note)
  values (p_site_id, p_vendor_id, auth.uid(), nullif(btrim(p_note), ''))
  returning * into v_order;

  for v_entry in select value from jsonb_array_elements(p_lines) loop
    select * into v_item from public.items where id = (v_entry->>'item_id')::uuid;
    if not found or v_item.is_archived then
      raise exception 'One of these items is no longer in the app. Reload the page and try again.';
    end if;
    v_quantity := (v_entry->>'quantity')::numeric;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Enter how many % to order.', v_item.name;
    end if;
    v_price := (v_entry->>'pack_price')::numeric;
    v_per_pack := coalesce(v_item.units_per_order, 1);

    insert into public.purchase_order_lines (
      order_id, item_id, item_name, pack_unit, units_per_pack, quantity, pack_price
    ) values (
      v_order.id, v_item.id, v_item.name,
      case when v_per_pack > 1 then coalesce(v_item.order_unit, 'pack') else v_item.unit end,
      v_per_pack, v_quantity, v_price
    );

    if v_price is not null then
      select c.unit_cost into v_cost from public.item_costs c where c.item_id = v_item.id;
      if v_cost is null or round(v_cost * v_per_pack, 2) <> round(v_price, 2) then
        insert into public.item_costs (item_id, unit_cost)
        values (v_item.id, round(v_price / v_per_pack, 2))
        on conflict (item_id) do update
          set unit_cost = excluded.unit_cost, updated_by = auth.uid();
      end if;
    end if;
  end loop;

  update public.order_counts
  set finished_at = now(), finished_by = auth.uid()
  where site_id = p_site_id and finished_at is null;

  return v_order;
end;
$$;

-- Something arrived. p_lines: [{line_id, quantity (packs), location_id}].
--   p_add_stock false → already on the shelf and counted: just tick it off.
--   p_close           → nothing more is coming, even if some came short.
create function public.receive_order(
  p_order_id uuid,
  p_lines jsonb,
  p_close boolean default false,
  p_add_stock boolean default true
)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.purchase_orders;
  v_line public.purchase_order_lines;
  v_entry jsonb;
  v_quantity numeric;
  v_location_id uuid;
begin
  select * into v_order from public.purchase_orders where id = p_order_id for update;
  if not found or not private.can_manage_site(v_order.site_id) then
    raise exception 'Only managers and admins can check in deliveries.' using errcode = '42501';
  end if;
  if v_order.status <> 'ordered' then
    raise exception 'This order is already closed.';
  end if;

  for v_entry in
    select value from jsonb_array_elements(
      case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end
    )
  loop
    select * into v_line from public.purchase_order_lines
    where id = (v_entry->>'line_id')::uuid and order_id = v_order.id
    for update;
    if not found then
      raise exception 'One of those items is not on this order.';
    end if;
    v_quantity := coalesce((v_entry->>'quantity')::numeric, 0);
    continue when v_quantity = 0;
    if v_quantity < 0 then
      raise exception 'Quantity must be zero or more.';
    end if;

    if coalesce(p_add_stock, true) then
      v_location_id := nullif(v_entry->>'location_id', '')::uuid;
      if v_location_id is null or not exists (
        select 1 from public.locations where id = v_location_id and site_id = v_order.site_id
      ) then
        raise exception 'Choose where % goes.', v_line.item_name;
      end if;
      perform public.record_stock_change(
        v_line.item_id, v_location_id, 'receive', v_quantity * v_line.units_per_pack,
        'Delivery, ordered ' || to_char(v_order.ordered_at at time zone 'America/New_York', 'Mon FMDD')
      );
    end if;

    update public.purchase_order_lines
    set received_quantity = received_quantity + v_quantity
    where id = v_line.id;
  end loop;

  if coalesce(p_close, false) or not exists (
    select 1 from public.purchase_order_lines
    where order_id = v_order.id and received_quantity < quantity
  ) then
    update public.purchase_orders
    set status = 'received', closed_at = now(), closed_by = auth.uid()
    where id = v_order.id
    returning * into v_order;
  end if;
  return v_order;
end;
$$;

-- Marked as ordered by mistake, or the whole order was cancelled.
create function public.cancel_order(p_order_id uuid)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.purchase_orders;
begin
  select * into v_order from public.purchase_orders where id = p_order_id for update;
  if not found or not private.can_manage_site(v_order.site_id) then
    raise exception 'Only managers and admins can cancel orders.' using errcode = '42501';
  end if;
  if v_order.status <> 'ordered' then
    raise exception 'This order is already closed.';
  end if;
  if exists (
    select 1 from public.purchase_order_lines where order_id = v_order.id and received_quantity > 0
  ) then
    raise exception 'Some of this order already arrived, so it can''t be cancelled. Close it instead.';
  end if;
  update public.purchase_orders
  set status = 'cancelled', closed_at = now(), closed_by = auth.uid()
  where id = v_order.id
  returning * into v_order;
  return v_order;
end;
$$;

-- "We don't stock this any more": sets any leftovers to zero (recorded in the
-- history like every other change) and archives the item, in one step.
create function public.retire_item(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stock record;
begin
  if not private.is_manager() then
    raise exception 'Only managers and admins can archive items.' using errcode = '42501';
  end if;
  for v_stock in
    select s.location_id, s.site_id, l.is_archived
    from public.stock s join public.locations l on l.id = s.location_id
    where s.item_id = p_item_id and s.quantity > 0
    order by s.location_id
  loop
    if not private.can_manage_site(v_stock.site_id) then
      raise exception 'Another club still has some of this item, so only an admin can archive it.' using errcode = '42501';
    end if;
    perform public.record_stock_change(p_item_id, v_stock.location_id, 'count', 0, 'No longer stocked');
  end loop;
  update public.items set is_archived = true where id = p_item_id;
end;
$$;

revoke all on function public.start_order_count(uuid, boolean) from public, anon;
revoke all on function public.finish_order_count(uuid) from public, anon;
revoke all on function public.place_order(uuid, jsonb, uuid, text) from public, anon;
revoke all on function public.receive_order(uuid, jsonb, boolean, boolean) from public, anon;
revoke all on function public.cancel_order(uuid) from public, anon;
revoke all on function public.retire_item(uuid) from public, anon;
grant execute on function public.start_order_count(uuid, boolean) to authenticated;
grant execute on function public.finish_order_count(uuid) to authenticated;
grant execute on function public.place_order(uuid, jsonb, uuid, text) to authenticated;
grant execute on function public.receive_order(uuid, jsonb, boolean, boolean) to authenticated;
grant execute on function public.cancel_order(uuid) to authenticated;
grant execute on function public.retire_item(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- save_item: now also saves Par and the weekly-order switch.
--   p_on_order_guide null → a page from before this update is saving: leave
--                           Par and the switch as they were.
-- ---------------------------------------------------------------------
drop function public.save_item(
  text, uuid, uuid, uuid, public.item_type, text, text[], text, text, integer,
  uuid, text, text, numeric, text, text, text, numeric, numeric, uuid, numeric
);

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
  p_first_quantity numeric default null,
  p_restock_to numeric default null,
  p_on_order_guide boolean default null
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
  if p_on_order_guide and (p_par_level is null or p_restock_to is null) then
    raise exception 'Items on the weekly order need both numbers: Reorder at and Par.';
  end if;
  if p_on_order_guide is not null and p_restock_to < p_par_level then
    raise exception 'Par can''t be less than Reorder at.';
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
    insert into public.item_site_settings (item_id, site_id, par_level, restock_to, on_order_guide)
    values (
      v_item.id, p_site_id, p_par_level,
      case when p_on_order_guide is null then null else p_restock_to end,
      coalesce(p_on_order_guide, false)
    )
    on conflict (item_id, site_id) do update
      set par_level = excluded.par_level,
          restock_to = case
            when p_on_order_guide is not null then excluded.restock_to
            when public.item_site_settings.restock_to < excluded.par_level then null
            else public.item_site_settings.restock_to
          end,
          on_order_guide = coalesce(p_on_order_guide, public.item_site_settings.on_order_guide),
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
  uuid, text, text, numeric, text, text, text, numeric, numeric, uuid, numeric, numeric, boolean
) from public, anon;
grant execute on function public.save_item(
  text, uuid, uuid, uuid, public.item_type, text, text[], text, text, integer,
  uuid, text, text, numeric, text, text, text, numeric, numeric, uuid, numeric, numeric, boolean
) to authenticated;

-- ---------------------------------------------------------------------
-- import_items: the same as before, plus Par ("restock_to").
-- ---------------------------------------------------------------------
create or replace function public.import_items(p_site_id uuid, p_items jsonb)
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
          p_par_level => (v_entry->>'par_level')::numeric,
          p_restock_to => (v_entry->>'restock_to')::numeric,
          p_on_order_guide => false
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
