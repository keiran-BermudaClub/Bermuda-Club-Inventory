-- =====================================================================
-- Spreadsheet import: add many locations at once, including whole trees.
--
-- Managers (at their own clubs) and admins can ADD locations this way.
-- Nothing already in the app is renamed, moved, described or archived: that
-- stays with admins, in Manage › Locations. (Managers can't change the tree
-- any other way; this function is the one door.)
--
-- p_locations is a list (JSON array, at most 500). Each entry is
--   { "under": <location id, or null for the top level>,
--     "names": ["Closet 2", "Top shelf"],     -- path below "under", top first
--     "description": "Spare towels" }         -- for the last one, if it's new
-- Each name along the path is looked up among the locations already there
-- (ignoring capitals and extra spaces) and added only if it's missing, so
-- running the same import twice adds nothing the second time. New locations
-- go after their existing neighbours, in the order they're listed.
--
-- One call is all-or-nothing: if any entry fails, nothing from the call is
-- saved, and the error names the location that failed.
-- =====================================================================

create function public.import_locations(p_site_id uuid, p_locations jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry jsonb;
  v_under uuid;
  v_parent uuid;
  v_id uuid;
  v_names text[];
  v_count integer;
  v_i integer;
  v_label text;
  v_created integer := 0;
begin
  if not private.is_manager() then
    raise exception 'Only managers and admins can import locations.' using errcode = '42501';
  end if;
  if p_site_id is null or not private.can_manage_site(p_site_id) then
    raise exception 'You do not manage this club site.' using errcode = '42501';
  end if;
  if p_locations is null or jsonb_typeof(p_locations) <> 'array' then
    raise exception 'Nothing to import.';
  end if;
  if jsonb_array_length(p_locations) > 500 then
    raise exception 'Import at most 500 locations at a time.';
  end if;

  begin
    for v_entry in select value from jsonb_array_elements(p_locations) loop
      v_under := nullif(v_entry->>'under', '')::uuid;
      v_names := array(
        select regexp_replace(btrim(x.name), '\s+', ' ', 'g')
        from jsonb_array_elements_text(
          case when jsonb_typeof(v_entry->'names') = 'array' then v_entry->'names' else '[]'::jsonb end
        ) with ordinality as x(name, position)
        order by x.position
      );
      v_count := coalesce(array_length(v_names, 1), 0);
      v_label := concat_ws(
        ' › ',
        (select l.full_path from public.locations l where l.id = v_under),
        nullif(array_to_string(v_names, ' › '), '')
      );

      if v_count = 0 or '' = any (v_names) then
        raise exception 'Every location needs a name.';
      end if;
      if v_under is not null and not exists (
        select 1 from public.locations l
        where l.id = v_under and l.site_id = p_site_id and not l.is_archived
      ) then
        raise exception 'The location it goes inside isn''t at this club.';
      end if;

      v_parent := v_under;
      for v_i in 1 .. v_count loop
        select l.id into v_id
        from public.locations l
        where l.site_id = p_site_id
          and l.parent_id is not distinct from v_parent
          and not l.is_archived
          and lower(regexp_replace(btrim(l.name), '\s+', ' ', 'g')) = lower(v_names[v_i])
        order by l.created_at
        limit 1;

        if v_id is null then
          insert into public.locations (site_id, parent_id, name, description, sort_order)
          values (
            p_site_id,
            v_parent,
            v_names[v_i],
            case when v_i = v_count then left(nullif(btrim(v_entry->>'description'), ''), 1000) end,
            (select coalesce(max(l.sort_order), 0) + 1 from public.locations l
              where l.site_id = p_site_id and l.parent_id is not distinct from v_parent)
          )
          returning id into v_id;
          v_created := v_created + 1;
        end if;

        v_parent := v_id;
      end loop;
    end loop;
  exception when others then
    -- Undo the whole call and say which location it stopped at, in plain words.
    raise exception 'Couldn''t add “%”: %', coalesce(v_label, 'a location'), sqlerrm using errcode = sqlstate;
  end;

  return jsonb_build_object('created', v_created);
end;
$$;

revoke all on function public.import_locations(uuid, jsonb) from public, anon;
grant execute on function public.import_locations(uuid, jsonb) to authenticated;
