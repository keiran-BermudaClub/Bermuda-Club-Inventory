import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "./auth";
import { buildTree, flatten, LOCATION_COLUMNS, withoutArchived, type LocationNode } from "./locations";
import { must, supabase } from "./supabase";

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

/** Every item with its total and par at the current club. */
export function useItemList() {
  const { currentSite } = useAuth();
  const siteId = currentSite?.id;
  return useQuery({
    queryKey: ["items", siteId],
    enabled: Boolean(siteId),
    queryFn: async () => {
      const rows = must(
        await supabase!
          .from("items")
          .select(
            "id, name, unit, item_type, photo_path, is_archived, aliases, category_id, stock(quantity, site_id), item_site_settings(par_level, site_id)",
          )
          .eq("stock.site_id", siteId!)
          .eq("item_site_settings.site_id", siteId!)
          .order("name"),
      );
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        unit: row.unit,
        itemType: row.item_type,
        photoPath: row.photo_path,
        isArchived: row.is_archived,
        aliases: row.aliases,
        categoryId: row.category_id,
        places: row.stock.length,
        total: row.stock.reduce((sum, s) => sum + Number(s.quantity), 0),
        par: row.item_site_settings[0]?.par_level ?? null,
      }));
    },
  });
}

export type ItemListRow = NonNullable<ReturnType<typeof useItemList>["data"]>[number];
