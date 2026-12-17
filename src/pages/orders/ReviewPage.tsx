import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { ChevronDown, CircleCheck, Link2, Minus, Plus, ShoppingCart, TriangleAlert, X } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import { FormError, inputClasses } from "../../components/forms";
import { ItemPhoto } from "../../components/ItemPhoto";
import { useToast } from "../../components/Toast";
import { buttonClasses, Card, PageHeader } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import { formatQty, parseQty, qtyWithUnit } from "../../lib/items";
import { useVendors } from "../../lib/queries";
import { friendlyError, must, supabase } from "../../lib/supabase";
import { amazonCartUrl, amazonProductUrl, amazonSearchUrl, isAmazonLink } from "../../lib/weeklyOrder";
import { BackLink } from "../manage/ManageHomePage";
import { OutLink, PasteLinkDialog } from "./AmazonLink";
import {
  countedSince,
  money,
  orderEditsKey,
  readOrderEdits,
  shortDate,
  storeOrderEdits,
  useRefreshOrders,
  useWeeklyOrder,
  type OrderEdits,
  type WeeklyItem,
} from "./shared";

/** Trips to Amazon and back (or a reload) mustn't lose changes, so they're saved on the device. */
function useEdits(key: string) {
  const [edits, setEdits] = useState(() => readOrderEdits(key));
  useEffect(() => storeOrderEdits(key, edits), [key, edits]);
  const change = (id: string, patch: OrderEdits[string]) => setEdits((e) => ({ ...e, [id]: { ...e[id], ...patch } }));
  const forget = (ids: string[]) => setEdits((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !ids.includes(id))));
  return { edits, change, forget };
}

type Line = { item: WeeklyItem; packs: number; price: string; priceValue: number | null; badPrice: boolean; inCart: boolean };
type VendorGroup = { key: string; vendorId: string | null; name: string; lines: Line[] };

export function ReviewPage() {
  const { currentSite } = useAuth();
  const weekly = useWeeklyOrder();
  const vendors = useVendors();

  if (weekly.isPending || vendors.isPending) return <p className="text-sm text-ink-muted">Working out this week's order…</p>;
  const error = weekly.error ?? vendors.error;
  if (error) return <p className="text-sm text-out">{friendlyError(error)}</p>;
  const key = orderEditsKey(currentSite!.id, weekly.count?.id);
  return <Review key={key} storageKey={key} weekly={weekly} vendors={vendors.data ?? []} />;
}

