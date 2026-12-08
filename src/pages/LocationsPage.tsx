import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router";
import { MapPin, Search } from "lucide-react";
import { inputClasses } from "../components/forms";
import { LocationRow } from "../components/LocationRow";
import { buttonClasses, Card, PageHeader } from "../components/ui";
import { useAuth } from "../lib/auth";
import { cn } from "../lib/cn";
import { useInventory } from "../lib/queries";
import { friendlyError } from "../lib/supabase";

/** Every room and area at the club. Tap one to go inside. */
export function LocationsPage() {
  const { currentSite, isAdmin } = useAuth();
  const inv = useInventory();
  const [filter, setFilter] = useState("");
  const q = useDeferredValue(filter.trim());
  const matches = useMemo(() => inv.searchLocations(q, 40), [inv.searchLocations, q]);
  const topLevel = inv.locations.filter((l) => !l.parent_id);

  return (
    <div className="max-w-3xl">
      <PageHeader
        eyebrow={currentSite?.name}
        title="Locations"
        description="Every room, closet and shelf. Tap one to see what's kept there."
      />

      {inv.error ? (
        <p className="text-sm text-out">{friendlyError(inv.error)}</p>
      ) : inv.isPending ? (
        <p className="text-sm text-ink-muted">Loading locations…</p>
      ) : inv.locations.length === 0 ? (
        <Card className="text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
            <MapPin aria-hidden className="size-6" strokeWidth={1.75} />
          </span>
          <p className="mt-4 font-medium text-ink">No locations yet</p>
          <p className="mt-1 text-sm text-ink-muted">
            {isAdmin
              ? "Set up the rooms, closets and shelves first. Then add items to them."
              : "An admin hasn't set up the rooms and closets yet."}
          </p>
          {isAdmin && (
            <Link to="/manage/locations" className={buttonClasses("primary", "md", "mt-5")}>
              Set up locations
            </Link>
          )}
        </Card>
      ) : (
        <>
          <div className="relative mb-4">
            <label htmlFor="location-filter" className="sr-only">
              Find a location
            </label>
            <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            <input
              id="location-filter"
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Find a location, like “sim 2” or “back shelf”"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              className={cn(inputClasses, "pl-10")}
            />
          </div>

          {q && matches.length === 0 ? (
            <p role="status" className="text-sm text-ink-muted">
              No location matches “{q}”. Check the spelling or try fewer words.
            </p>
          ) : (
            <Card className="p-0 sm:p-0">
              <ul className="divide-y divide-line">
                {(q ? matches : topLevel).map((location) => (
                  <li key={location.id}>
                    <LocationRow location={location} itemCount={inv.itemCounts.get(location.id) ?? 0} showPath={Boolean(q)} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {!q && (
            <p className="mt-3 text-sm text-ink-muted">
              Item counts include everything inside, like the shelves in a closet.
            </p>
          )}
        </>
      )}
    </div>
  );
}
