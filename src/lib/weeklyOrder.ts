/*
 * The thinking behind the weekly order guide: how many to order, what's still
 * on its way, how often something is usually ordered, and Amazon links.
 *
 * No imports, so scripts/test-orders.mjs can test it directly.
 */

/* ---------- How many to order ---------- */

export type OrderNumbers = {
  /** Total across every place it's kept, in the unit it's counted in. */
  onHand: number;
  /** Already ordered and still on its way, in the same unit. */
  onOrder?: number;
  reorderAt: number | null;
  /** "Par": fill back up to this. */
  restockTo: number | null;
  /** How many units are in one pack when it's bought by the case; otherwise 1. */
  perPack?: number | null;
};

/**
 * Packs to order to get back to Par, rounded up to whole packs. Zero until
 * the count is at or below Reorder at. The same rule as the old spreadsheet.
 */
export function packsToOrder({ onHand, onOrder = 0, reorderAt, restockTo, perPack }: OrderNumbers): number {
  if (reorderAt === null || restockTo === null || onHand > reorderAt) return 0;
  const packs = (restockTo - onHand - onOrder) / (perPack || 1);
  // Shave off floating-point dust first, so 2.0000000001 doesn't become 3.
  return packs > 0 ? Math.ceil(Math.round(packs * 10000) / 10000) : 0;
}

/* ---------- What past orders say ---------- */

export type OrderForSums = {
  status: string;
  ordered_at: string;
  lines: { item_id: string; quantity: number; received_quantity: number; units_per_pack: number }[];
};

/** Item id → how many units are ordered but haven't arrived. */
export function unitsOnOrder(orders: OrderForSums[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const order of orders) {
    if (order.status !== "ordered") continue;
    for (const line of order.lines) {
      const waiting = Math.max(0, line.quantity - line.received_quantity) * line.units_per_pack;
      if (waiting) totals.set(line.item_id, (totals.get(line.item_id) ?? 0) + waiting);
    }
  }
  return totals;
}

/** Item id → when it was ordered, newest first. Cancelled orders don't count. */
export function orderDates(orders: OrderForSums[]): Map<string, string[]> {
  const dates = new Map<string, string[]>();
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    for (const line of order.lines) dates.set(line.item_id, [...(dates.get(line.item_id) ?? []), order.ordered_at]);
  }
  for (const list of dates.values()) list.sort((a, b) => b.localeCompare(a));
  return dates;
}

const DAY = 86_400_000;

/**
 * "about every 2 weeks", from the typical gap between orders. Uses the middle
 * gap, so one long break doesn't skew it. Null until it's been ordered twice.
 */
export function usuallyEvery(dates: string[]): string | null {
  const days = [...new Set(dates.map((d) => Math.round(new Date(d).getTime() / DAY)))].sort((a, b) => a - b);
  if (days.length < 2) return null;
  const gaps = days.slice(1).map((d, i) => d - days[i]).sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const gap = gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  if (gap < 10) return "about every week";
  if (gap < 12) return "every week or two";
  if (gap < 18) return "about every 2 weeks";
  if (gap < 25) return "about every 3 weeks";
  if (gap < 36) return "about every month";
  if (gap < 50) return "about every 6 weeks";
  return `about every ${Math.max(2, Math.round(gap / 30.4))} months`;
}

/* ---------- Amazon ---------- */

/** The first web address in some text. Sharing from the Amazon app copies "Product name https://a.co/d/…". */
export function findLink(text: string): string | null {
  return text.match(/https?:\/\/[^\s<>"]+/i)?.[0] ?? null;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export const isAmazonLink = (url: string | null): boolean => {
  const host = hostOf(url ?? "");
  return host === "amazon.com" || host.endsWith(".amazon.com") || isAmazonShareLink(url);
};

/** A short link from Amazon's Share button. It hides the product code until it's opened. */
export const isAmazonShareLink = (url: string | null): boolean => ["a.co", "amzn.to", "amzn.com"].includes(hostOf(url ?? ""));

/**
 * Amazon's 10-character product code, from a product page's address or the
 * "Vendor's product code" box. Null for searches and short links, which don't
 * say which product they mean.
 */
export function amazonCode(url: string | null, productCode: string | null = null): string | null {
  if (url && isAmazonLink(url)) {
    const path = url.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?=[/?#]|$)/i);
    if (path) return path[1].toUpperCase();
  }
  const code = productCode?.trim() ?? "";
  return /^B0[a-z0-9]{8}$/i.test(code) ? code.toUpperCase() : null;
}

export const amazonProductUrl = (code: string) => `https://www.amazon.com/dp/${code}`;
export const amazonSearchUrl = (text: string) => `https://www.amazon.com/s?${new URLSearchParams({ k: text })}`;

/** One link that puts every item in the Amazon cart. Amazon shows the list and asks before adding. */
export function amazonCartUrl(lines: { code: string; quantity: number }[]): string | null {
  const totals = new Map<string, number>();
  for (const { code, quantity } of lines) {
    const whole = Math.ceil(quantity);
    if (whole > 0) totals.set(code, (totals.get(code) ?? 0) + whole);
  }
  if (!totals.size) return null;
  const params = [...totals].map(([code, quantity], i) => `ASIN.${i + 1}=${code}&Quantity.${i + 1}=${quantity}`);
  return `https://www.amazon.com/gp/aws/cart/add.html?${params.join("&")}`;
}