function Review(props: {
  storageKey: string;
  weekly: ReturnType<typeof useWeeklyOrder>;
  vendors: { id: string; name: string }[];
}) {
  const { items, inv, count } = props.weekly;
  const { edits, change, forget } = useEdits(props.storageKey);
  const [pasting, setPasting] = useState<WeeklyItem | null>(null);
  const [placing, setPlacing] = useState<VendorGroup | null>(null);

  const { groups, rest } = useMemo(() => {
    const vendorName = new Map(props.vendors.map((v) => [v.id, v.name]));
    const byVendor = new Map<string, VendorGroup>();
    const rest: WeeklyItem[] = [];
    for (const item of items) {
      const edit = edits[item.id];
      const packs = edit?.packs ?? item.toOrder;
      if (packs <= 0) {
        rest.push(item);
        continue;
      }
      const price = edit?.price ?? (item.packPrice === null ? "" : item.packPrice.toFixed(2));
      const parsed = parseQty(price.replace(/^\s*\$/, ""));
      const key = item.vendorId ?? "none";
      let group = byVendor.get(key);
      if (!group) {
        group = { key, vendorId: item.vendorId, name: (item.vendorId && vendorName.get(item.vendorId)) || "No vendor", lines: [] };
        byVendor.set(key, group);
      }
      group.lines.push({
        item,
        packs,
        price,
        priceValue: parsed !== null && !Number.isNaN(parsed) ? parsed : null,
        badPrice: Number.isNaN(parsed),
        inCart: edit?.inCart ?? false,
      });
    }
    const groups = [...byVendor.values()].sort((a, b) => b.lines.length - a.lines.length || a.name.localeCompare(b.name));
    for (const g of groups) g.lines.sort((a, b) => a.item.name.localeCompare(b.item.name));
    rest.sort((a, b) => a.name.localeCompare(b.name));
    return { groups, rest };
  }, [items, edits, props.vendors]);

  const lines = groups.flatMap((g) => g.lines);
  const total = lines.reduce((sum, l) => sum + (l.priceValue ?? 0) * l.packs, 0);
  const unpriced = lines.filter((l) => l.priceValue === null).length;

  // What the suggestions can't know.
  const neverCounted = items.filter((i) => i.places.length === 0).length;
  const notThisTime = count
    ? items.filter((i) => i.places.length > 0 && !i.places.every((p) => countedSince(p.lastCounted, count.started_at))).length
    : 0;

  return (
    <div className="max-w-4xl">
      <BackLink to="/orders" label="Orders" />
      <PageHeader
        title="This week's order"
        description={
          lines.length ? (
            <>
              {lines.length} {lines.length === 1 ? "item" : "items"}, about <span className="font-medium text-ink">{money(total)}</span>
              {unpriced > 0 && ` plus ${unpriced} without a price yet`}. Change any amount before you order.
            </>
          ) : undefined
        }
      />

      {(neverCounted > 0 || notThisTime > 0) && (
        <div className="mb-6 flex gap-3 rounded-2xl bg-low-tint px-4 py-3.5">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-low-icon" />
          <div className="text-sm leading-relaxed text-ink">
            {neverCounted > 0 && (
              <p>
                {neverCounted} {neverCounted === 1 ? "item has" : "items have"} never been counted, so nothing is suggested for{" "}
                {neverCounted === 1 ? "it" : "them"}.
              </p>
            )}
            {notThisTime > 0 && (
              <p>
                {notThisTime} {notThisTime === 1 ? "item wasn't" : "items weren't"} counted this time, so the order uses the last known
                amount.
              </p>
            )}
            <Link to="/orders/count" className="mt-1 inline-block font-medium text-lagoon hover:underline">
              {count && !count.finished_at ? "Go back to the count" : "Open the weekly count"}
            </Link>
          </div>
        </div>
      )}

      {lines.length === 0 && (
        <Card className="flex gap-3">
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-ok" />
          <div>
            <p className="font-medium text-ink">Nothing needs ordering.</p>
            <p className="mt-1 text-sm text-ink-muted">Everything counted is above its Reorder at number, or already on its way.</p>
          </div>
        </Card>
      )}

      {groups.map((group) => (
        <VendorOrder
          key={group.key}
          group={group}
          showName={groups.length > 1}
          iconFor={(item) => (item.categoryId ? inv.categoryById.get(item.categoryId)?.icon : null)}
          onChange={change}
          onPaste={setPasting}
          onPlace={() => setPlacing(group)}
        />
      ))}

      {rest.length > 0 && <NotNeeded items={rest} onAdd={(item) => change(item.id, { packs: 1 })} />}

      <PasteLinkDialog item={pasting} onClose={() => setPasting(null)} />
      <PlaceOrderDialog
        group={placing}
        isLast={groups.length <= 1}
        onClose={() => setPlacing(null)}
        onPlaced={(ids) => forget(ids)}
      />
    </div>
  );
}

