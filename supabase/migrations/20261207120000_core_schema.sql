-- =====================================================================
-- Bermuda Club Inventory · Phase 1A · Core schema
--
--   sites ─< locations (tree, at most 6 levels) ─< stock >─ items
--                                                    │        ├─ categories
--   profiles (people + role) ─< site_members         │        ├─ vendors
--                                                    │        ├─ item_costs (managers only)
--   inventory_transactions (append-only ledger) ─────┘        └─ item_site_settings (par per site)
--
-- Rules enforced here, not just in the app:
--   * Quantities change ONLY through record_stock_change() / move_stock(),
--     which write the ledger row and update stock together.
--   * The ledger can never be edited or deleted.
--   * Row-level security: admin (all sites) · manager · staff, scoped by site.
-- =====================================================================

create extension if not exists pg_trgm with schema extensions;

-- Helper functions live in a schema that is NOT exposed through the API.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
grant usage on schema private to supabase_auth_admin;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
create type public.app_role as enum ('admin', 'manager', 'staff');
create type public.item_type as enum ('consumable', 'asset', 'retail');
create type public.asset_tracking as enum ('group', 'individual');
create type public.stock_change_type as enum (
  'initial',     -- first quantity when an item is placed somewhere (managers)
  'take',        -- taken from storage for use
  'add',         -- put back / topped up
  'receive',     -- delivery arrived
  'count',       -- physical count: sets the total, records the difference
  'sold',        -- retail sale
  'damaged',
  'lost',
  'found',
  'move_out',    -- moved to another location (paired with move_in)
  'move_in',
  'correction'   -- manager fixes a mistake: sets the total
);

-- ---------------------------------------------------------------------
-- Small utilities
-- ---------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Short, unambiguous code for QR links (no 0/O, 1/I/L).
create function private.short_code(len integer default 6)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  chars constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  result text := '';
begin
  for i in 1..len loop
    result := result || substr(chars, 1 + floor(random() * length(chars))::integer, 1);
  end loop;
  return result;
end;
$$;

