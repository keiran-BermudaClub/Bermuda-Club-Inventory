import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ShoppingCart } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import { qtyWithUnit } from "../../lib/items";
import { useInventory, useItemCosts, useLatestCount, useOrders, type ItemListRow } from "../../lib/queries";
import { must, supabase } from "../../lib/supabase";
import { amazonCode, orderDates, packsToOrder, unitsOnOrder, usuallyEvery } from "../../lib/weeklyOrder";

/** An item on the weekly order, with everything the Orders screens show about it. */
export type WeeklyItem = ItemListRow & {
  /** Units ordered but not here yet. */
  onOrder: number;
  /** What it's bought by ("case"), and how many units are in one. */
  packUnit: string;
  perPack: number;
  /** Last price paid for one pack. Null when there's no price yet (or for staff). */
  packPrice: number | null;
  /** Packs to order now to get back to Par. 0 = enough for now. */
  toOrder: number;
  /** Amazon's product code, when the item has a real product link. */
  amazonCode: string | null;
  lastOrdered: string | null;
  /** "about every 2 weeks" */
  usually: string | null;
};

export function useWeeklyOrder() {
  const { isManager } = useAuth();
  const inv = useInventory();
  const count = useLatestCount();
  const orders = useOrders();
  const costs = useItemCosts(isManager);

  const items = useMemo<WeeklyItem[]>(() => {
    const onOrder = unitsOnOrder(orders.data ?? []);
    const dates = orderDates(orders.data ?? []);
    const spot = (item: ItemListRow) =>
      Math.min(...item.places.map((p) => inv.locationOrder.get(p.locationId) ?? Infinity), Infinity);
    return inv.items
      .filter((item) => item.onOrderGuide)
      .map((item) => {
        const perPack = item.unitsPerOrder ?? 1;
        const cost = costs.data?.get(item.id);
        const waiting = onOrder.get(item.id) ?? 0;
        const history = dates.get(item.id) ?? [];
        return {
          ...item,
          onOrder: waiting,
          packUnit: perPack > 1 ? (item.orderUnit ?? "pack") : item.unit,
          perPack,
          packPrice: cost === undefined ? null : Math.round(cost * perPack * 100) / 100,
          // Never counted means we don't know how many there are, so don't guess an order.
          toOrder: item.places.length
            ? packsToOrder({ onHand: item.total, onOrder: waiting, reorderAt: item.reorderAt, restockTo: item.restockTo, perPack })
            : 0,
          amazonCode: amazonCode(item.purchaseUrl, item.sku),
          lastOrdered: history[0] ?? null,
          usually: usuallyEvery(history),
        };
      })
      .sort((a, b) => spot(a) - spot(b) || a.name.localeCompare(b.name));
  }, [inv.items, inv.locationOrder, orders.data, costs.data]);

  return {
    items,
    inv,
    count: count.data ?? null,
    orders: orders.data ?? [],
    isPending: inv.isPending || count.isPending || (isManager && (orders.isPending || costs.isPending)),
    error: inv.error ?? count.error ?? orders.error ?? costs.error ?? null,
  };
}

/** Counted since the given count began? */
export const countedSince = (lastCounted: string | null, startedAt: string): boolean =>
  lastCounted !== null && new Date(lastCounted).getTime() >= new Date(startedAt).getTime();

/** Each place an item is kept is one thing to count; an item with no place yet is one too. */
export function countProgress(items: ItemListRow[], startedAt: string | null): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const item of items) {
    total += Math.max(1, item.places.length);
    if (startedAt) done += item.places.filter((p) => countedSince(p.lastCounted, startedAt)).length;
  }
  return { done, total };
}

/** Saves one count, and shows it everywhere straight away without reloading the list. */
export function useSaveCount() {
  const queryClient = useQueryClient();
  const { currentSite } = useAuth();
  const siteId = currentSite?.id;
  return async (itemId: string, locationId: string, quantity: number) => {
    const row = must(
      await supabase!.rpc("record_stock_change", {
        p_item_id: itemId,
        p_location_id: locationId,
        p_change_type: "count",
        p_quantity: quantity,
        p_note: "Weekly count",
      }),
    ) as { quantity: number; last_counted_at: string | null };
    // A reload that started before this save would put the old number back.
    await queryClient.cancelQueries({ queryKey: ["items", siteId] });
    queryClient.setQueryData<ItemListRow[]>(["items", siteId], (rows) =>
      rows?.map((item) => {
        if (item.id !== itemId) return item;
        const old = item.places.find((p) => p.locationId === locationId);
        const place = {
          locationId,
          quantity: Number(row.quantity),
          locationPar: old?.locationPar ?? null,
          lastCounted: row.last_counted_at,
        };
        const places = old ? item.places.map((p) => (p === old ? place : p)) : [...item.places, place];
        return { ...item, places, total: places.reduce((sum, p) => sum + p.quantity, 0) };
      }),
    );
    for (const key of [["item-stock", itemId], ["item-history", itemId], ["site-history"]]) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };
}

/** After an order is placed, checked in or cancelled, refresh everything it touches. */
export function useRefreshOrders() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      ["orders", "order-count", "items", "item-costs", "item-stock", "item-history", "site-history"].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
}

/** Changes made to the suggested order, kept on this device until it's placed. */
export type OrderEdits = Record<string, { packs?: number; price?: string; inCart?: boolean }>;

/** A new count starts a new set of changes. */
export const orderEditsKey = (siteId: string, countId: string | undefined) => `weekly-order:${siteId}:${countId ?? "none"}`;

export function readOrderEdits(key: string): OrderEdits {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "{}") as OrderEdits) ?? {};
  } catch {
    return {};
  }
}

export function storeOrderEdits(key: string, edits: OrderEdits) {
  try {
    // Changes left over from earlier counts at this club are no longer needed.
    const club = key.slice(0, key.lastIndexOf(":") + 1);
    for (const old of Object.keys(localStorage)) if (old.startsWith(club) && old !== key) localStorage.removeItem(old);
    if (Object.keys(edits).length) localStorage.setItem(key, JSON.stringify(edits));
    else localStorage.removeItem(key);
  } catch {
    // Private browsing: the order still works, it just isn't remembered.
  }
}

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (n: number) => dollars.format(n);

/** "Dec 14", with the year only when it isn't this one. */
export function shortDate(iso: string): string {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: sameYear ? undefined : "numeric" });
}

/** "Order 2 tubs" / "Enough" */
export function OrderPill({ packs, unit, className }: { packs: number; unit: string; className?: string }) {
  const order = packs > 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-2xl px-2.5 py-1 text-center text-xs font-semibold leading-tight sm:whitespace-nowrap sm:px-3 sm:text-sm",
        order ? "bg-lagoon text-white" : "bg-ok-tint text-ok",
        className,
      )}
    >
      {order ? <ShoppingCart aria-hidden className="hidden size-3.5 sm:block" strokeWidth={2.25} /> : <Check aria-hidden className="size-3.5" strokeWidth={2.5} />}
      {order ? `Order ${qtyWithUnit(packs, unit)}` : "Enough"}
    </span>
  );
}

/** Two or three choices side by side, one picked. */
export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={props.label} className="flex gap-1 rounded-xl bg-sand-deep p-1">
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={props.value === o.value}
          onClick={() => props.onChange(o.value)}
          className={cn(
            "h-10 flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors",
            props.value === o.value ? "bg-white text-ink shadow-sm" : "text-ink-muted hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