function VendorOrder(props: {
  group: VendorGroup;
  showName: boolean;
  iconFor: (item: WeeklyItem) => string | null | undefined;
  onChange: (id: string, patch: OrderEdits[string]) => void;
  onPaste: (item: WeeklyItem) => void;
  onPlace: () => void;
}) {
  const { group } = props;
  const ready = group.lines.filter((l) => l.item.amazonCode);
  const cartUrl = amazonCartUrl(ready.map((l) => ({ code: l.item.amazonCode!, quantity: l.packs })));
  const isAmazon = /^amazon/i.test(group.name) || group.lines.some((l) => isAmazonLink(l.item.purchaseUrl) || l.item.amazonCode);
  const total = group.lines.reduce((sum, l) => sum + (l.priceValue ?? 0) * l.packs, 0);
  const byHand = group.lines.length - ready.length;

  return (
    <section className="mb-10" aria-label={`Order from ${group.name}`}>
      {props.showName && (
        <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
          <h2 className="font-display text-2xl font-semibold text-ink">{group.name}</h2>
          <p className="tabular text-sm text-ink-muted">{money(total)}</p>
        </div>
      )}
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
        {group.lines.map((line) => (
          <OrderLine
            key={line.item.id}
            line={line}
            icon={props.iconFor(line.item)}
            isAmazon={isAmazon}
            onChange={(patch) => props.onChange(line.item.id, patch)}
            onPaste={() => props.onPaste(line.item)}
          />
        ))}
      </ul>

      <Card className="mt-4">
        <ol className="flex flex-col gap-6">
          <Step number={1} title={isAmazon ? "Fill your Amazon cart" : "Order them"}>
            {isAmazon ? (
              <>
                {cartUrl ? (
                  <>
                    <a
                      href={cartUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonClasses("primary", "lg", "w-full sm:w-auto")}
                    >
                      <ShoppingCart aria-hidden className="size-5" />
                      {byHand ? `Add ${ready.length} to Amazon cart` : ready.length === 1 ? "Add it to Amazon cart" : `Add all ${ready.length} to Amazon cart`}
                    </a>
                    <p className="mt-2 text-sm text-ink-muted">
                      Opens Amazon with the list and amounts filled in. Sign in with the club's Amazon Business account first.
                    </p>
                  </>
                ) : (
                  <p className="text-sm leading-relaxed text-ink-muted">
                    Once items have a product link, one button fills the whole cart. Tap <span className="font-medium text-ink">Add link</span> on
                    an item to set it up. It's once per item.
                  </p>
                )}
                {byHand > 0 && cartUrl && (
                  <p className="mt-2 text-sm text-ink-muted">
                    {byHand} {byHand === 1 ? "item doesn't" : "items don't"} have a product link yet. Add {byHand === 1 ? "its link" : "their links"} above,
                    or put {byHand === 1 ? "it" : "them"} in the cart yourself.
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-ink-muted">Use the links above, or however you normally order from {group.name === "No vendor" ? "them" : group.name}.</p>
            )}
          </Step>
          <Step number={2} title="Come back and mark it as ordered">
            <button type="button" onClick={props.onPlace} className={buttonClasses("secondary", "lg", "w-full sm:w-auto")}>
              <CircleCheck aria-hidden className="size-5" />
              I've ordered {group.lines.length === 1 ? "it" : `these ${group.lines.length}`}
            </button>
            <p className="mt-2 text-sm text-ink-muted">So they aren't suggested again while they're on their way.</p>
          </Step>
        </ol>
      </Card>
    </section>
  );
}

function Step(props: { number: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-blush text-sm font-semibold text-pink-deep">
        {props.number}
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <p className="mb-3 font-medium text-ink">{props.title}</p>
        {props.children}
      </div>
    </li>
  );
}

function OrderLine(props: {
  line: Line;
  icon?: string | null;
  isAmazon: boolean;
  onChange: (patch: OrderEdits[string]) => void;
  onPaste: () => void;
}) {
  const { item, packs, price, priceValue, badPrice, inCart } = props.line;
  const buyUrl = item.amazonCode ? amazonProductUrl(item.amazonCode) : (item.purchaseUrl ?? (props.isAmazon ? amazonSearchUrl(item.name) : null));
  const stepButton = "flex size-11 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-ink hover:bg-sand-deep";
  return (
    <li className={cn("px-3 py-4 transition-colors sm:px-4", inCart && "bg-lagoon-tint/40")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
          <ItemPhoto path={item.photoPath} icon={props.icon} className="size-14 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="font-medium leading-snug text-ink">{item.name}</p>
            <p className="mt-0.5 text-sm text-ink-muted">
              {[
                item.description,
                item.places.length ? `${formatQty(item.total)} on hand` : "not counted",
                item.onOrder > 0 && `${formatQty(item.onOrder)} on order`,
                item.restockTo !== null && `Par ${formatQty(item.restockTo)}`,
                item.usually,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" aria-label={`One fewer ${item.name}`} onClick={() => props.onChange({ packs: Math.max(0, packs - 1) })} className={stepButton}>
            <Minus aria-hidden className="size-4" />
          </button>
          <p aria-live="polite" className="w-20 text-center leading-tight">
            <span className="tabular block text-xl font-semibold text-ink">{packs}</span>
            <span className="block truncate text-xs text-ink-muted">{qtyWithUnit(packs, item.packUnit).replace(/^\S+\s/, "")}</span>
          </p>
          <button type="button" aria-label={`One more ${item.name}`} onClick={() => props.onChange({ packs: packs + 1 })} className={stepButton}>
            <Plus aria-hidden className="size-4" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative w-24">
            <label htmlFor={`price-${item.id}`} className="sr-only">
              Price of one {item.packUnit} of {item.name}
            </label>
            <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted">$</span>
            <input
              id={`price-${item.id}`}
              value={price}
              onChange={(e) => props.onChange({ price: e.target.value })}
              inputMode="decimal"
              autoComplete="off"
              placeholder="price"
              aria-invalid={badPrice}
              className={cn(inputClasses, "tabular pl-6 pr-2 text-sm", badPrice && "border-out")}
            />
          </div>
          <p className="tabular w-20 text-right font-medium text-ink">{priceValue === null ? "–" : money(priceValue * packs)}</p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm sm:pl-[4.25rem]">
        {props.isAmazon && !item.amazonCode && (
          <>
            <button type="button" onClick={props.onPaste} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-blush px-3 font-medium text-pink-deep hover:bg-blush/70">
              <Link2 aria-hidden className="size-4" />
              Add link
            </button>
            <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-ink-muted">
              <input type="checkbox" checked={inCart} onChange={(e) => props.onChange({ inCart: e.target.checked })} className="size-4 accent-lagoon" />
              In the cart
            </label>
          </>
        )}
        {buyUrl && (
          <OutLink href={buyUrl} className="inline-flex min-h-9 items-center gap-1.5 font-medium text-lagoon hover:underline">
            {props.isAmazon ? (item.amazonCode ? "Open on Amazon" : "Find on Amazon") : "Open the buy link"}
          </OutLink>
        )}
        <button type="button" onClick={() => props.onChange({ packs: 0 })} className="inline-flex min-h-9 items-center gap-1 text-ink-muted hover:text-ink">
          <X aria-hidden className="size-4" />
          Skip this week
        </button>
      </div>
    </li>
  );
}

/** Everything that doesn't need ordering, in case you want some anyway. */
function NotNeeded({ items, onAdd }: { items: WeeklyItem[]; onAdd: (item: WeeklyItem) => void }) {
  return (
    <details className="group rounded-2xl border border-line bg-white">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 font-medium text-ink [&::-webkit-details-marker]:hidden">
        Not needed this week ({items.length})
        <ChevronDown aria-hidden className="size-5 text-ink-muted transition-transform group-open:rotate-180" />
      </summary>
      <ul className="divide-y divide-line border-t border-line">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">{item.name}</p>
              <p className="text-sm text-ink-muted">
                {item.places.length ? `${formatQty(item.total)} on hand` : "Not counted yet"}
                {item.onOrder > 0 && ` · ${formatQty(item.onOrder)} on order`}
                {item.lastOrdered && ` · last ordered ${shortDate(item.lastOrdered)}`}
              </p>
            </div>
            <button type="button" onClick={() => onAdd(item)} className={buttonClasses("quiet")}>
              <Plus aria-hidden className="size-4" />
              Add
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function PlaceOrderDialog(props: {
  group: VendorGroup | null;
  isLast: boolean;
  onClose: () => void;
  onPlaced: (itemIds: string[]) => void;
}) {
  const { group } = props;
  const { currentSite } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const refresh = useRefreshOrders();
  const place = useMutation({
    mutationFn: async () => {
      const bad = group!.lines.find((l) => l.badPrice);
      if (bad) throw new Error(`The price for “${bad.item.name}” isn't a number.`);
      must(
        await supabase!.rpc("place_order", {
          p_site_id: currentSite!.id,
          p_vendor_id: group!.vendorId ?? undefined,
          p_lines: group!.lines.map((l) => ({ item_id: l.item.id, quantity: l.packs, pack_price: l.priceValue })),
        }),
      );
    },
    onSuccess: async () => {
      props.onPlaced(group!.lines.map((l) => l.item.id));
      await refresh();
      toast("Saved. Tap “It's here” in Orders when the delivery arrives.");
      props.onClose();
      if (props.isLast) navigate("/orders");
    },
  });

  return (
    <Dialog open={group !== null} onClose={props.onClose} title="Mark as ordered?">
      {group && (
        <div className="flex flex-col gap-4">
          <p className="leading-relaxed text-ink-muted">
            Only do this once the order is really placed{group.name !== "No vendor" && ` with ${group.name}`}. It records these {group.lines.length}{" "}
            {group.lines.length === 1 ? "item" : "items"} as on their way and finishes this week's count.
          </p>
          <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {group.lines.map((l) => (
              <li key={l.item.id} className="flex justify-between gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 truncate text-ink">{l.item.name}</span>
                <span className="tabular shrink-0 text-ink-muted">{qtyWithUnit(l.packs, l.item.packUnit)}</span>
              </li>
            ))}
          </ul>
          <FormError message={place.error ? friendlyError(place.error) : null} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={props.onClose} className={buttonClasses("secondary")}>
              Not yet
            </button>
            <button type="button" disabled={place.isPending} onClick={() => place.mutate()} className={buttonClasses("primary")}>
              {place.isPending ? "Saving…" : "Yes, it's ordered"}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