-- ---------------------------------------------------------------------
-- Sites (club locations) and people
-- ---------------------------------------------------------------------
create table public.sites (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  address text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index sites_name_key on public.sites (lower(btrim(name)));
create trigger sites_set_updated_at before update on public.sites
  for each row execute function private.set_updated_at();

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  role public.app_role not null default 'staff',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.site_members (
  site_id uuid not null references public.sites (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (site_id, user_id)
);
create index site_members_user_idx on public.site_members (user_id);

-- ---------------------------------------------------------------------
-- Access helpers (security definer so policies don't recurse)
-- ---------------------------------------------------------------------
create function private.my_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.is_active;
$$;

create function private.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.my_role() is not null;
$$;

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() = 'admin', false);
$$;

create function private.is_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() in ('admin', 'manager'), false);
$$;

create function private.can_access_site(p_site_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.my_role() is null then false
    when private.my_role() = 'admin' then true
    else exists (
      select 1 from public.site_members m
      where m.site_id = p_site_id and m.user_id = auth.uid()
    )
  end;
$$;

create function private.can_manage_site(p_site_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_manager() and private.can_access_site(p_site_id);
$$;

-- New login → profile. The very first person becomes the admin
-- (public sign-up is disabled, so the first account is the owner's).
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_first boolean;
begin
  perform pg_advisory_xact_lock(hashtext('bci_first_admin'));
  select not exists (select 1 from public.profiles) into v_is_first;

  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      split_part(coalesce(new.email, ''), '@', 1)
    ),
    case when v_is_first then 'admin'::public.app_role else 'staff'::public.app_role end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Only admins change roles or deactivate people; never remove the last admin.
create function private.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.role is distinct from old.role or new.is_active is distinct from old.is_active)
     and auth.uid() is not null
     and not private.is_admin() then
    raise exception 'Only an admin can change roles or deactivate people.'
      using errcode = '42501';
  end if;

  if old.role = 'admin' and old.is_active
     and (new.role <> 'admin' or not new.is_active)
     and not exists (
       select 1 from public.profiles
       where role = 'admin' and is_active and id <> old.id
     ) then
    raise exception 'This is the only admin. Make someone else an admin first.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_guard_update before update on public.profiles
  for each row execute function private.guard_profile_update();

-- ---------------------------------------------------------------------
-- Locations: a tree per site, at most 6 levels deep
-- ---------------------------------------------------------------------
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id),
  parent_id uuid references public.locations (id),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text,
  depth smallint not null default 1 check (depth between 1 and 6),
  path_names text[] not null default '{}',
  full_path text not null default '',
  sort_order integer not null default 0,
  qr_code text not null unique default private.short_code(),
  photo_path text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid()
);
-- No two active siblings share a name ("Closet 1" can't appear twice in the same place).
create unique index locations_sibling_name_key on public.locations (
  site_id,
  coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
  lower(btrim(name))
) where not is_archived;
create index locations_site_idx on public.locations (site_id);
create index locations_parent_idx on public.locations (parent_id);
create index locations_full_path_trgm_idx on public.locations
  using gin (full_path extensions.gin_trgm_ops);

create function private.locations_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent public.locations;
  v_cursor uuid;
  v_hops integer := 0;
  v_subtree_height integer;
begin
  new.name := btrim(new.name);

  if tg_op = 'UPDATE' then
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    if new.site_id <> old.site_id then
      raise exception 'A location cannot be moved to a different club site.';
    end if;
  end if;

  if new.parent_id is null then
    new.depth := 1;
    new.path_names := array[new.name];
  else
    if new.parent_id = new.id then
      raise exception 'A location cannot be placed inside itself.';
    end if;

    select * into v_parent from public.locations where id = new.parent_id;
    if not found then
      raise exception 'The parent location was not found.';
    end if;
    if v_parent.site_id <> new.site_id then
      raise exception 'The parent location belongs to a different club site.';
    end if;
    if v_parent.is_archived and not new.is_archived then
      raise exception 'Cannot place a location inside an archived location.';
    end if;

    -- Moving under one of its own sub-locations would create a loop.
    if tg_op = 'UPDATE' and new.parent_id is distinct from old.parent_id then
      v_cursor := new.parent_id;
      while v_cursor is not null and v_hops < 12 loop
        if v_cursor = new.id then
          raise exception 'A location cannot be moved inside one of its own sub-locations.';
        end if;
        select parent_id into v_cursor from public.locations where id = v_cursor;
        v_hops := v_hops + 1;
      end loop;
    end if;

    new.depth := v_parent.depth + 1;
    new.path_names := v_parent.path_names || new.name;
  end if;

  if new.depth > 6 then
    raise exception 'Locations can be nested at most 6 levels deep.';
  end if;

  -- If this location moved deeper, its deepest sub-location must still fit.
  if tg_op = 'UPDATE' and new.depth > old.depth then
    with recursive sub(id, rel) as (
      select l.id, 1 from public.locations l where l.parent_id = new.id
      union all
      select l.id, sub.rel + 1 from public.locations l join sub on l.parent_id = sub.id
      where sub.rel < 12
    )
    select coalesce(max(rel), 0) into v_subtree_height from sub;

    if new.depth + v_subtree_height > 6 then
      raise exception 'Moving it here would nest some sub-locations more than 6 levels deep.';
    end if;
  end if;

  -- Archiving: nothing may still be stored here (or anywhere inside).
  if tg_op = 'UPDATE' and new.is_archived and not old.is_archived then
    if exists (
      with recursive sub(id) as (
        select new.id
        union all
        select l.id from public.locations l join sub on l.parent_id = sub.id
      )
      select 1 from public.stock s join sub on s.location_id = sub.id
      where s.quantity > 0
    ) then
      raise exception 'This location, or one inside it, still holds stock. Move or count it out first.';
    end if;
  end if;

  new.full_path := array_to_string(new.path_names, ' › ');
  return new;
end;
$$;

-- Keep sub-locations in step when a location is renamed, moved or archived.
create function private.locations_after_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.path_names is distinct from old.path_names or new.depth <> old.depth then
    -- Touching the children re-runs locations_before_write for each, recomputing paths.
    update public.locations set path_names = path_names where parent_id = new.id;
  end if;

  if new.is_archived and not old.is_archived then
    update public.locations set is_archived = true
    where parent_id = new.id and not is_archived;
  end if;

  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- Catalog: categories, vendors, items (shared by every club site)
-- ---------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text,
  icon text,
  sort_order integer not null default 0,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index categories_name_key on public.categories (lower(btrim(name)));
create trigger categories_set_updated_at before update on public.categories
  for each row execute function private.set_updated_at();

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  website text,
  contact_name text,
  email text,
  phone text,
  account_number text,
  notes text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vendors_name_key on public.vendors (lower(btrim(name)));
create trigger vendors_set_updated_at before update on public.vendors
  for each row execute function private.set_updated_at();

create table public.items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text,
  category_id uuid references public.categories (id),
  item_type public.item_type not null default 'consumable',
  asset_tracking public.asset_tracking not null default 'group',
  aliases text[] not null default '{}',
  unit text not null default 'each' check (char_length(btrim(unit)) between 1 and 30),
  order_unit text,
  units_per_order integer check (units_per_order is null or units_per_order > 0),
  vendor_id uuid references public.vendors (id),
  vendor_sku text,
  purchase_url text check (purchase_url is null or purchase_url ~* '^https?://'),
  retail_price numeric(10, 2) check (retail_price is null or retail_price >= 0),
  barcode text,
  photo_path text,
  notes text,
  is_archived boolean not null default false,
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid()
);
create index items_category_idx on public.items (category_id);
create index items_vendor_idx on public.items (vendor_id);
create index items_search_trgm_idx on public.items using gin (search_text extensions.gin_trgm_ops);
create unique index items_barcode_key on public.items (barcode)
  where barcode is not null and not is_archived;

