import { useId, useState } from "react";
import { Check, Search } from "lucide-react";
import { inputClasses } from "./forms";
import { cn } from "../lib/cn";
import type { LocationNode } from "../lib/locations";

/**
 * Choose one location from the club's tree. Type to narrow the list
 * ("back shelf", "sim 2"); the full path shows while searching so repeated
 * names like "Ball storage" are easy to tell apart.
 */
export function LocationPicker(props: {
  /** Active locations in tree order. */
  locations: LocationNode[];
  value: string | null;
  onChange: (id: string) => void;
  label: string;
  /** Locations that can't be chosen, with a short reason shown next to them. */
  unavailable?: Map<string, string>;
  loading?: boolean;
}) {
  const id = useId();
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const shown = words.length
    ? props.locations.filter((n) => words.every((w) => n.full_path.toLowerCase().includes(w)))
    : props.locations;
  const selected = props.locations.find((n) => n.id === props.value);

  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink">{props.label}</legend>
      {selected && (
        <p className="mb-2 text-sm text-ink-muted">
          Chosen: <span className="font-medium text-ink">{selected.full_path}</span>
        </p>
      )}
      <div className="overflow-hidden rounded-xl border border-line">
        <div className="relative border-b border-line">
          <label htmlFor={`${id}-filter`} className="sr-only">
            Find a location
          </label>
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <input
            id={`${id}-filter`}
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Type to find a location"
            autoComplete="off"
            enterKeyHint="search"
            onKeyDown={(e) => {
              // Enter picks the only match instead of submitting the form.
              if (e.key === "Enter") {
                e.preventDefault();
                const choices = shown.filter((n) => !props.unavailable?.has(n.id));
                if (choices.length === 1) props.onChange(choices[0].id);
              }
            }}
            className={cn(inputClasses, "rounded-none border-0 pl-10 focus:ring-0")}
          />
        </div>
        <div role="radiogroup" aria-label={props.label} className="max-h-64 overflow-y-auto overscroll-contain">
          {props.loading ? (
            <p className="px-4 py-3 text-sm text-ink-muted">Loading locations…</p>
          ) : shown.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-muted">No location matches “{filter.trim()}”.</p>
          ) : (
            shown.map((node) => {
              const reason = props.unavailable?.get(node.id);
              const isSelected = node.id === props.value;
              return (
                <label
                  key={node.id}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2 border-b border-line/60 py-2 pr-3 text-sm last:border-b-0 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-inset has-[input:focus-visible]:ring-lagoon",
                    isSelected ? "bg-lagoon-tint text-ink" : "hover:bg-sand",
                    reason && "cursor-not-allowed text-ink-muted hover:bg-transparent",
                  )}
                  style={{ paddingLeft: words.length ? "1rem" : `${1 + (node.depth - 1) * 1.1}rem` }}
                >
                  <input
                    type="radio"
                    name={`${id}-location`}
                    value={node.id}
                    checked={isSelected}
                    disabled={Boolean(reason)}
                    onChange={() => props.onChange(node.id)}
                    className="sr-only"
                  />
                  <span className={cn("min-w-0 flex-1", node.depth === 1 && !words.length && "font-medium")}>
                    {words.length ? node.full_path : node.name}
                  </span>
                  {reason && <span className="shrink-0 text-xs">{reason}</span>}
                  {isSelected && <Check aria-hidden className="size-4 shrink-0 text-lagoon" />}
                </label>
              );
            })
          )}
        </div>
      </div>
    </fieldset>
  );
}
