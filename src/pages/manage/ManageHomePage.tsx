import { Link, useNavigate } from "react-router";
import { ChevronLeft, LayoutGrid, MapPin, Package, Truck, Users, ChartColumn, type LucideIcon } from "lucide-react";
import { PageHeader, PhaseTag } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";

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
  { label: "Locations", hint: "Rooms, closets and shelves, up to 6 levels deep", icon: MapPin, to: "/manage/locations", adminOnly: true },
  { label: "Categories", hint: "How items are grouped, like Cleaning or Retail", icon: LayoutGrid, to: "/manage/categories", adminOnly: true },
  { label: "Vendors", hint: "Where you buy from, with contacts and account numbers", icon: Truck, to: "/manage/vendors" },
  { label: "Items", hint: "Everything you track, with photos and quantities", icon: Package, to: "/manage/items" },
  { label: "Dashboard", hint: "Totals, low stock and recent changes", icon: ChartColumn, phase: "1E" },
  { label: "People", hint: "Invite staff and set roles. For now, add people in Supabase.", icon: Users, phase: "2", adminOnly: true },
];

export function ManageHomePage() {
  const { isAdmin } = useAuth();
  const tiles = TILES.filter((t) => !t.adminOnly || isAdmin);

  return (
    <div>
      <PageHeader eyebrow="Manage" title="Set up the club" description="Organise where things live, how they're grouped, and everything you keep in stock. The dashboard arrives in step 1E." />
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
