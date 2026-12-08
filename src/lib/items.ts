import type { Enums } from "./database.types";

export type ItemType = Enums<"item_type">;
export type StockChangeType = Enums<"stock_change_type">;

export const ITEM_TYPES: { value: ItemType; label: string; hint: string }[] = [
  { value: "consumable", label: "Supply", hint: "Gets used up, like shampoo or paper towels" },
  { value: "asset", label: "Equipment", hint: "Lasts, like yoga mats, chairs or a vacuum" },
  { value: "retail", label: "Retail", hint: "Sold to members, with a price and barcode" },
];

export const ITEM_TYPE_LABELS: Record<ItemType, string> = Object.fromEntries(
  ITEM_TYPES.map((t) => [t.value, t.label]),
) as Record<ItemType, string>;

/** Suggestions for the "Counted in" box. People can type anything else. */
export const COMMON_UNITS = [
  "each", "bottle", "roll", "box", "pack", "pair", "case", "bag", "can", "jar",
  "tube", "set", "towel", "sheet", "pod", "gallon", "liter", "pound",
];

/** How each history entry reads: "Keiran counted 14". */
export const CHANGE_VERBS: Record<StockChangeType, string> = {
  initial: "placed",
  take: "took",
  add: "added",
  receive: "received",
  count: "counted",
  sold: "sold",
  damaged: "marked damaged",
  lost: "marked lost",
  found: "found",
  move_out: "moved out",
  move_in: "moved in",
  correction: "corrected to",
};

/** "counted 14 rolls (was 12)", "took 2 rolls", "moved 4 rolls here" */
export function describeChange(type: StockChangeType, change: number, before: number, after: number, unit: string): string {
  const amount = qtyWithUnit(Math.abs(change), unit);
  switch (type) {
    case "initial":
      return `placed ${qtyWithUnit(after, unit)} here`;
    case "count":
      return change === 0
        ? `counted ${qtyWithUnit(after, unit)} (no change)`
        : `counted ${qtyWithUnit(after, unit)} (was ${formatQty(before)})`;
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

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

/** 14 → "14", 2.5 → "2.5", 1200 → "1,200" */
export function formatQty(quantity: number): string {
  return numberFormat.format(quantity);
}

/** ("bottle", 3) → "bottles"; "each" never changes; already-plural units are left alone. */
export function unitLabel(unit: string, quantity: number): string {
  const u = unit.trim();
  if (quantity === 1 || !u) return u;
  const lower = u.toLowerCase();
  if (lower === "each" || (lower.endsWith("s") && !lower.endsWith("ss"))) return u;
  if (/(s|x|z|ch|sh)$/i.test(u)) return `${u}es`;
  if (/[^aeiou]y$/i.test(u)) return `${u.slice(0, -1)}ies`;
  return `${u}s`;
}

/** 14 bottles · 1 roll · 6 each */
export function qtyWithUnit(quantity: number, unit: string): string {
  return `${formatQty(quantity)} ${unitLabel(unit, quantity)}`;
}

/**
 * Reads a quantity typed by a person. Accepts "12", "2.5", " 1,200 ".
 * Returns null for blank, NaN for anything that isn't a number zero or above.
 */
export function parseQty(input: string): number | null {
  const cleaned = input.trim().replace(/,/g, "");
  if (!cleaned) return null;
  if (!/^(\d+\.?\d*|\.\d+)$/.test(cleaned)) return Number.NaN;
  const value = Number(cleaned);
  return Number.isFinite(value) && value < 1e9 ? Math.round(value * 100) / 100 : Number.NaN;
}

/** "TP, loo roll ,, Kleenex" → ["TP", "loo roll", "Kleenex"] */
export function parseAliases(input: string): string[] {
  return [...new Set(input.split(",").map((s) => s.trim()).filter(Boolean))];
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** "just now", "5 minutes ago", "yesterday", "3 weeks ago" */
export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return "just now";
  if (abs < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), "hour");
  if (abs < 86400 * 7) return relative.format(Math.round(seconds / 86400), "day");
  if (abs < 86400 * 30) return relative.format(Math.round(seconds / (86400 * 7)), "week");
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
