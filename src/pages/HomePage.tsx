import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import {
  ChevronRight,
  ClipboardCheck,
  MapPin,
  MessageSquareWarning,
  Plus,
  ScanLine,
  Search,
  SearchX,
  X,
  type LucideIcon,
} from "lucide-react";
import { ItemPhoto } from "../components/ItemPhoto";
import { LocationRow, parentPath } from "../components/LocationRow";
import { buttonClasses, Card, PhaseTag, StockStatusBadge } from "../components/ui";
import { cn } from "../lib/cn";
import { firstName, useAuth } from "../lib/auth";
import { formatQty, qtyWithUnit } from "../lib/items";
import { useInventory, type ItemListRow } from "../lib/queries";
import type { ItemMatch } from "../lib/search";
import { getStockStatus } from "../lib/stock";
import { friendlyError } from "../lib/supabase";

function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

type QuickAction = { label: string; hint: string; icon: LucideIcon; to?: string; phase?: number };

const QUICK_ACTIONS: QuickAction[] = [
  { label: "Browse locations", hint: "Rooms, closets and shelves", icon: MapPin, to: "/locations" },
  { label: "Weekly order", hint: "Count the shelves, see what to buy", icon: ClipboardCheck, to: "/orders" },
  { label: "Report a problem", hint: "Missing, damaged or misplaced", icon: MessageSquareWarning, phase: 2 },
  { label: "Scan a shelf", hint: "Point your camera at a QR label", icon: ScanLine, phase: 4 },
];

/** How many items to list before asking for another word. */
const ITEM_LIMIT = 40;
const PLACE_LIMIT = 5;

function QuickActionTile({ action }: { action: QuickAction }) {
  const Icon = action.icon;
  const content: ReactNode = (
    <>
      <span className="flex size-11 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
        <Icon aria-hidden className="size-5" strokeWidth={1.75} />
      </span>
      <span className="mt-4 block font-medium text-ink">{action.label}</span>
      <span className="mt-0.5 block text-sm leading-snug text-ink-muted">{action.hint}</span>
      {action.phase && <PhaseTag phase={action.phase} className="absolute right-3 top-3" />}
    </>
  );
  const base = "relative block rounded-2xl border border-line bg-white p-4 transition sm:p-5";

  return action.to ? (
    <Link to={action.to} className={cn(base, "hover:border-lagoon/40 hover:shadow-sm")}>
      {content}
    </Link>
  ) : (
    <div aria-disabled="true" className={cn(base, "opacity-75")}>
      {content}
    </div>
  );
}

/**
 * The search box text, also kept in the address (/?q=towels), so pressing
 * Back after opening a result brings the same results back.
 */
function useSearchQuery() {
  const [params, setParams] = useSearchParams();
  const fromAddress = params.get("q") ?? "";
  const [query, setQuery] = useState(fromAddress);
  const written = useRef(fromAddress);

  // The address changed on its own (Back button, tapping Find again): follow it.
  useEffect(() => {
    if (fromAddress !== written.current) {
      written.current = fromAddress;
      setQuery(fromAddress);
    }
  }, [fromAddress]);

  const writeAddress = (value: string) => {
    const v = value.trim() ? value : "";
    if (v === written.current) return;
    written.current = v;
    setParams(v ? { q: v } : {}, { replace: true, preventScrollReset: true });
  };

  // While typing, update the address after a short pause (phones limit how often it can change).
  useEffect(() => {
    const timer = setTimeout(() => writeAddress(query), 400);
    return () => clearTimeout(timer);
  });

  return { query, setQuery, writeAddress };
}

