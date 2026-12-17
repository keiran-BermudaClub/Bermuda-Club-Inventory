import { useMemo, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import {
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  History,
  LayoutGrid,
  MapPin,
  Package,
  Plus,
  Sheet,
  TriangleAlert,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { ItemPhoto } from "../../components/ItemPhoto";
import { buttonClasses, Card, PageHeader, PhaseTag, StockStatusBadge } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import { describeChange, qtyWithUnit, timeAgo } from "../../lib/items";
import { useInventory, useItemCosts, useSiteHistory } from "../../lib/queries";
import { getStockStatus } from "../../lib/stock";
import { friendlyError } from "../../lib/supabase";

/**
 * Small "‹ Manage" link at the top of each management screen.
 * With `preferHistory`, it becomes "‹ Back" and returns to the previous
 * screen (search results, a location…) when there is one in this app.
 */
export function BackLink({
  to = "/manage",
  label = "Manage",
  preferHistory = false,
}: {
  to?: string;
  label?: string;
  preferHistory?: boolean;
}) {
  const navigate = useNavigate();
  // The router numbers each screen in this tab's history; 0 means this is the first one.
  const canGoBack = preferHistory && Number(window.history.state?.idx ?? 0) > 0;
  return (
    <Link
      to={to}
      onClick={(e) => {
        if (canGoBack) {
          e.preventDefault();
          navigate(-1);
        }
      }}
      className="-ml-2 mb-4 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-lagoon hover:bg-lagoon-tint"
    >
      <ChevronLeft aria-hidden className="size-4" />
      {canGoBack ? "Back" : label}
    </Link>
  );
}

type Tile = {
  label: string;
  hint: string;
  icon: LucideIcon;
  to?: string;
  phase?: string;
  adminOnly?: boolean;
};

const TILES: Tile[] = [
  { label: "Items", hint: "Everything you track, with photos and quantities", icon: Package, to: "/manage/items" },
  { label: "Spreadsheets", hint: "Add many items or locations from Excel, or download everything", icon: Sheet, to: "/manage/spreadsheets" },
  { label: "Locations", hint: "Rooms, closets and shelves, up to 6 levels deep", icon: MapPin, to: "/manage/locations", adminOnly: true },
  { label: "Categories", hint: "How items are grouped, like Cleaning or Retail", icon: LayoutGrid, to: "/manage/categories", adminOnly: true },
  { label: "Vendors", hint: "Where you buy from, with contacts and account numbers", icon: Truck, to: "/manage/vendors" },
  { label: "People", hint: "Add staff, set roles and reset passwords", icon: Users, to: "/manage/people", adminOnly: true },
];

export function ManageHomePage() {
  const { isAdmin, currentSite } = useAuth();
  const tiles = TILES.filter((t) => !t.adminOnly || isAdmin);

  return (
    <div>
      <PageHeader
        eyebrow="Manage"
        title={currentSite?.name ?? "Overview"}
        description="What's running low, what changed lately, and where everything is kept."
      />
      <Dashboard />
      <h2 className="mb-4 mt-12 font-display text-2xl font-semibold text-ink">Set up</h2>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
        {tiles.map((tile) => {
          const Icon = tile.icon;
          const content = (
            <>
              <span className="flex size-11 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
                <Icon aria-hidden className="size-5" strokeWidth={1.75} />
              </span>
              <span className="mt-4 block font-medium text-ink">{tile.label}</span>
              <span className="mt-0.5 block text-sm leading-snug text-ink-muted">{tile.hint}</span>
              {tile.phase && (
                <span className="absolute right-3 top-3">
                  <PhaseTag phase={tile.phase} />
                </span>
              )}
            </>
          );
          const base = "relative block rounded-2xl border border-line bg-white p-5 transition";
          return tile.to ? (
            <Link key={tile.label} to={tile.to} className={cn(base, "hover:border-lagoon/40 hover:shadow-sm")}>
              {content}
            </Link>
          ) : (
            <div key={tile.label} aria-disabled="true" className={cn(base, "opacity-75")}>
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------
 * Dashboard
 * ------------------------------------------------------------------- */

const count = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
/** 1,284 in full; 12.9K from ten thousand up. */
const bigNumber = (n: number) => (n >= 10_000 ? count.format(n) : n.toLocaleString());
/** $84.50 · $1,284 · $12.9K */
function money(n: number): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    notation: n >= 100_000 ? "compact" : "standard",
    maximumFractionDigits: n >= 1_000 ? 0 : 2,
  }).format(n);
}

/** How many rows the "Needs attention", "Recent changes" and ranked lists show. */
const LIST_LIMIT = 6;

function Dashboard() {
  const inv = useInventory();
  const costs = useItemCosts();
  const history = useSiteHistory(LIST_LIMIT + 2);

  const summary = useMemo(() => {
    const placed = inv.items.filter((i) => i.places.length > 0);
    const flagged = placed
      .map((item) => ({ item, status: getStockStatus(item.total, item.reorderAt) }))
      .filter((f) => f.status !== "ok")
      // Out first, then low; alphabetical within each.
      .sort((a, b) => (a.status === b.status ? a.item.name.localeCompare(b.item.name) : a.status === "out" ? -1 : 1));
    let value = 0;
    let missingCost = 0;
    for (const item of placed) {
      const cost = costs.data?.get(item.id);
      if (cost === undefined) {
        if (item.total > 0) missingCost++;
      } else value += cost * item.total;
    }
    return {
      placed: placed.length,
      unplaced: inv.items.length - placed.length,
      flagged,
      low: flagged.filter((f) => f.status === "low").length,
      out: flagged.filter((f) => f.status === "out").length,
      value,
      missingCost,
      hasCosts: Boolean(costs.data?.size),
    };
  }, [inv.items, costs.data]);

  // Areas (top-level locations) and categories, ranked by how many different items they hold.
  const byArea = useMemo(
    () =>
      inv.locations
        .filter((l) => !l.parent_id)
        .map((l) => ({ id: l.id, name: l.name, to: `/locations/${l.id}`, value: inv.itemCounts.get(l.id) ?? 0 }))
        .filter((r) => r.value > 0)
        .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
    [inv.locations, inv.itemCounts],
  );
  const byCategory = useMemo(() => {
    const counts = new Map<string | null, number>();
    for (const item of inv.items) {
      const key = item.categoryId && inv.categoryById.has(item.categoryId) ? item.categoryId : null;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts]
      .map(([id, value]) => ({
        id: id ?? "none",
        name: id ? inv.categoryById.get(id)!.name : "No category",
        to: id ? `/manage/items?category=${id}` : "/manage/items?category=none",
        value,
      }))
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  }, [inv.items, inv.categoryById]);

  if (inv.error) return <p className="text-sm text-out">{friendlyError(inv.error)}</p>;
  if (inv.isPending) return <p className="text-sm text-ink-muted">Loading the dashboard…</p>;

  if (inv.items.length === 0) {
    return (
      <Card className="max-w-2xl">
        <span className="flex size-12 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
          <Package aria-hidden className="size-6" strokeWidth={1.75} />
        </span>
        <p className="mt-4 font-medium text-ink">Let's add what you keep in stock</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-muted">
          Once items are in, this page shows what's running low, what changed recently, and where everything is.
          The fastest start: fill in the spreadsheet template and import it. Or add items one at a time, with photos.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link to="/manage/spreadsheets" className={buttonClasses("primary", "md")}>
            <Sheet aria-hidden className="size-4" />
            Import a spreadsheet
          </Link>
          <Link to="/manage/items/new" className={buttonClasses("secondary", "md")}>
            <Plus aria-hidden className="size-4" />
            Add an item
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Headline numbers */}
      <section aria-label="At a glance" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatTile
          label="Items"
          value={bigNumber(inv.items.length)}
          hint={summary.unplaced ? `${summary.unplaced} not placed yet` : "All placed in a location"}
          to={summary.unplaced ? "/manage/items?status=unplaced" : "/manage/items"}
        />
        <StatTile
          label="Running low"
          icon={summary.low ? <TriangleAlert aria-hidden className="size-4 text-low-icon" strokeWidth={2.25} /> : undefined}
          value={bigNumber(summary.low)}
          hint="At or below Reorder at"
          to="/manage/items?status=low"
        />
        <StatTile
          label="Out of stock"
          icon={summary.out ? <CircleX aria-hidden className="size-4 text-out" strokeWidth={2.25} /> : undefined}
          value={bigNumber(summary.out)}
          hint="None left anywhere"
          to="/manage/items?status=out"
        />
        <StatTile
          label="Stock value"
          value={summary.hasCosts ? money(summary.value) : "—"}
          hint={
            !summary.hasCosts
              ? "Add a cost per unit to items to see this"
              : summary.missingCost
                ? `${summary.missingCost} ${summary.missingCost === 1 ? "item has" : "items have"} no cost yet`
                : "Quantity × cost, all items"
          }
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* What needs doing */}
        <Panel
          title="Needs attention"
          footer={
            summary.flagged.length > LIST_LIMIT && (
              <Link to="/manage/items?status=attention" className="text-sm font-medium text-lagoon hover:underline">
                See all {summary.flagged.length}
              </Link>
            )
          }
        >
          {summary.flagged.length === 0 ? (
            <p className="flex items-start gap-2 px-4 py-4 text-sm text-ink-muted">
              <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-ok" />
              Nothing is low or out. Items only show here once they have a “Reorder at” number, or run out.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {summary.flagged.slice(0, LIST_LIMIT).map(({ item, status }) => (
                <li key={item.id}>
                  <Link to={`/items/${item.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-sand">
                    <ItemPhoto
                      path={item.photoPath}
                      icon={item.categoryId ? inv.categoryById.get(item.categoryId)?.icon : null}
                      className="size-10 rounded-lg"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">{item.name}</span>
                      <span className="block text-sm text-ink-muted">
                        {status === "out"
                          ? "None left"
                          : `${qtyWithUnit(item.total, item.unit)} · reorder at ${qtyWithUnit(item.reorderAt ?? 0, item.unit)}`}
                      </span>
                    </span>
                    <StockStatusBadge status={status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* What happened */}
        <Panel title="Recent changes">
          {history.isPending ? (
            <p className="px-4 py-4 text-sm text-ink-muted">Loading…</p>
          ) : history.isError ? (
            <p className="px-4 py-4 text-sm text-out">{friendlyError(history.error)}</p>
          ) : history.data.length === 0 ? (
            <p className="flex items-start gap-2 px-4 py-4 text-sm text-ink-muted">
              <History aria-hidden className="mt-0.5 size-4 shrink-0" />
              No changes yet. Counts, deliveries and moves will show here.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {history.data.slice(0, LIST_LIMIT).map((row) => (
                <li key={row.id}>
                  <Link
                    to={row.item ? `/items/${row.item.id}` : "#"}
                    className="block px-4 py-3 transition-colors hover:bg-sand"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-medium text-ink">{row.item?.name ?? "An item"}</span>
                      <span className="shrink-0 text-xs text-ink-muted">{timeAgo(row.created_at)}</span>
                    </span>
                    <span className="block text-sm text-ink-muted">
                      {row.person?.full_name || "Someone"}{" "}
                      {describeChange(
                        row.change_type,
                        Number(row.quantity_change),
                        Number(row.quantity_before),
                        Number(row.quantity_after),
                        row.item?.unit ?? "each",
                      )}
                    </span>
                    {row.location && <span className="block truncate text-xs text-ink-muted">{row.location.full_path}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="By area"
          footer={
            <Link to="/locations" className="text-sm font-medium text-lagoon hover:underline">
              Browse all locations
            </Link>
          }
        >
          {byArea.length === 0 ? (
            <p className="px-4 py-4 text-sm text-ink-muted">No items have been placed in a location yet.</p>
          ) : (
            <RankedBars rows={byArea.slice(0, LIST_LIMIT + 2)} unit="item" />
          )}
        </Panel>

        <Panel title="By category">
          <RankedBars rows={byCategory.slice(0, LIST_LIMIT + 2)} unit="item" />
        </Panel>
      </div>
    </div>
  );
}

/** A headline number: label, value, one line of context. */
function StatTile(props: { label: string; value: string; hint: string; icon?: ReactNode; to?: string }) {
  const content = (
    <>
      <span className="flex items-center gap-1.5 text-sm font-medium text-ink-muted">
        {props.icon}
        {props.label}
      </span>
      {/* Sans, proportional figures: easier to read at this size than the heading serif. */}
      <span className="mt-2 block font-sans text-3xl font-semibold text-ink">{props.value}</span>
      <span className="mt-1 block text-sm leading-snug text-ink-muted">{props.hint}</span>
    </>
  );
  const base = "block rounded-2xl border border-line bg-white p-4 sm:p-5";
  return props.to ? (
    <Link to={props.to} className={cn(base, "transition hover:border-lagoon/40 hover:shadow-sm")}>
      {content}
    </Link>
  ) : (
    <div className={base}>{content}</div>
  );
}

function Panel(props: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section aria-label={props.title} className="flex flex-col rounded-2xl border border-line bg-white">
      <h2 className="px-4 pb-1 pt-4 font-display text-xl font-semibold text-ink">{props.title}</h2>
      <div className="flex-1">{props.children}</div>
      {props.footer && <div className="border-t border-line px-4 py-3">{props.footer}</div>}
    </section>
  );
}

/**
 * Ranked horizontal bars, largest first: a name, its figure, and a thin bar
 * under it on one shared scale. One colour, because the rows are compared by
 * length, not told apart by colour. Every figure is printed, so nothing is
 * hidden behind hovering.
 */
function RankedBars(props: { rows: { id: string; name: string; to: string; value: number }[]; unit: string }) {
  const max = Math.max(1, ...props.rows.map((r) => r.value));
  return (
    <ul className="px-2 pb-3 pt-1">
      {props.rows.map((row) => (
        <li key={row.id}>
          <Link
            to={row.to}
            aria-label={`${row.name}: ${row.value} ${row.value === 1 ? props.unit : `${props.unit}s`}`}
            className="group flex items-center gap-2 rounded-lg px-2 py-2 transition-colors hover:bg-sand"
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-ink">{row.name}</span>
                <span className="tabular shrink-0 text-ink-muted">{row.value.toLocaleString()}</span>
              </span>
              <span
                aria-hidden
                className="mt-1.5 block h-2 rounded-r bg-lagoon transition-opacity group-hover:opacity-85"
                style={{ width: `${Math.max(2, (row.value / max) * 100)}%` }}
              />
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