create function private.items_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := btrim(new.name);
  new.unit := btrim(new.unit);
  new.aliases := coalesce(
    array(select btrim(a) from unnest(new.aliases) a where btrim(a) <> ''),
    '{}'
  );
  new.search_text := lower(concat_ws(' ',
    new.name,
    array_to_string(new.aliases, ' '),
    new.barcode,
    new.vendor_sku
  ));
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  end if;
  return new;
end;
$$;
create trigger items_before_write before insert or update on public.items
  for each row execute function private.items_before_write();

-- Unit cost is kept apart so staff never receive it.
create table public.item_costs (
  item_id uuid primary key references public.items (id) on delete cascade,
  unit_cost numeric(10, 2) check (unit_cost is null or unit_cost >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid()
);
create trigger item_costs_set_updated_at before update on public.item_costs
  for each row execute function private.set_updated_at();

-- Par levels differ by club, so they live per site.
create table public.item_site_settings (
  item_id uuid not null references public.items (id) on delete cascade,
  site_id uuid not null references public.sites (id) on delete cascade,
  par_level numeric(12, 2) check (par_level is null or par_level >= 0),
  restock_to numeric(12, 2) check (restock_to is null or restock_to >= 0),
  is_reordered boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid(),
  primary key (item_id, site_id),
  check (restock_to is null or par_level is null or restock_to >= par_level)
);
create index item_site_settings_site_idx on public.item_site_settings (site_id);
create trigger item_site_settings_set_updated_at before update on public.item_site_settings
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- Stock (current balance per item per location) and the ledger
-- ---------------------------------------------------------------------
create table public.stock (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items (id),
  location_id uuid not null references public.locations (id),
  site_id uuid not null references public.sites (id),
  quantity numeric(12, 2) not null default 0 check (quantity >= 0),
  location_par numeric(12, 2) check (location_par is null or location_par >= 0),
  last_counted_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  unique (item_id, location_id)
);
create index stock_location_idx on public.stock (location_id);
create index stock_site_idx on public.stock (site_id);

-- Created after `stock` exists because its archive check reads stock.
create trigger locations_before_write before insert or update on public.locations
  for each row execute function private.locations_before_write();
create trigger locations_after_update after update on public.locations
  for each row execute function private.locations_after_update();

create table public.inventory_transactions (
  id bigint generated always as identity primary key,
  site_id uuid not null references public.sites (id),
  item_id uuid not null references public.items (id),
  location_id uuid not null references public.locations (id),
  change_type public.stock_change_type not null,
  quantity_change numeric(12, 2) not null,
  quantity_before numeric(12, 2) not null,
  quantity_after numeric(12, 2) not null check (quantity_after >= 0),
  note text check (note is null or char_length(note) <= 500),
  move_group_id uuid,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index inventory_transactions_item_idx on public.inventory_transactions (item_id, created_at desc);
create index inventory_transactions_location_idx on public.inventory_transactions (location_id, created_at desc);
create index inventory_transactions_site_idx on public.inventory_transactions (site_id, created_at desc);
create index inventory_transactions_user_idx on public.inventory_transactions (created_by, created_at desc);

create function private.ledger_is_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and coalesce(current_setting('app.allow_ledger_delete', true), '') = 'on' then
    return old;
  end if;
  raise exception 'Inventory history cannot be changed or deleted. Record a correction instead.';
end;
$$;
create trigger inventory_transactions_append_only
  before update or delete on public.inventory_transactions
  for each row execute function private.ledger_is_append_only();

-- ---------------------------------------------------------------------
-- The ONLY ways quantities change
-- ---------------------------------------------------------------------

-- p_quantity meaning:
--   take / sold / damaged / lost   → how many to subtract
--   add / receive / found          → how many to add
--   initial / count / correction   → the new total on hand
create function public.record_stock_change(
  p_item_id uuid,
  p_location_id uuid,
  p_change_type public.stock_change_type,
  p_quantity numeric,
  p_note text default null
)
returns public.stock
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := private.my_role();
  v_location public.locations;
  v_item public.items;
  v_stock public.stock;
  v_before numeric(12, 2);
  v_after numeric(12, 2);
begin
  if v_role is null then
    raise exception 'Please sign in again.' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'Quantity must be zero or more.';
  end if;
  if p_change_type in ('move_out', 'move_in') then
    raise exception 'Use move_stock to move items between locations.';
  end if;
  if p_change_type in ('initial', 'correction') and v_role = 'staff' then
    raise exception 'Only managers can set quantities directly. Use Count instead.'
      using errcode = '42501';
  end if;
  if p_change_type in ('take', 'sold', 'damaged', 'lost', 'add', 'receive', 'found')
     and p_quantity = 0 then
    raise exception 'Enter a quantity greater than zero.';
  end if;

  select * into v_location from public.locations where id = p_location_id;
  if not found or v_location.is_archived then
    raise exception 'That location is not available.';
  end if;
  if not private.can_access_site(v_location.site_id) then
    raise exception 'You do not have access to this club site.' using errcode = '42501';
  end if;

  select * into v_item from public.items where id = p_item_id;
  if not found or v_item.is_archived then
    raise exception 'That item is not available.';
  end if;
  if v_item.item_type = 'asset' and v_item.asset_tracking = 'individual' then
    raise exception 'Individually tracked equipment is managed one by one, not by quantity.';
  end if;

  select * into v_stock from public.stock
  where item_id = p_item_id and location_id = p_location_id
  for update;

  if not found then
    if p_change_type in ('take', 'sold', 'damaged', 'lost') then
      raise exception '% is not stocked at %.', v_item.name, v_location.full_path;
    end if;
    insert into public.stock (item_id, location_id, site_id, quantity, updated_by)
    values (p_item_id, p_location_id, v_location.site_id, 0, auth.uid())
    on conflict (item_id, location_id) do nothing;
    select * into v_stock from public.stock
    where item_id = p_item_id and location_id = p_location_id
    for update;
  end if;

  v_before := v_stock.quantity;
  v_after := case
    when p_change_type in ('take', 'sold', 'damaged', 'lost') then v_before - p_quantity
    when p_change_type in ('add', 'receive', 'found') then v_before + p_quantity
    else p_quantity
  end;

  if v_after < 0 then
    raise exception 'Only % % on hand here. Use Count to correct the total.',
      trim_scale(v_before), v_item.unit;
  end if;

  update public.stock
  set quantity = v_after,
      updated_at = now(),
      updated_by = auth.uid(),
      last_counted_at = case
        when p_change_type in ('initial', 'count', 'correction') then now()
        else last_counted_at
      end
  where id = v_stock.id
  returning * into v_stock;

  insert into public.inventory_transactions (
    site_id, item_id, location_id, change_type,
    quantity_change, quantity_before, quantity_after, note, created_by
  ) values (
    v_location.site_id, p_item_id, p_location_id, p_change_type,
    v_after - v_before, v_before, v_after, nullif(btrim(p_note), ''), auth.uid()
  );

  return v_stock;
end;
$$;

-- Move stock between two locations (possibly between clubs). Returns the move id.
create function public.move_stock(
  p_item_id uuid,
  p_from_location_id uuid,
  p_to_location_id uuid,
  p_quantity numeric,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from public.locations;
  v_to public.locations;
  v_item public.items;
  v_from_stock public.stock;
  v_to_stock public.stock;
  v_move_id uuid := gen_random_uuid();
begin
  if private.my_role() is null then
    raise exception 'Please sign in again.' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Enter a quantity greater than zero.';
  end if;
  if p_from_location_id = p_to_location_id then
    raise exception 'Choose a different destination.';
  end if;

  select * into v_from from public.locations where id = p_from_location_id;
  select * into v_to from public.locations where id = p_to_location_id;
  if v_from.id is null or v_to.id is null or v_from.is_archived or v_to.is_archived then
    raise exception 'One of those locations is not available.';
  end if;
  if not private.can_access_site(v_from.site_id) or not private.can_access_site(v_to.site_id) then
    raise exception 'You do not have access to both club sites.' using errcode = '42501';
  end if;

  select * into v_item from public.items where id = p_item_id;
  if not found or v_item.is_archived then
    raise exception 'That item is not available.';
  end if;

  -- Lock both rows in a fixed order to avoid deadlocks.
  perform 1 from public.stock
  where item_id = p_item_id and location_id in (p_from_location_id, p_to_location_id)
  order by location_id
  for update;

  select * into v_from_stock from public.stock
  where item_id = p_item_id and location_id = p_from_location_id;
  if not found or v_from_stock.quantity < p_quantity then
    raise exception 'Only % % available at %.',
      trim_scale(coalesce(v_from_stock.quantity, 0)), v_item.unit, v_from.full_path;
  end if;

  insert into public.stock (item_id, location_id, site_id, quantity, updated_by)
  values (p_item_id, p_to_location_id, v_to.site_id, 0, auth.uid())
  on conflict (item_id, location_id) do nothing;
  select * into v_to_stock from public.stock
  where item_id = p_item_id and location_id = p_to_location_id
  for update;

  update public.stock
  set quantity = quantity - p_quantity, updated_at = now(), updated_by = auth.uid()
  where id = v_from_stock.id;
  update public.stock
  set quantity = quantity + p_quantity, updated_at = now(), updated_by = auth.uid()
  where id = v_to_stock.id;

  insert into public.inventory_transactions (
    site_id, item_id, location_id, change_type,
    quantity_change, quantity_before, quantity_after, note, move_group_id, created_by
  ) values
    (v_from.site_id, p_item_id, p_from_location_id, 'move_out',
     -p_quantity, v_from_stock.quantity, v_from_stock.quantity - p_quantity,
     nullif(btrim(p_note), ''), v_move_id, auth.uid()),
    (v_to.site_id, p_item_id, p_to_location_id, 'move_in',
     p_quantity, v_to_stock.quantity, v_to_stock.quantity + p_quantity,
     nullif(btrim(p_note), ''), v_move_id, auth.uid());

  return v_move_id;
end;
$$;

-- Take an item off a location's list (only when none are left there).
create function public.remove_item_from_location(p_item_id uuid, p_location_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stock public.stock;
begin
  select * into v_stock from public.stock
  where item_id = p_item_id and location_id = p_location_id
  for update;
  if not found then
    return;
  end if;
  if not private.can_manage_site(v_stock.site_id) then
    raise exception 'Only managers can change where items are kept.' using errcode = '42501';
  end if;
  if v_stock.quantity > 0 then
    raise exception 'There are still % here. Count or move them out first.', trim_scale(v_stock.quantity);
  end if;
  delete from public.stock where id = v_stock.id;
end;
$$;

-- How many should normally be kept at one location (e.g. 6 rolls per bathroom).
create function public.set_location_par(p_item_id uuid, p_location_id uuid, p_par numeric)
returns public.stock
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location public.locations;
  v_stock public.stock;
begin
  if p_par is not null and p_par < 0 then
    raise exception 'Par must be zero or more.';
  end if;
  select * into v_location from public.locations where id = p_location_id;
  if not found or not private.can_manage_site(v_location.site_id) then
    raise exception 'Only managers can set par levels.' using errcode = '42501';
  end if;
  insert into public.stock (item_id, location_id, site_id, quantity, location_par, updated_by)
  values (p_item_id, p_location_id, v_location.site_id, 0, p_par, auth.uid())
  on conflict (item_id, location_id)
  do update set location_par = excluded.location_par, updated_at = now(), updated_by = auth.uid()
  returning * into v_stock;
  return v_stock;
end;
$$;

-- ---------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------
alter table public.sites enable row level security;
alter table public.profiles enable row level security;
alter table public.site_members enable row level security;
alter table public.locations enable row level security;
alter table public.categories enable row level security;
alter table public.vendors enable row level security;
alter table public.items enable row level security;
alter table public.item_costs enable row level security;
alter table public.item_site_settings enable row level security;
alter table public.stock enable row level security;
alter table public.inventory_transactions enable row level security;

-- sites
create policy "sites: members read" on public.sites
  for select to authenticated using (private.can_access_site(id));
create policy "sites: admins insert" on public.sites
  for insert to authenticated with check ((select private.is_admin()));
create policy "sites: admins update" on public.sites
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "sites: admins delete" on public.sites
  for delete to authenticated using ((select private.is_admin()));

-- profiles (names are visible to colleagues; roles are guarded by trigger)
create policy "profiles: active users read" on public.profiles
  for select to authenticated using ((select private.is_active_user()));
create policy "profiles: edit own name" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "profiles: admins update" on public.profiles
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- site_members
create policy "site_members: read own or managed" on public.site_members
  for select to authenticated
  using (user_id = (select auth.uid()) or private.can_manage_site(site_id));
create policy "site_members: admins insert" on public.site_members
  for insert to authenticated with check ((select private.is_admin()));
create policy "site_members: admins delete" on public.site_members
  for delete to authenticated using ((select private.is_admin()));

-- locations (admins manage the tree)
create policy "locations: members read" on public.locations
  for select to authenticated using (private.can_access_site(site_id));
create policy "locations: admins insert" on public.locations
  for insert to authenticated with check ((select private.is_admin()));
create policy "locations: admins update" on public.locations
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "locations: admins delete" on public.locations
  for delete to authenticated using ((select private.is_admin()));

-- categories (admins manage)
create policy "categories: active users read" on public.categories
  for select to authenticated using ((select private.is_active_user()));
create policy "categories: admins insert" on public.categories
  for insert to authenticated with check ((select private.is_admin()));
create policy "categories: admins update" on public.categories
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "categories: admins delete" on public.categories
  for delete to authenticated using ((select private.is_admin()));

-- vendors (managers only; includes account numbers)
create policy "vendors: managers read" on public.vendors
  for select to authenticated using ((select private.is_manager()));
create policy "vendors: managers insert" on public.vendors
  for insert to authenticated with check ((select private.is_manager()));
create policy "vendors: managers update" on public.vendors
  for update to authenticated using ((select private.is_manager())) with check ((select private.is_manager()));
create policy "vendors: admins delete" on public.vendors
  for delete to authenticated using ((select private.is_admin()));

-- items (everyone reads the catalog; managers edit)
create policy "items: active users read" on public.items
  for select to authenticated using ((select private.is_active_user()));
create policy "items: managers insert" on public.items
  for insert to authenticated with check ((select private.is_manager()));
create policy "items: managers update" on public.items
  for update to authenticated using ((select private.is_manager())) with check ((select private.is_manager()));
create policy "items: admins delete" on public.items
  for delete to authenticated using ((select private.is_admin()));

-- item_costs (managers only)
create policy "item_costs: managers read" on public.item_costs
  for select to authenticated using ((select private.is_manager()));
create policy "item_costs: managers insert" on public.item_costs
  for insert to authenticated with check ((select private.is_manager()));
create policy "item_costs: managers update" on public.item_costs
  for update to authenticated using ((select private.is_manager())) with check ((select private.is_manager()));
create policy "item_costs: managers delete" on public.item_costs
  for delete to authenticated using ((select private.is_manager()));

-- item_site_settings (par levels per club)
create policy "item_site_settings: members read" on public.item_site_settings
  for select to authenticated using (private.can_access_site(site_id));
create policy "item_site_settings: managers insert" on public.item_site_settings
  for insert to authenticated with check (private.can_manage_site(site_id));
create policy "item_site_settings: managers update" on public.item_site_settings
  for update to authenticated using (private.can_manage_site(site_id)) with check (private.can_manage_site(site_id));
create policy "item_site_settings: managers delete" on public.item_site_settings
  for delete to authenticated using (private.can_manage_site(site_id));

-- stock (read only; changes go through the functions above)
create policy "stock: members read" on public.stock
  for select to authenticated using (private.can_access_site(site_id));

-- ledger (managers see their sites; staff see their own entries)
create policy "inventory_transactions: managers or own" on public.inventory_transactions
  for select to authenticated
  using (private.can_manage_site(site_id) or created_by = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Grants: nothing for anonymous visitors; writes to stock/ledger only via functions
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

grant select, insert, update, delete on
  public.sites, public.site_members, public.locations, public.categories,
  public.vendors, public.items, public.item_costs, public.item_site_settings
  to authenticated;
grant select, update on public.profiles to authenticated;
revoke insert, delete on public.profiles from authenticated;
grant select on public.stock, public.inventory_transactions to authenticated;
revoke insert, update, delete, truncate on public.stock, public.inventory_transactions from authenticated;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

revoke all on function public.record_stock_change(uuid, uuid, public.stock_change_type, numeric, text) from public, anon;
revoke all on function public.move_stock(uuid, uuid, uuid, numeric, text) from public, anon;
revoke all on function public.remove_item_from_location(uuid, uuid) from public, anon;
revoke all on function public.set_location_par(uuid, uuid, numeric) from public, anon;
grant execute on function public.record_stock_change(uuid, uuid, public.stock_change_type, numeric, text) to authenticated;
grant execute on function public.move_stock(uuid, uuid, uuid, numeric, text) to authenticated;
grant execute on function public.remove_item_from_location(uuid, uuid) to authenticated;
grant execute on function public.set_location_par(uuid, uuid, numeric) to authenticated;
