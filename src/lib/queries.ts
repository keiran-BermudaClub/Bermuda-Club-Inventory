import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "./auth";
import { buildTree, flatten, LOCATION_COLUMNS, withoutArchived, type LocationNode } from "./locations";
import { itemSearcher, locationSearcher } from "./search";
import { must, selectAll, supabase } from "./supabase";

/*
 * Shared data loaders. Screens that need the same data use the same key, so
 * it's fetched once and shared (and refreshed together after a change).
 */

/** Every location at the current club (same cache as the Locations editor). */
export function useSiteLocations() {
  const { currentSite } = useAuth();
  const siteId = currentSite?.id;
  const query = useQuery({
    queryKey: ["manage-locations", siteId],
    enabled: Boolean(siteId),
    queryFn: async () => must(await supabase!.from("locations").select(LOCATION_COLUMNS).eq("site_id", siteId!)),
  });
  const active = useMemo(() => flatten(withoutArchived(buildTree(query.data ?? []))), [query.data]);
  /** Position of each location in tree order, for sorting lists the same way as the tree. */
  const order = useMemo(() => new Map(active.map((n, i) => [n.id, i])), [active]);
  return { ...query, active, order } as typeof query & { active: LocationNode[]; order: Map<string, number> };
}

export function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    queryFn: async () => must(await supabase!.from("categories").select("*").order("sort_order").order("name")),
  });
}

/** Vendors are visible to managers and admins only. */
export function useVendors(enabled = true) {
  return useQuery({
    queryKey: ["vendors"],
    enabled,
    queryFn: async () => must(await supabase!.from("vendors").select("*").order("name")),
  });
}

/**
 * Every item, with where it's kept and how many, at the current club.
 * One list powers Manage › Items, search and the location pages, so a
 * change anywhere shows up everywhere after one refresh.
 */
export function useItemList() {
  const { currentSite } = useAuth();
  const siteId = currentSite?.id;
  return useQuery({
    queryKey: ["items", siteId],
    enabled: Boolean(siteId),
    queryFn: async () => {
      const rows = await selectAll((from, to) =>
        supabase!
          .from("items")
          .select(
            "id, name, unit, item_type, photo_path, is_archived, aliases, category_id, barcode, vendor_sku, stock(quantity, location_id, location_par, last_counted_at, site_id, location:locations(is_archived)), item_site_settings(par_level, site_id)",
          )
          .eq("stock.site_id", siteId!)
          .eq("item_site_settings.site_id", siteId!)
          .order("name")
          .order("id")
          .range(from, to),
      );
      return rows.map((row) => {
        const places = row.stock
          .filter((s) => s.location && !s.location.is_archived)
          .map((s) => ({
            locationId: s.location_id,
            quantity: Number(s.quantity),
            locationPar: s.location_par,
            lastCounted: s.last_counted_at,
          }));
        return {
          id: row.id,
          name: row.name,
          unit: row.unit,
          itemType: row.item_type,
          photoPath: row.photo_path,
          isArchived: row.is_archived,
          aliases: row.aliases,
          categoryId: row.category_id,
          barcode: row.barcode,
          sku: row.vendor_sku,
          places,
          total: places.reduce((sum, p) => sum + p.quantity, 0),
          par: row.item_site_settings[0]?.par_level ?? null,
        };
      });
    },
  });
}

export type ItemListRow = NonNullable<ReturnType<typeof useItemList>["data"]>[number];

/** Item id → cost per unit. Managers and admins only (staff never receive costs). */
export function useItemCosts(enabled = true) {
  return useQuery({
    queryKey: ["item-costs"],
    enabled,
    queryFn: async () => {
      const rows = await selectAll((from, to) =>
        supabase!.from("item_costs").select("item_id, unit_cost").order("item_id").range(from, to),
      );
      return new Map(rows.filter((r) => r.unit_cost !== null).map((r) => [r.item_id, Number(r.unit_cost)]));
    },
  });
}

/** The latest stock changes at the current club, newest first. Managers see everyone's. */
export function useSiteHistory(limit = 10) {
  const { currentSite } = useAuth();
  const siteId = currentSite?.id;
  return useQuery({
    queryKey: ["site-history", siteId, limit],
    enabled: Boolean(siteId),
    queryFn: async () =>
      must(
        await supabase!
          .from("inventory_transactions")
          .select(
            "id, change_type, quantity_change, quantity_before, quantity_after, note, created_at, item:items(id, name, unit), location:locations(full_path), person:profiles(full_name)",
          )
          .eq("site_id", siteId!)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(limit),
      ),
  });
}

/**
 * Everything the "Where is it?" screens need, joined up: active items,
 * locations and categories, ready-made search functions, and how many
 * different items each location holds (counting everything inside it).
 */
export function useInventory() {
  const items = useItemList();
  const locations = useSiteLocations();
  const categories = useCategories();

  const activeItems = useMemo(() => (items.data ?? []).filter((i) => !i.isArchived), [items.data]);
  const locationById = useMemo(() => new Map(locations.active.map((l) => [l.id, l])), [locations.active]);
  const categoryById = useMemo(() => new Map((categories.data ?? []).map((c) => [c.id, c])), [categories.data]);

  const searchItems = useMemo(
    () =>
      itemSearcher(activeItems, (i) => ({
        name: i.name,
        aliases: i.aliases,
        categoryName: i.categoryId ? categoryById.get(i.categoryId)?.name : null,
        codes: [i.barcode, i.sku],
        places: i.places.flatMap((p) => {
          const loc = locationById.get(p.locationId);
          return loc ? [{ locationId: p.locationId, path: loc.full_path }] : [];
        }),
      })),
    [activeItems, categoryById, locationById],
  );

  const searchLocations = useMemo(
    () => locationSearcher(locations.active, (l) => ({ id: l.id, name: l.name, fullPath: l.full_path, depth: l.depth })),
    [locations.active],
  );

  /** Location id → number of different items kept there or anywhere inside it. */
  const itemCounts = useMemo(() => {
    const sets = new Map<string, Set<string>>();
    for (const item of activeItems) {
      for (const place of item.places) {
        let cursor = locationById.get(place.locationId);
        while (cursor) {
          let set = sets.get(cursor.id);
          if (!set) sets.set(cursor.id, (set = new Set()));
          set.add(item.id);
          cursor = cursor.parent_id ? locationById.get(cursor.parent_id) : undefined;
        }
      }
    }
    return new Map([...sets].map(([id, set]) => [id, set.size]));
  }, [activeItems, locationById]);

  return {
    items: activeItems,
    locations: locations.active,
    locationOrder: locations.order,
    locationById,
    categoryById,
    categories: categories.data ?? [],
    searchItems,
    searchLocations,
    itemCounts,
    isPending: items.isPending || locations.isPending,
    error: items.error ?? locations.error ?? null,
  };
}
