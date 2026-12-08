import { Fragment, useDeferredValue, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Copy, MapPin, PackagePlus, Plus, QrCode, Search } from "lucide-react";
import { inputClasses } from "../components/forms";
import { ItemPhoto } from "../components/ItemPhoto";
import { LocationRow, locationSummary } from "../components/LocationRow";
import { PlaceExistingItemDialog, StockChangeDialog, type PickableItem } from "../components/StockDialogs";
import { useToast } from "../components/Toast";
import { buttonClasses, Card, StockStatusBadge } from "../components/ui";
import { useAuth } from "../lib/auth";
import { categoryIcon } from "../lib/categoryIcons";
import { cn } from "../lib/cn";
import { qtyWithUnit } from "../lib/items";
import { subtree, type LocationNode } from "../lib/locations";
import { useInventory, type ItemListRow } from "../lib/queries";
import { getStockStatus } from "../lib/stock";
import { friendlyError, must, supabase } from "../lib/supabase";

type Inventory = ReturnType<typeof useInventory>;
type Row = { item: ItemListRow; place: ItemListRow["places"][number]; location: LocationNode };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One location: where it sits, what's inside it, and every item kept there,
 * grouped by category. This is the page a location's QR label opens.
 */
export function LocationPage() {
  const { id } = useParams();
  const { currentSite, sites, setCurrentSiteId } = useAuth();
  const toast = useToast();
  const inv = useInventory();
  const location = id ? inv.locationById.get(id) : undefined;

  // Not at this club? It may belong to another club (a label scanned there), or be archived.
  const lookupEnabled = Boolean(id && UUID.test(id) && !inv.isPending && !inv.error && !location);
  const lookup = useQuery({
    queryKey: ["location", id],
    enabled: lookupEnabled,
    queryFn: async () =>
      must(await supabase!.from("locations").select("id, site_id, is_archived").eq("id", id!).maybeSingle()),
  });
  const found = lookupEnabled ? lookup.data : undefined;
  const otherSite = found && !found.is_archived ? sites.find((s) => s.id === found.site_id && s.id !== currentSite?.id) : undefined;

  useEffect(() => {
    if (otherSite) {
      setCurrentSiteId(otherSite.id);
      toast(`Switched to ${otherSite.name}`);
    }
  }, [otherSite, setCurrentSiteId, toast]);

  if (inv.error) return <p className="text-sm text-out">{friendlyError(inv.error)}</p>;
  if (location) return <LocationView key={location.id} location={location} inv={inv} />;
  if (inv.isPending || (lookupEnabled && lookup.isPending) || otherSite) {
    return <p className="text-sm text-ink-muted">Loading…</p>;
  }
  if (lookup.isError) return <p className="text-sm text-out">{friendlyError(lookup.error)}</p>;

  return (
    <Card className="max-w-xl text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-sand-deep text-ink-muted">
        <MapPin aria-hidden className="size-6" strokeWidth={1.75} />
      </span>
      <p className="mt-4 font-medium text-ink">
        {found?.is_archived ? "This location has been archived" : "That location wasn't found"}
      </p>
      <p className="mt-1 text-sm text-ink-muted">
        {found?.is_archived
          ? "It's no longer in use. Its history is kept."
          : "It may have been removed, or it belongs to a club you don't have access to."}
      </p>
      <Link to="/locations" className={buttonClasses("secondary", "md", "mt-5")}>
        Browse locations
      </Link>
    </Card>
  );
}

