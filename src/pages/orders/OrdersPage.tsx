import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, ClipboardCheck, ListChecks, PackageCheck, ShoppingCart, Truck } from "lucide-react";
import { useToast } from "../../components/Toast";
import { buttonClasses, Card, PageHeader } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import { qtyWithUnit, timeAgo } from "../../lib/items";
import type { Order } from "../../lib/queries";
import { friendlyError, must, supabase } from "../../lib/supabase";
import { ArrivedDialog } from "./ArrivedDialog";
import { countProgress, money, orderEditsKey, readOrderEdits, shortDate, useWeeklyOrder, type WeeklyItem } from "./shared";

/** A count left open this long was probably forgotten, so offer a fresh one. */
const STALE_DAYS = 4;
const HISTORY_SHOWN = 5;

export function OrdersPage() {
  const { currentSite, isManager } = useAuth();
  const weekly = useWeeklyOrder();
  const { items, inv, count, orders } = weekly;
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [arriving, setArriving] = useState<Order | null>(null);
  const [showAll, setShowAll] = useState(false);
  const itemById = useMemo(() => new Map(inv.items.map((i) => [i.id, i])), [inv.items]);

  const start = useMutation({
    mutationFn: async (fresh: boolean) =>
      must(await supabase!.rpc("start_order_count", { p_site_id: currentSite!.id, p_fresh: fresh })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["order-count"] });
      navigate("/orders/count");
    },
    onError: (e) => toast(friendlyError(e), "error"),
  });

  if (weekly.isPending) return <p className="text-sm text-ink-muted">Loading orders…</p>;
  if (weekly.error) return <p className="text-sm text-out">{friendlyError(weekly.error)}</p>;

  const open = count && !count.finished_at ? count : null;
  const progress = countProgress(items, open?.started_at ?? null);
  const stale = open !== null && Date.now() - new Date(open.started_at).getTime() > STALE_DAYS * 86_400_000;
  // Amounts already changed on the order page count here too.
  const edits = readOrderEdits(orderEditsKey(currentSite!.id, count?.id));
  const packsOf = (item: WeeklyItem) => edits[item.id]?.packs ?? item.toOrder;
  const toOrder = items.filter((i) => packsOf(i) > 0);
  const cost = toOrder.reduce((sum, i) => sum + (i.packPrice ?? 0) * packsOf(i), 0);
  const onTheWay = orders.filter((o) => o.status === "ordered");
  const past = orders.filter((o) => o.status !== "ordered");

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Orders"
        description={isManager ? "Count once a week, then order what's running low." : "Once a week, count what's on the shelves."}
      />

      {/* This week's count */}
      <Card>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-blush text-pink-deep">
            <ClipboardCheck aria-hidden className="size-6" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-2xl font-semibold text-ink">Weekly count</h2>
            <p className="mt-0.5 text-sm leading-relaxed text-ink-muted">
              {items.length === 0
                ? "Nothing is on the weekly order yet."
                : open
                  ? `${progress.done} of ${progress.total} counted. Started ${timeAgo(open.started_at)}${open.person?.full_name ? ` by ${open.person.full_name}` : ""}.`
                  : count
                    ? `${items.length} items. Last counted ${shortDate(count.started_at)}${count.person?.full_name ? ` by ${count.person.full_name}` : ""}.`
                    : `${items.length} items, ready for the first count.`}
            </p>
            {stale && (
              <p className="mt-2 text-sm text-ink">
                This one was never finished.{" "}
                <button type="button" disabled={start.isPending} onClick={() => start.mutate(true)} className="font-medium text-lagoon underline">
                  Start this week's count instead
                </button>
              </p>
            )}
          </div>
          {items.length > 0 &&
            (open ? (
              <Link to="/orders/count" className={buttonClasses("primary", "lg", "sm:shrink-0")}>
                Continue counting
              </Link>
            ) : (
              <button type="button" disabled={start.isPending} onClick={() => start.mutate(false)} className={buttonClasses("primary", "lg", "sm:shrink-0")}>
                {start.isPending ? "Starting…" : "Start this week's count"}
              </button>
            ))}
        </div>
        {isManager && !open && onTheWay.length > 0 && (
          <p className="mt-4 rounded-xl bg-low-tint px-4 py-3 text-sm leading-relaxed text-ink">
            Before you count: has the last order arrived? Check it in below first, so nothing is ordered or counted twice.
          </p>
        )}
      </Card>

      {isManager && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <TileLink
            to="/orders/review"
            icon={<ShoppingCart aria-hidden className="size-5" strokeWidth={1.75} />}
            title="This week's order"
            hint={toOrder.length ? `${toOrder.length} ${toOrder.length === 1 ? "item" : "items"} to order, about ${money(cost)}` : "Nothing needs ordering right now"}
          />
          <TileLink
            to="/orders/items"
            icon={<ListChecks aria-hidden className="size-5" strokeWidth={1.75} />}
            title="Items on the weekly order"
            hint={`${items.length} items. Add, change or archive them here`}
          />
        </div>
      )}

      {isManager && onTheWay.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 font-display text-2xl font-semibold text-ink">On its way</h2>
          <div className="flex flex-col gap-3">
            {onTheWay.map((order) => {
              const waiting = order.lines.filter((l) => l.received_quantity < l.quantity);
              return (
                <Card key={order.id} className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <Truck aria-hidden className="hidden size-6 shrink-0 text-lagoon sm:block" strokeWidth={1.75} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink">
                      {waiting.length} {waiting.length === 1 ? "item" : "items"}
                      {order.vendor && ` from ${order.vendor.name}`}
                    </p>
                    <p className="text-sm text-ink-muted">
                      Ordered {shortDate(order.ordered_at)}
                      {order.person?.full_name && ` by ${order.person.full_name}`}
                      {waiting.length < order.lines.length && ` · ${order.lines.length - waiting.length} already here`}
                    </p>
                    <p className="mt-1 line-clamp-2 text-sm text-ink-muted">
                      {waiting.map((l) => `${l.item_name} (${qtyWithUnit(l.quantity - l.received_quantity, l.pack_unit)})`).join(", ")}
                    </p>
                  </div>
                  <button type="button" onClick={() => setArriving(order)} className={buttonClasses("primary", "md", "sm:shrink-0")}>
                    <PackageCheck aria-hidden className="size-5" />
                    It's here
                  </button>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {isManager && past.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 font-display text-2xl font-semibold text-ink">Past orders</h2>
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {(showAll ? past : past.slice(0, HISTORY_SHOWN)).map((order) => (
              <PastOrder key={order.id} order={order} />
            ))}
          </div>
          {past.length > HISTORY_SHOWN && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className={buttonClasses("quiet", "md", "mt-2")}>
              {showAll ? "Show fewer" : `Show all ${past.length}`}
            </button>
          )}
        </section>
      )}

      <ArrivedDialog
        order={arriving}
        itemById={itemById}
        locations={inv.locations}
        locationOrder={inv.locationOrder}
        onClose={() => setArriving(null)}
      />
    </div>
  );
}

function TileLink(props: { to: string; icon: React.ReactNode; title: string; hint: string }) {
  return (
    <Link to={props.to} className="flex items-center gap-4 rounded-2xl border border-line bg-white p-5 transition hover:border-lagoon/40 hover:shadow-sm">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">{props.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-ink">{props.title}</span>
        <span className="mt-0.5 block text-sm leading-snug text-ink-muted">{props.hint}</span>
      </span>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-muted" />
    </Link>
  );
}

function PastOrder({ order }: { order: Order }) {
  const prices = order.lines.filter((l) => l.pack_price !== null);
  const total = prices.reduce((sum, l) => sum + l.pack_price! * l.quantity, 0);
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 hover:bg-sand [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-ink">{shortDate(order.ordered_at)}</span>
          <span className="block text-sm text-ink-muted">
            {order.lines.length} {order.lines.length === 1 ? "item" : "items"}
            {order.vendor && ` · ${order.vendor.name}`}
            {order.status === "cancelled" && " · Cancelled"}
            {order.is_imported && " · From your Amazon report"}
          </span>
        </span>
        {prices.length > 0 && <span className="tabular text-sm text-ink">{money(total)}</span>}
        <ChevronDown aria-hidden className="size-5 shrink-0 text-ink-muted transition-transform group-open:rotate-180" />
      </summary>
      <ul className="border-t border-line bg-sand/60 px-4 py-2">
        {order.lines.map((line) => {
          const short = order.status === "received" && line.received_quantity < line.quantity;
          return (
            <li key={line.id} className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
              <Link to={`/items/${line.item_id}`} className="min-w-0 text-ink hover:underline">
                {line.item_name}
              </Link>
              <span className={cn("tabular shrink-0 text-ink-muted", short && "text-low")}>
                {qtyWithUnit(line.quantity, line.pack_unit)}
                {short && ` (${line.received_quantity} came)`}
                {line.pack_price !== null && ` · ${money(line.pack_price * line.quantity)}`}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
