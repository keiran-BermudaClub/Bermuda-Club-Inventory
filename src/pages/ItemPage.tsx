import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore, ChevronRight, ExternalLink, History, MapPin, Pencil, Plus } from "lucide-react";
import { BackLink } from "./manage/ManageHomePage";
import { ItemPhoto } from "../components/ItemPhoto";
import { PlaceItemDialog, StockChangeDialog, type StockPlace } from "../components/StockDialogs";
import { useToast } from "../components/Toast";
import { buttonClasses, Card, StockStatusBadge } from "../components/ui";
import { useAuth } from "../lib/auth";
import { cn } from "../lib/cn";
import { CHANGE_VERBS, formatQty, ITEM_TYPE_LABELS, qtyWithUnit, timeAgo, unitLabel, type StockChangeType } from "../lib/items";
import { useSiteLocations } from "../lib/queries";
import { getStockStatus } from "../lib/stock";
import { friendlyError, must, supabase } from "../lib/supabase";
import { displayHost } from "../lib/urls";

export function ItemPage() {
  const { id } = useParams();
  const { currentSite, isManager } = useAuth();
  const siteId = currentSite?.id;
  const toast = useToast();
  const queryClient = useQueryClient();
  const locations = useSiteLocations();
  const [changing, setChanging] = useState<StockPlace | null>(null);
  const [placing, setPlacing] = useState(false);

  const itemQuery = useQuery({
    queryKey: ["item", id, siteId],
    enabled: Boolean(id && siteId),
    queryFn: async () =>
      must(
        await supabase!
          .from("items")
          .select("*, category:categories(id, name, icon), vendor:vendors(id, name, website), item_site_settings(par_level, site_id)")
          .eq("id", id!)
          .eq("item_site_settings.site_id", siteId!)
          .maybeSingle(),
      ),
  });

  const costQuery = useQuery({
    queryKey: ["item", id, "cost"],
    enabled: Boolean(id && isManager),
    queryFn: async () => must(await supabase!.from("item_costs").select("unit_cost").eq("item_id", id!).maybeSingle()),
  });

  const stockQuery = useQuery({
    queryKey: ["item-stock", id, siteId],
    enabled: Boolean(id && siteId),
    queryFn: async () =>
      must(
        await supabase!
          .from("stock")
          .select("id, quantity, location_id, last_counted_at, updated_at, location:locations(id, full_path, is_archived)")
          .eq("item_id", id!)
          .eq("site_id", siteId!),
      ),
  });

  const historyQuery = useQuery({
    queryKey: ["item-history", id, siteId],
    enabled: Boolean(id && siteId),
    queryFn: async () =>
      must(
        await supabase!
          .from("inventory_transactions")
          .select("id, change_type, quantity_change, quantity_before, quantity_after, note, created_at, location:locations(full_path), person:profiles(full_name)")
          .eq("item_id", id!)
          .eq("site_id", siteId!)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(12),
      ),
  });

  const restore = useMutation({
    mutationFn: async () => must(await supabase!.from("items").update({ is_archived: false }).eq("id", id!)),
    onSuccess: async () => {
      toast("Restored");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["item", id] }),
        queryClient.invalidateQueries({ queryKey: ["items"] }),
      ]);
    },
    onError: (e) => toast(friendlyError(e), "error"),
  });

  const places = useMemo(() => {
    const rows = (stockQuery.data ?? []).filter((s) => s.location && !s.location.is_archived);
    const position = (locationId: string) => locations.order.get(locationId) ?? Number.MAX_SAFE_INTEGER;
    return rows
      .map((s) => ({
        locationId: s.location_id,
        fullPath: s.location!.full_path,
        quantity: Number(s.quantity),
        lastCounted: s.last_counted_at,
      }))
      .sort((a, b) => position(a.locationId) - position(b.locationId) || a.fullPath.localeCompare(b.fullPath));
  }, [stockQuery.data, locations.order]);

  const back = isManager ? (
    <BackLink to="/manage/items" label="Items" preferHistory />
  ) : (
    <BackLink to="/" label="Find" preferHistory />
  );

  if (itemQuery.isPending) return <>{back}<p className="text-sm text-ink-muted">Loading…</p></>;
  if (itemQuery.isError) return <>{back}<p className="text-sm text-out">{friendlyError(itemQuery.error)}</p></>;
  const item = itemQuery.data;
  if (!item) {
    return (
      <>
        {back}
        <p className="text-ink-muted">That item wasn't found. It may have been removed.</p>
      </>
    );
  }

  const par = item.item_site_settings[0]?.par_level ?? null;
  const total = places.reduce((sum, p) => sum + p.quantity, 0);
  const status = getStockStatus(total, par);
  const unitCost = costQuery.data?.unit_cost ?? null;
  const stockItem = { id: item.id, name: item.name, unit: item.unit };
  const canChange = !item.is_archived;

  return (
    <div className="max-w-3xl">
      {back}

      {item.is_archived && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-sand-deep px-4 py-3">
          <p className="flex-1 text-sm text-ink">This item is archived. It's hidden from lists, and its history is kept.</p>
          {isManager && (
            <button type="button" onClick={() => restore.mutate()} disabled={restore.isPending} className={buttonClasses("secondary", "md")}>
              <ArchiveRestore aria-hidden className="size-4" />
              Restore
            </button>
          )}
        </div>
      )}

      {/* Header: photo, name, what it is */}
      <header className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-start">
        <ItemPhoto
          path={item.photo_path}
          icon={item.category?.icon}
          size="full"
          alt={item.name}
          className={
            item.photo_path ? "aspect-square w-full max-w-72 rounded-3xl sm:size-44" : "size-20 rounded-2xl sm:size-28"
          }
        />
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-2">
            {[item.category?.name, ITEM_TYPE_LABELS[item.item_type]].filter(Boolean).join(" · ")}
          </p>
          <h1 className="font-display text-4xl font-semibold leading-[1.1] text-ink sm:text-5xl">{item.name}</h1>
          {item.aliases.length > 0 && <p className="mt-2 text-sm text-ink-muted">Also called {item.aliases.join(", ")}</p>}
          {item.description && <p className="mt-3 max-w-xl leading-relaxed text-ink-muted">{item.description}</p>}
          {isManager && (
            <Link to={`/manage/items/${item.id}/edit`} className={buttonClasses("secondary", "md", "mt-5")}>
              <Pencil aria-hidden className="size-4" />
              Edit item
            </Link>
          )}
        </div>
      </header>

      {/* Total at this club */}
      <Card className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-1">On hand at {currentSite?.name ?? "this club"}</p>
          <p className="font-display text-4xl font-semibold text-ink">
            <span className="tabular">{formatQty(total)}</span>{" "}
            <span className="font-sans text-lg font-normal text-ink-muted">{unitLabel(item.unit, total)}</span>
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            {par != null ? `Shows Low at ${qtyWithUnit(par, item.unit)} or fewer.` : "No low-stock level set."}
          </p>
        </div>
        {places.length > 0 && <StockStatusBadge status={status} />}
      </Card>

      {/* Where it's kept */}
      <section className="mb-8">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-semibold text-ink">Where it's kept</h2>
          {isManager && canChange && (
            <button type="button" onClick={() => setPlacing(true)} className={buttonClasses("quiet", "md", "-mr-2")}>
              <Plus aria-hidden className="size-4" />
              Place in a location
            </button>
          )}
        </div>
        {stockQuery.isPending ? (
          <p className="text-sm text-ink-muted">Loading…</p>
        ) : stockQuery.isError ? (
          <p className="text-sm text-out">{friendlyError(stockQuery.error)}</p>
        ) : places.length === 0 ? (
          <Card className="text-sm text-ink-muted">
            Not placed anywhere at {currentSite?.name ?? "this club"} yet.
            {isManager && canChange && " Use “Place in a location” to say where it's kept and how many there are."}
          </Card>
        ) : (
          <Card className="p-0 sm:p-0">
            <ul className="divide-y divide-line">
              {places.map((place) => {
                const parts = place.fullPath.split(" › ");
                const name = parts.pop();
                return (
                  <li key={place.locationId}>
                    <button
                      type="button"
                      disabled={!canChange}
                      onClick={() => setChanging(place)}
                      className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-sand disabled:hover:bg-transparent"
                    >
                      <MapPin aria-hidden className="size-4 shrink-0 text-ink-muted" strokeWidth={1.75} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-ink-muted">{parts.join(" › ")}</span>
                        <span className="block font-medium text-ink">{name}</span>
                        <span className="block text-xs text-ink-muted">
                          {place.lastCounted ? `Counted ${timeAgo(place.lastCounted)}` : "Not counted yet"}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="tabular font-semibold text-ink">{qtyWithUnit(place.quantity, item.unit)}</span>
                        {place.quantity <= 0 && <StockStatusBadge status="out" />}
                      </span>
                      {canChange && (
                        <span className="hidden shrink-0 text-sm font-medium text-lagoon sm:inline">Update</span>
                      )}
                      {canChange && <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-muted" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
        {places.length > 0 && canChange && (
          <p className="mt-2 text-sm text-ink-muted">Tap a place to count, add, take or move.</p>
        )}
      </section>

      {/* Buying (managers), retail and notes */}
      {(isManager || item.item_type === "retail" || item.notes) && (
        <section className="mb-8 grid gap-4 sm:grid-cols-2">
          {isManager && (
            <Card>
              <h2 className="eyebrow mb-3">Buying</h2>
              <dl className="flex flex-col gap-2 text-sm">
                <Detail label="Vendor">
                  {item.vendor ? (
                    item.vendor.website ? (
                      <a href={item.vendor.website} target="_blank" rel="noopener noreferrer" className="text-lagoon hover:underline">
                        {item.vendor.name}
                      </a>
                    ) : (
                      item.vendor.name
                    )
                  ) : null}
                </Detail>
                <Detail label="Product code">{item.vendor_sku}</Detail>
                <Detail label="Bought by">
                  {item.order_unit
                    ? `${item.order_unit}${item.units_per_order ? ` of ${qtyWithUnit(item.units_per_order, item.unit)}` : ""}`
                    : null}
                </Detail>
                <Detail label={`Cost per ${item.unit}`}>{unitCost != null ? `$${Number(unitCost).toFixed(2)}` : null}</Detail>
              </dl>
              {item.purchase_url && (
                <a
                  href={item.purchase_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClasses("secondary", "md", "mt-4 w-full")}
                >
                  <ExternalLink aria-hidden className="size-4" />
                  Buy again on {displayHost(item.purchase_url)}
                </a>
              )}
            </Card>
          )}
          {(item.item_type === "retail" || item.retail_price != null || item.barcode) && (
            <Card>
              <h2 className="eyebrow mb-3">Retail</h2>
              <dl className="flex flex-col gap-2 text-sm">
                <Detail label="Price">{item.retail_price != null ? `$${Number(item.retail_price).toFixed(2)}` : null}</Detail>
                <Detail label="Barcode">{item.barcode}</Detail>
              </dl>
            </Card>
          )}
          {item.notes && (
            <Card className={cn(!isManager && item.item_type !== "retail" && "sm:col-span-2")}>
              <h2 className="eyebrow mb-3">Notes</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{item.notes}</p>
            </Card>
          )}
        </section>
      )}

      {/* Recent changes */}
      <section>
        <h2 className="mb-1 font-display text-2xl font-semibold text-ink">Recent changes</h2>
        <p className="mb-3 text-sm text-ink-muted">
          {isManager ? "The last 12 changes at this club. Full history arrives in Phase 2." : "Changes you've made to this item."}
        </p>
        {historyQuery.isPending ? (
          <p className="text-sm text-ink-muted">Loading…</p>
        ) : historyQuery.isError ? (
          <p className="text-sm text-out">{friendlyError(historyQuery.error)}</p>
        ) : historyQuery.data.length === 0 ? (
          <Card className="flex items-center gap-3 text-sm text-ink-muted">
            <History aria-hidden className="size-4 shrink-0" />
            No changes yet.
          </Card>
        ) : (
          <Card className="p-0 sm:p-0">
            <ul className="divide-y divide-line">
              {historyQuery.data.map((row) => (
                <li key={row.id} className="px-4 py-3">
                  <p className="text-sm text-ink">
                    <span className="font-medium">{row.person?.full_name || "Someone"}</span>{" "}
                    {describeChange(row.change_type, Number(row.quantity_change), Number(row.quantity_before), Number(row.quantity_after), item.unit)}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {row.location?.full_path} · {timeAgo(row.created_at)}
                  </p>
                  {row.note && <p className="mt-1 text-sm italic text-ink-muted">“{row.note}”</p>}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <StockChangeDialog
        open={changing !== null}
        onClose={() => setChanging(null)}
        item={stockItem}
        place={changing}
        locations={locations.active}
        locationsLoading={locations.isPending}
      />
      {isManager && (
        <PlaceItemDialog
          open={placing}
          onClose={() => setPlacing(false)}
          item={stockItem}
          locations={locations.active}
          locationsLoading={locations.isPending}
          alreadyAt={new Set(places.map((p) => p.locationId))}
        />
      )}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right text-ink">{children ?? <span className="text-ink-muted">—</span>}</dd>
    </div>
  );
}

/** "counted 14 rolls (was 12)", "took 2 rolls", "moved 4 rolls here" */
function describeChange(type: StockChangeType, change: number, before: number, after: number, unit: string): string {
  const amount = qtyWithUnit(Math.abs(change), unit);
  switch (type) {
    case "initial":
      return `placed ${qtyWithUnit(after, unit)} here`;
    case "count":
      return change === 0 ? `counted ${qtyWithUnit(after, unit)} (no change)` : `counted ${qtyWithUnit(after, unit)} (was ${formatQty(before)})`;
    case "correction":
      return `corrected the total to ${qtyWithUnit(after, unit)} (was ${formatQty(before)})`;
    case "move_out":
      return `moved ${amount} away`;
    case "move_in":
      return `moved ${amount} here`;
    default:
      return `${CHANGE_VERBS[type]} ${amount}`;
  }
}