function LocationView({ location, inv }: { location: LocationNode; inv: Inventory }) {
  const { isManager } = useAuth();
  const toast = useToast();
  const hasChildren = location.children.length > 0;
  const [scope, setScope] = useState<"all" | "here">("all");
  const [filter, setFilter] = useState("");
  const [changing, setChanging] = useState<Row | null>(null);
  const [placing, setPlacing] = useState(false);

  // Locations above this one, for the "Locations › Closet 1 › Back shelf" trail.
  const ancestors = useMemo(() => {
    const list: LocationNode[] = [];
    let cursor = location.parent_id ? inv.locationById.get(location.parent_id) : undefined;
    while (cursor) {
      list.unshift(cursor);
      cursor = cursor.parent_id ? inv.locationById.get(cursor.parent_id) : undefined;
    }
    return list;
  }, [location, inv.locationById]);

  // Every item-in-a-place inside this location (or only right here).
  const rows = useMemo(() => {
    const ids = new Set(scope === "all" ? subtree(location).map((n) => n.id) : [location.id]);
    return inv.items.flatMap((item) =>
      item.places
        .filter((p) => ids.has(p.locationId))
        .map((place): Row => ({ item, place, location: inv.locationById.get(place.locationId)! })),
    );
  }, [inv.items, inv.locationById, location, scope]);

  const q = useDeferredValue(filter.trim());
  const visible = useMemo(() => {
    if (!q) return rows;
    const matching = new Set(inv.searchItems(q, 100_000).map((m) => m.item.id));
    return rows.filter((r) => matching.has(r.item.id));
  }, [rows, q, inv.searchItems]);

  // Grouped by category, in the same order as Manage › Categories; uncategorized last.
  const groups = useMemo(() => {
    const position = new Map(inv.categories.map((c, i) => [c.id, i]));
    const byCategory = new Map<string | null, Row[]>();
    for (const row of visible) {
      const key = row.item.categoryId && inv.categoryById.has(row.item.categoryId) ? row.item.categoryId : null;
      const list = byCategory.get(key) ?? [];
      list.push(row);
      byCategory.set(key, list);
    }
    const order = (id: string) => inv.locationOrder.get(id) ?? 0;
    return [...byCategory]
      .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : (position.get(a) ?? 0) - (position.get(b) ?? 0)))
      .map(([key, list]) => {
        const category = key ? inv.categoryById.get(key) : undefined;
        return {
          key: key ?? "none",
          name: category?.name ?? "Other",
          icon: category?.icon ?? null,
          rows: list.sort(
            (a, b) =>
              a.item.name.localeCompare(b.item.name, undefined, { numeric: true }) ||
              order(a.location.id) - order(b.location.id),
          ),
        };
      });
  }, [visible, inv.categories, inv.categoryById, inv.locationOrder]);

  const pickable = useMemo(() => {
    const toPickable = (i: ItemListRow): PickableItem => ({
      id: i.id,
      name: i.name,
      unit: i.unit,
      photoPath: i.photoPath,
      icon: i.categoryId ? inv.categoryById.get(i.categoryId)?.icon : null,
    });
    return {
      items: inv.items.map(toPickable),
      search: (query: string) => inv.searchItems(query).map((m) => toPickable(m.item)),
      alreadyHere: new Set(inv.items.filter((i) => i.places.some((p) => p.locationId === location.id)).map((i) => i.id)),
    };
  }, [inv.items, inv.searchItems, inv.categoryById, location.id]);

  /**
   * Where in this location a row is: "Back shelf" for a shelf inside this closet,
   * the closet's own name for things kept loose in it (only needed when showing everything inside).
   */
  const below = (row: Row) => {
    const prefix = `${location.full_path} › `;
    return row.location.id === location.id
      ? scope === "all" && hasChildren
        ? location.name
        : ""
      : row.location.full_path.startsWith(prefix)
        ? row.location.full_path.slice(prefix.length)
        : row.location.full_path;
  };

  const labelLink = `${window.location.origin}/l/${location.qr_code}`;
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(labelLink);
      toast("Link copied");
    } catch {
      toast(`Couldn't copy. The link is ${labelLink}`, "error");
    }
  };

  return (
    <div className="max-w-3xl">
      <nav aria-label="Where this is" className="mb-4 flex flex-wrap items-center gap-x-1 gap-y-1 text-sm">
        <Link to="/locations" className="-ml-2 rounded-lg px-2 py-1 font-medium text-lagoon hover:bg-lagoon-tint">
          Locations
        </Link>
        {ancestors.map((a) => (
          <Fragment key={a.id}>
            <ChevronRight aria-hidden className="size-3.5 text-ink-muted" />
            <Link to={`/locations/${a.id}`} className="rounded-lg px-2 py-1 font-medium text-lagoon hover:bg-lagoon-tint">
              {a.name}
            </Link>
          </Fragment>
        ))}
      </nav>

      <header className="mb-8">
        <h1 className="font-display text-4xl font-semibold leading-[1.1] text-ink sm:text-5xl">{location.name}</h1>
        <p className="mt-2 text-sm text-ink-muted">{locationSummary(location, inv.itemCounts.get(location.id) ?? 0)}</p>
        {location.description && <p className="mt-3 max-w-xl leading-relaxed text-ink-muted">{location.description}</p>}
        {isManager && (
          <div className="mt-5 flex flex-wrap gap-2">
            <Link to={`/manage/items/new?location=${location.id}`} className={buttonClasses("primary", "md")}>
              <Plus aria-hidden className="size-4" />
              Add a new item here
            </Link>
            <button type="button" onClick={() => setPlacing(true)} className={buttonClasses("secondary", "md")}>
              <PackagePlus aria-hidden className="size-4" />
              Place an existing item
            </button>
          </div>
        )}
      </header>

      {hasChildren && (
        <section aria-labelledby="inside-heading" className="mb-8">
          <h2 id="inside-heading" className="mb-3 font-display text-2xl font-semibold text-ink">
            Inside {location.name}
          </h2>
          <Card className="p-0 sm:p-0">
            <ul className="divide-y divide-line">
              {location.children.map((child) => (
                <li key={child.id}>
                  <LocationRow location={child} itemCount={inv.itemCounts.get(child.id) ?? 0} />
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      <section aria-labelledby="items-heading">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="items-heading" className="font-display text-2xl font-semibold text-ink">
            What's kept here
          </h2>
          {hasChildren && (inv.itemCounts.get(location.id) ?? 0) > 0 && (
            <div role="radiogroup" aria-label="Show" className="grid grid-cols-2 gap-1 rounded-xl bg-sand-deep p-1">
              {(
                [
                  ["all", "Everything inside"],
                  ["here", "Only here"],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className={cn(
                    "flex h-9 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-lagoon",
                    scope === value ? "bg-white text-ink shadow-sm" : "text-ink-muted hover:text-ink",
                  )}
                >
                  <input
                    type="radio"
                    name="location-scope"
                    value={value}
                    checked={scope === value}
                    onChange={() => setScope(value)}
                    className="sr-only"
                  />
                  {label}
                </label>
              ))}
            </div>
          )}
        </div>

        {rows.length > 8 && (
          <div className="relative mb-4">
            <label htmlFor="location-item-filter" className="sr-only">
              Find an item here
            </label>
            <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            <input
              id="location-item-filter"
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={`Find something in ${location.name}`}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              className={cn(inputClasses, "pl-10")}
            />
          </div>
        )}

        {rows.length === 0 ? (
          <Card className="text-sm text-ink-muted">
            {scope === "here" && hasChildren
              ? `Nothing is kept directly in ${location.name}. Choose “Everything inside” to see what's in the places inside it.`
              : "Nothing is kept here yet."}
            {isManager && scope === "all" && " Use “Add a new item here” or “Place an existing item” to fill it."}
          </Card>
        ) : visible.length === 0 ? (
          <p role="status" className="text-sm text-ink-muted">
            Nothing here matches “{q}”.
          </p>
        ) : (
          <div className="flex flex-col gap-5">
            {groups.map((group) => {
              const Icon = categoryIcon(group.icon);
              return (
                <div key={group.key}>
                  <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
                    <Icon aria-hidden className="size-4 text-lagoon" strokeWidth={1.75} />
                    {group.name}
                    <span className="font-normal text-ink-muted">{group.rows.length}</span>
                  </h3>
                  <Card className="p-0 sm:p-0">
                    <ul className="divide-y divide-line">
                      {group.rows.map((row) => {
                        const status = getStockStatus(row.place.quantity, row.place.locationPar);
                        const where = below(row);
                        return (
                          <li key={`${row.item.id}:${row.location.id}`}>
                            <button
                              type="button"
                              onClick={() => setChanging(row)}
                              className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-sand sm:px-4"
                            >
                              <ItemPhoto path={row.item.photoPath} icon={group.icon} className="size-11 rounded-xl" />
                              <span className="min-w-0 flex-1">
                                <span className="line-clamp-2 font-medium leading-snug text-ink">{row.item.name}</span>
                                {where && (
                                  <span className="mt-0.5 flex items-center gap-1 text-sm text-ink-muted">
                                    <MapPin aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />
                                    <span className="truncate">{where}</span>
                                  </span>
                                )}
                              </span>
                              <span className="flex shrink-0 flex-col items-end gap-1">
                                <span className="tabular font-semibold text-ink">
                                  {qtyWithUnit(row.place.quantity, row.item.unit)}
                                </span>
                                {status !== "ok" && <StockStatusBadge status={status} />}
                              </span>
                              <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-muted" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                </div>
              );
            })}
            <p className="-mt-2 text-sm text-ink-muted">Tap an item to count, add, take or move.</p>
          </div>
        )}
      </section>

      {isManager && (
        <section aria-label="Label" className="mt-10">
          <Card className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-sand-deep text-ink-muted">
              <QrCode aria-hidden className="size-5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink">
                Label code <span className="tabular ml-1 tracking-wider">{location.qr_code}</span>
              </p>
              <p className="mt-0.5 text-sm text-ink-muted">
                This location's QR label will open this page. Printable labels arrive in Phase 4.
              </p>
            </div>
            <button type="button" onClick={copyLink} className={buttonClasses("secondary", "md", "shrink-0")}>
              <Copy aria-hidden className="size-4" />
              Copy link
            </button>
          </Card>
        </section>
      )}

      <StockChangeDialog
        open={changing !== null}
        onClose={() => setChanging(null)}
        item={changing ? { id: changing.item.id, name: changing.item.name, unit: changing.item.unit } : { id: "", name: "", unit: "each" }}
        place={
          changing
            ? { locationId: changing.location.id, fullPath: changing.location.full_path, quantity: changing.place.quantity }
            : null
        }
        locations={inv.locations}
        itemLink
      />
      {isManager && (
        <PlaceExistingItemDialog
          open={placing}
          onClose={() => setPlacing(false)}
          location={{ id: location.id, name: location.name, fullPath: location.full_path }}
          items={pickable.items}
          search={pickable.search}
          alreadyHere={pickable.alreadyHere}
        />
      )}
    </div>
  );
}
