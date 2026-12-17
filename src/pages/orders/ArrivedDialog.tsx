import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Dialog } from "../../components/Dialog";
import { FormError, inputClasses } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { buttonClasses } from "../../components/ui";
import { cn } from "../../lib/cn";
import { parseQty, qtyWithUnit, unitLabel } from "../../lib/items";
import type { LocationNode } from "../../lib/locations";
import type { ItemListRow, Order } from "../../lib/queries";
import { friendlyError, must, supabase } from "../../lib/supabase";
import { shortDate, useRefreshOrders } from "./shared";

/** Checks in a delivery: adds it to the shelf counts and ticks it off the order. */
export function ArrivedDialog(props: {
  order: Order | null;
  itemById: Map<string, ItemListRow>;
  locations: LocationNode[];
  locationOrder: Map<string, number>;
  onClose: () => void;
}) {
  const { order } = props;
  return (
    <Dialog
      open={order !== null}
      onClose={props.onClose}
      title="What arrived?"
      description={order ? `Ordered ${shortDate(order.ordered_at)}${order.vendor ? ` from ${order.vendor.name}` : ""}` : undefined}
    >
      {order && <ArrivedForm key={order.id} {...props} order={order} />}
    </Dialog>
  );
}

function ArrivedForm(props: {
  order: Order;
  itemById: Map<string, ItemListRow>;
  locations: LocationNode[];
  locationOrder: Map<string, number>;
  onClose: () => void;
}) {
  const { order } = props;
  const toast = useToast();
  const refresh = useRefreshOrders();
  const waiting = order.lines.filter((l) => l.received_quantity < l.quantity);

  /** Where each item usually goes: the first place it's kept, in walking order. */
  const usualPlace = (itemId: string) =>
    [...(props.itemById.get(itemId)?.places ?? [])].sort(
      (a, b) => (props.locationOrder.get(a.locationId) ?? 0) - (props.locationOrder.get(b.locationId) ?? 0),
    )[0]?.locationId ?? "";

  // Counted after ordering? Then the delivery may already be in the count.
  const countedSinceOrder = waiting.some((l) =>
    props.itemById.get(l.item_id)?.places.some((p) => p.lastCounted && p.lastCounted > order.ordered_at),
  );
  const [alreadyCounted, setAlreadyCounted] = useState(false);
  const [rows, setRows] = useState(() =>
    Object.fromEntries(
      waiting.map((l) => [l.id, { quantity: String(l.quantity - l.received_quantity), locationId: usualPlace(l.item_id) }]),
    ),
  );
  // The one-tap way is enough unless something has no usual place yet.
  const [showList, setShowList] = useState(() => waiting.some((l) => !usualPlace(l.item_id)));
  const set = (id: string, patch: Partial<{ quantity: string; locationId: string }>) =>
    setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));

  const receive = useMutation({
    /** arrived: check in what's entered. close: nothing more is coming. */
    mutationFn: async ({ arrived, close }: { arrived: boolean; close: boolean }) => {
      const lines = (arrived ? waiting : []).flatMap((l) => {
        const quantity = parseQty(rows[l.id].quantity) ?? 0;
        if (Number.isNaN(quantity)) throw new Error(`How many ${l.item_name}? Enter a number, or 0 if it didn't come.`);
        if (quantity > 0 && !alreadyCounted && !rows[l.id].locationId) throw new Error(`Choose where ${l.item_name} goes.`);
        return quantity > 0 ? [{ line_id: l.id, quantity, location_id: rows[l.id].locationId || null }] : [];
      });
      if (!lines.length && !close) throw new Error("Enter how many arrived, or close this window.");
      const saved = must(
        await supabase!.rpc("receive_order", {
          p_order_id: order.id,
          p_lines: lines,
          p_close: close,
          p_add_stock: !alreadyCounted,
        }),
      );
      return saved.status;
    },
    onSuccess: async (status) => {
      await refresh();
      toast(status === "received" ? "Delivery checked in" : "Saved. The rest is still on order.");
      props.onClose();
    },
  });

  const cancel = useMutation({
    mutationFn: async () => must(await supabase!.rpc("cancel_order", { p_order_id: order.id })),
    onSuccess: async () => {
      await refresh();
      toast("Order cancelled");
      props.onClose();
    },
  });

  const everythingHere = waiting.every((l) => (parseQty(rows[l.id].quantity) ?? 0) >= l.quantity - l.received_quantity);
  const partlyArrived = order.lines.some((l) => l.received_quantity > 0);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const linkButton = "self-start rounded-lg px-2 py-1.5 text-sm font-medium text-ink-muted hover:bg-sand-deep hover:text-ink";
  const busy = receive.isPending || cancel.isPending;
  const error = receive.error ?? cancel.error;

  return (
    <div className="flex flex-col gap-4">
      {(countedSinceOrder || alreadyCounted) && (
        <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-low-tint px-3.5 py-3">
          <input
            type="checkbox"
            checked={alreadyCounted}
            onChange={(e) => setAlreadyCounted(e.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-lagoon"
          />
          <span className="text-sm leading-relaxed">
            <span className="block font-medium text-ink">These were already on the shelf when you last counted</span>
            <span className="text-ink-muted">Some have been counted since this order was placed. Tick this so they aren't counted twice.</span>
          </span>
        </label>
      )}

      {!showList && (
        <p className="text-sm leading-relaxed text-ink-muted">
          {alreadyCounted
            ? `Ticks off all ${waiting.length === 1 ? "of it" : `${waiting.length} items`} without changing any counts.`
            : `Adds ${waiting.length === 1 ? "it" : `all ${waiting.length} items`} to where ${waiting.length === 1 ? "it's" : "they're"} usually kept.`}
        </p>
      )}

      {showList && (
      <ul className="divide-y divide-line rounded-xl border border-line">
        {waiting.map((line) => {
          const item = props.itemById.get(line.item_id);
          const places = new Set(item?.places.map((p) => p.locationId));
          const row = rows[line.id];
          const left = line.quantity - line.received_quantity;
          return (
            <li key={line.id} className="px-3 py-3">
              <p className="text-sm font-medium leading-snug text-ink">{line.item_name}</p>
              <div className="mt-2 flex items-center gap-2">
                <label className="sr-only" htmlFor={`got-${line.id}`}>
                  How many {line.item_name} arrived
                </label>
                <input
                  id={`got-${line.id}`}
                  value={row.quantity}
                  onChange={(e) => set(line.id, { quantity: e.target.value })}
                  onFocus={(e) => e.target.select()}
                  inputMode="decimal"
                  autoComplete="off"
                  className={cn(inputClasses, "tabular max-w-16 px-1 text-center font-semibold")}
                />
                <span className="whitespace-nowrap text-sm text-ink-muted">
                  of {qtyWithUnit(left, line.pack_unit)}
                  {line.units_per_pack > 1 && ` (${line.units_per_pack} ${unitLabel(item?.unit ?? "each", 2)} in one)`}
                </span>
              </div>
              {!alreadyCounted && (
                <select
                  value={row.locationId}
                  onChange={(e) => set(line.id, { locationId: e.target.value })}
                  aria-label={`Where ${line.item_name} goes`}
                  className={cn(inputClasses, "mt-2 text-sm", !row.locationId && "border-low-icon")}
                >
                  <option value="">Where does it go?</option>
                  {places.size > 0 && (
                    <optgroup label="Usually kept in">
                      {props.locations.filter((l) => places.has(l.id)).map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.full_path}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Anywhere else">
                    {props.locations.filter((l) => !places.has(l.id)).map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.full_path}
                      </option>
                    ))}
                  </optgroup>
                </select>
              )}
            </li>
          );
        })}
      </ul>
      )}

      <FormError message={error ? friendlyError(error) : null} />
      <button type="button" disabled={busy} onClick={() => receive.mutate({ arrived: true, close: false })} className={buttonClasses("primary", "lg")}>
        {receive.isPending ? "Saving…" : everythingHere ? "Everything's here" : "Check in what's here"}
      </button>
      {!showList && (
        <button type="button" disabled={busy} onClick={() => setShowList(true)} className={buttonClasses("secondary", "lg")}>
          Something's missing or goes elsewhere
        </button>
      )}
      {!everythingHere && <p className="-mt-2 text-sm text-ink-muted">Anything missing stays on order, so you can check it in later.</p>}

      {confirmCancel ? (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <p className="text-sm leading-relaxed text-ink">
            Cancel this order? Nothing is added to the shelves, and its items can be suggested again. This can't be undone.
          </p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => setConfirmCancel(false)} className={buttonClasses("secondary")}>
              Keep it
            </button>
            <button type="button" disabled={busy} onClick={() => cancel.mutate()} className={buttonClasses("danger")}>
              {cancel.isPending ? "Cancelling…" : "Cancel the order"}
            </button>
          </div>
        </div>
      ) : showList && !everythingHere ? (
        <button type="button" disabled={busy} onClick={() => receive.mutate({ arrived: true, close: true })} className={linkButton}>
          Check in what's here, and the rest isn't coming
        </button>
      ) : partlyArrived && !showList ? (
        <button type="button" disabled={busy} onClick={() => receive.mutate({ arrived: false, close: true })} className={linkButton}>
          Nothing more is coming
        </button>
      ) : !partlyArrived ? (
        <button type="button" disabled={busy} onClick={() => setConfirmCancel(true)} className={linkButton}>
          This order was cancelled
        </button>
      ) : null}
    </div>
  );
}
