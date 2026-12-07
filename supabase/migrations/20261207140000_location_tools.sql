-- Phase 1B: tools for the admin location and category editors.
--
-- These run with the caller's own permissions (security invoker), so the
-- existing row-level security still applies: only admins can change
-- locations and categories. The explicit admin check just gives a clear
-- message instead of silently changing nothing.

-- ---------------------------------------------------------------------
-- Copy a location and everything inside it, e.g. "Sim 4" → "Sim 5".
-- The copy is placed next to the original (same parent), at the end.
-- Only the structure is copied: names, descriptions and order. Stock,
-- photos and QR codes are not (each copy gets its own new QR code).
-- ---------------------------------------------------------------------
create function public.duplicate_location(p_location_id uuid, p_new_name text)
returns public.locations
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_src public.locations;
  v_new public.locations;
  v_map jsonb := '{}'::jsonb;
  v_new_id uuid;
  r record;
begin
  if not private.is_admin() then
    raise exception 'Only an admin can change locations.';
  end if;

  select * into v_src from public.locations where id = p_location_id and not is_archived;
  if not found then
    raise exception 'That location was not found.';
  end if;

  insert into public.locations (site_id, parent_id, name, description, sort_order)
  values (
    v_src.site_id,
    v_src.parent_id,
    p_new_name,
    v_src.description,
    (select coalesce(max(l.sort_order), 0) + 1 from public.locations l
      where l.site_id = v_src.site_id and l.parent_id is not distinct from v_src.parent_id)
  )
  returning * into v_new;

  -- Walk the tree one level at a time so every parent exists before its children.
  for r in
    with recursive sub as (
      select l.id, l.parent_id, l.name, l.description, l.sort_order, 1 as lvl
      from public.locations l
      where l.parent_id = v_src.id and not l.is_archived
      union all
      select l.id, l.parent_id, l.name, l.description, l.sort_order, sub.lvl + 1
      from public.locations l
      join sub on l.parent_id = sub.id
      where not l.is_archived and sub.lvl < 6
    )
    select * from sub order by lvl, sort_order, name
  loop
    insert into public.locations (site_id, parent_id, name, description, sort_order)
    values (
      v_src.site_id,
      case when r.parent_id = v_src.id then v_new.id else (v_map ->> r.parent_id::text)::uuid end,
      r.name,
      r.description,
      r.sort_order
    )
    returning id into v_new_id;
    v_map := v_map || jsonb_build_object(r.id::text, v_new_id);
  end loop;

  return v_new;
end;
$$;

-- ---------------------------------------------------------------------
-- Save a new order for a set of sibling locations (first id = top).
-- ---------------------------------------------------------------------
create function public.reorder_locations(p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only an admin can change locations.';
  end if;
  if (select count(distinct (l.site_id, coalesce(l.parent_id, '00000000-0000-0000-0000-000000000000'::uuid)))
      from public.locations l where l.id = any (p_ids)) > 1 then
    raise exception 'Only locations that sit side by side can be reordered together.';
  end if;

  update public.locations l
  set sort_order = x.ord
  from unnest(p_ids) with ordinality as x(id, ord)
  where l.id = x.id and l.sort_order is distinct from x.ord::integer;
end;
$$;

-- ---------------------------------------------------------------------
-- Save a new order for categories (first id = top).
-- ---------------------------------------------------------------------
create function public.reorder_categories(p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only an admin can change categories.';
  end if;

  update public.categories c
  set sort_order = x.ord
  from unnest(p_ids) with ordinality as x(id, ord)
  where c.id = x.id and c.sort_order is distinct from x.ord::integer;
end;
$$;

revoke all on function public.duplicate_location(uuid, text) from public, anon;
revoke all on function public.reorder_locations(uuid[]) from public, anon;
revoke all on function public.reorder_categories(uuid[]) from public, anon;
grant execute on function public.duplicate_location(uuid, text) to authenticated;
grant execute on function public.reorder_locations(uuid[]) to authenticated;
grant execute on function public.reorder_categories(uuid[]) to authenticated;