export function HomePage() {
  const { profile } = useAuth();
  const { query, setQuery, writeAddress } = useSearchQuery();
  const inputRef = useRef<HTMLInputElement>(null);
  const name = firstName(profile);
  const searching = query.trim().length > 0;

  return (
    <div>
      <p className="eyebrow mb-3">
        {greeting()}
        {name && `, ${name}`}
      </p>
      <h1 className="font-display text-4xl font-semibold leading-[1.1] text-ink sm:text-5xl">
        What are you looking for?
      </h1>

      <form
        role="search"
        className="mt-6 max-w-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          writeAddress(query);
          // Tapping "Search" on a phone keyboard: put the keyboard away so the results are visible.
          inputRef.current?.blur();
        }}
      >
        <label htmlFor="inventory-search" className="sr-only">
          Search inventory
        </label>
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-muted"
          />
          <input
            ref={inputRef}
            id="inventory-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Try “towels”, “shampoo” or “Sim 2”"
            className="h-14 w-full rounded-2xl border border-line bg-white pl-12 pr-12 text-lg text-ink shadow-[0_1px_2px_rgba(31,42,48,0.05)] placeholder:text-ink-muted/70 focus:border-lagoon focus:ring-4 focus:ring-lagoon/10 focus-visible:outline-none [&::-webkit-search-cancel-button]:appearance-none"
          />
          {searching && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                writeAddress("");
                inputRef.current?.focus();
              }}
              className="absolute right-2 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted hover:bg-sand-deep hover:text-ink"
            >
              <X aria-hidden className="size-5" />
            </button>
          )}
        </div>
        {!searching && (
          <p className="mt-2 px-1 text-sm text-ink-muted">
            Search by name, nickname, barcode or place, like “shampoo locker”. Typos are fine.
          </p>
        )}
      </form>

      {searching ? (
        <SearchResults query={query} />
      ) : (
        <section aria-label="Quick actions" className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {QUICK_ACTIONS.map((action) => (
            <QuickActionTile key={action.label} action={action} />
          ))}
        </section>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------
 * Results
 * ------------------------------------------------------------------- */

function SearchResults({ query }: { query: string }) {
  const { isManager, currentSite } = useAuth();
  const inv = useInventory();
  // Keeps typing smooth: the list catches up a moment later if the phone is busy.
  const q = useDeferredValue(query.trim());
  const itemMatches = useMemo(() => inv.searchItems(q, ITEM_LIMIT + 1), [inv.searchItems, q]);
  const placeMatches = useMemo(() => inv.searchLocations(q, PLACE_LIMIT), [inv.searchLocations, q]);

  if (inv.error) return <p className="mt-6 text-sm text-out">{friendlyError(inv.error)}</p>;
  if (inv.isPending) {
    return (
      <p role="status" className="mt-6 text-sm text-ink-muted">
        Loading…
      </p>
    );
  }

  const items = itemMatches.slice(0, ITEM_LIMIT);
  const addLink = `/manage/items/new?name=${encodeURIComponent(q)}`;

  if (!items.length && !placeMatches.length) {
    const nothingYet = inv.items.length === 0;
    return (
      <Card className="mt-6 max-w-2xl text-center">
        <p role="status" className="sr-only">
          No results
        </p>
        <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-sand-deep text-ink-muted">
          <SearchX aria-hidden className="size-6" strokeWidth={1.75} />
        </span>
        <p className="mt-4 font-medium text-ink">
          {nothingYet ? `No items have been added at ${currentSite?.name ?? "this club"} yet` : `Nothing matches “${q}”`}
        </p>
        {!nothingYet && (
          <p className="mt-1 text-sm text-ink-muted">
            Check the spelling, try fewer words, or another name for it (like “TP” for toilet paper).
            {!isManager && " If it should be here, let a manager know."}
          </p>
        )}
        {isManager && (
          <Link to={addLink} className={buttonClasses("secondary", "md", "mt-5")}>
            <Plus aria-hidden className="size-4" />
            Add “{q.length > 30 ? `${q.slice(0, 30)}…` : q}” as a new item
          </Link>
        )}
      </Card>
    );
  }

  return (
    <div className="mt-6 flex max-w-2xl flex-col gap-6">
      <p role="status" className="sr-only">
        {[
          placeMatches.length && `${placeMatches.length} ${placeMatches.length === 1 ? "place" : "places"}`,
          items.length && `${items.length} ${items.length === 1 ? "item" : "items"}`,
        ]
          .filter(Boolean)
          .join(" and ")}{" "}
        found
      </p>

      {placeMatches.length > 0 && (
        <section aria-labelledby="results-places">
          <h2 id="results-places" className="eyebrow mb-2">
            Places
          </h2>
          <Card className="p-0 sm:p-0">
            <ul className="divide-y divide-line">
              {placeMatches.map((location) => (
                <li key={location.id}>
                  <LocationRow location={location} itemCount={inv.itemCounts.get(location.id) ?? 0} showPath />
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      {items.length > 0 && (
        <section aria-labelledby="results-items">
          <h2 id="results-items" className="eyebrow mb-2">
            Items
          </h2>
          <Card className="p-0 sm:p-0">
            <ul className="divide-y divide-line">
              {items.map((match) => (
                <li key={match.item.id}>
                  <ItemResult match={match} inv={inv} />
                </li>
              ))}
            </ul>
          </Card>
          {itemMatches.length > ITEM_LIMIT && (
            <p className="mt-2 text-sm text-ink-muted">
              Showing the best {ITEM_LIMIT} matches. Add another word to narrow it down.
            </p>
          )}
        </section>
      )}

      {isManager && (
        <p className="text-sm text-ink-muted">
          Not what you're looking for?{" "}
          <Link to={addLink} className="font-medium text-lagoon hover:underline">
            Add a new item
          </Link>
        </p>
      )}
    </div>
  );
}

/** How many places to list under an item before "+N more". */
const PLACES_SHOWN = 3;

function ItemResult({ match, inv }: { match: ItemMatch<ItemListRow>; inv: ReturnType<typeof useInventory> }) {
  const item = match.item;
  const category = item.categoryId ? inv.categoryById.get(item.categoryId) : undefined;
  const status = getStockStatus(item.total, item.reorderAt);

  // Places named in the search first ("balls sim 2"), then in the same order as the location tree.
  const matched = new Set(match.matchedPlaces);
  const places = item.places
    .filter((p) => inv.locationById.has(p.locationId))
    .sort(
      (a, b) =>
        Number(matched.has(b.locationId)) - Number(matched.has(a.locationId)) ||
        (inv.locationOrder.get(a.locationId) ?? 0) - (inv.locationOrder.get(b.locationId) ?? 0),
    );
  const shown = places.length > PLACES_SHOWN ? places.slice(0, PLACES_SHOWN - 1) : places;
  const more = places.length - shown.length;

  return (
    <Link to={`/items/${item.id}`} className="flex gap-3 px-3 py-3 transition-colors hover:bg-sand sm:px-4">
      <ItemPhoto path={item.photoPath} icon={category?.icon} />
      <span className="min-w-0 flex-1">
        <span className="flex items-start gap-3">
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-medium leading-snug text-ink">{item.name}</span>
            {category && <span className="block truncate text-sm text-ink-muted">{category.name}</span>}
          </span>
          {places.length > 0 && (
            <span className="flex shrink-0 flex-col items-end gap-1">
              <span className="tabular text-sm font-medium text-ink">{qtyWithUnit(item.total, item.unit)}</span>
              {status !== "ok" && <StockStatusBadge status={status} />}
            </span>
          )}
        </span>

        {places.length === 0 ? (
          <span className="mt-1.5 block text-sm text-ink-muted">Not placed anywhere yet</span>
        ) : (
          <span className="mt-2 flex flex-col gap-1">
            {shown.map((place) => {
              const location = inv.locationById.get(place.locationId)!;
              const above = parentPath(location.full_path);
              return (
                <span key={place.locationId} className="flex items-start gap-1.5 text-sm">
                  <MapPin aria-hidden className="mt-0.5 size-3.5 shrink-0 text-lagoon" strokeWidth={2} />
                  <span className="line-clamp-2 min-w-0 flex-1 text-ink-muted">
                    {above && `${above} › `}
                    <span className="font-medium text-ink">{location.name}</span>
                  </span>
                  <span className={cn("tabular shrink-0", place.quantity <= 0 ? "font-medium text-out" : "text-ink")}>
                    {formatQty(place.quantity)}
                  </span>
                </span>
              );
            })}
            {more > 0 && (
              <span className="pl-5 text-sm text-ink-muted">
                +{more} more {more === 1 ? "place" : "places"}
              </span>
            )}
          </span>
        )}
      </span>
      <ChevronRight aria-hidden className="mt-3.5 size-4 shrink-0 text-ink-muted" />
    </Link>
  );
}
