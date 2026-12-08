import { Link } from "react-router";
import { ChevronRight, MapPin } from "lucide-react";
import type { LocationNode } from "../lib/locations";

/** "12 items · 3 inside", "No items yet · 2 inside", "No items yet" */
export function locationSummary(location: LocationNode, itemCount: number): string {
  const inside = location.children.length;
  return [
    itemCount ? `${itemCount} ${itemCount === 1 ? "item" : "items"}` : "No items yet",
    inside ? `${inside} inside` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The part of a path above the location itself: "Closet 1 › Back shelf" → "Closet 1". */
export function parentPath(fullPath: string): string {
  return fullPath.split(" › ").slice(0, -1).join(" › ");
}

/** A tappable location: name, what's in it, and (optionally) where it sits. */
export function LocationRow(props: { location: LocationNode; itemCount: number; showPath?: boolean }) {
  const { location } = props;
  const above = props.showPath ? parentPath(location.full_path) : "";
  return (
    <Link
      to={`/locations/${location.id}`}
      className="flex items-center gap-3 px-3 py-3 transition-colors hover:bg-sand sm:px-4"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
        <MapPin aria-hidden className="size-5" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        {above && <span className="block truncate text-xs text-ink-muted">{above}</span>}
        <span className="block font-medium leading-snug text-ink">{location.name}</span>
        <span className="block text-sm text-ink-muted">{locationSummary(location, props.itemCount)}</span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-muted" />
    </Link>
  );
}
