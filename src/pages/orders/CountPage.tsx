import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, CircleCheck, MapPin, Minus, Pencil, Plus, Search, SearchX } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import { inputClasses } from "../../components/forms";
import { ItemPhoto } from "../../components/ItemPhoto";
import { LocationPicker } from "../../components/LocationPicker";
import { useToast } from "../../components/Toast";
import { buttonClasses, Card, PageHeader, StockStatusBadge } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import { formatQty, parseQty, qtyWithUnit } from "../../lib/items";
import type { LocationNode } from "../../lib/locations";
import { getStockStatus } from "../../lib/stock";
import { friendlyError, must, supabase } from "../../lib/supabase";
import { packsToOrder } from "../../lib/weeklyOrder";
import { BackLink } from "../manage/ManageHomePage";
import { CountWalk } from "./CountWalk";
import { countedSince, countProgress, OrderPill, Segmented, useSaveCount, useWeeklyOrder, type WeeklyItem } from "./shared";
import { WeeklyItemDialog, type WeeklyItemTarget } from "./WeeklyItemDialog";

type Place = WeeklyItem["places"][number];
type Row = { key: string; item: WeeklyItem; place: Place | null; done: boolean };
type Group = { key: string; title: string; parent: string; rows: Row[] };

const UNPLACED = "unplaced";
/** How often to pick up counts made on someone else's phone or iPad. */
const REFRESH_MS = 30_000;

type View = "walk" | "list";
/** Remembers on each device whether the count is done one at a time or as a list. */
const VIEW_KEY = "count-view";

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "walk";
  } catch {
    return "walk";
  }
}

export function CountPage() {
  const { currentSite, isManager } = useAuth();
  const { items, inv, count, isPending, error } = useWeeklyOrder();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [view, setView] = useState<View>(readView);

  const open = count && !count.finished_at ? count : null;

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void queryClient.invalidateQueries({ queryKey: ["items"] });
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [queryClient]);

  const start = useMutation({
    mutationFn: async () => must(await supabase!.rpc("start_order_count", { p_site_id: currentSite!.id })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["order-count"] }),
    onError: (e) => toast(friendlyError(e), "error"),
  });
  const finish = useMutation({
    mutationFn: async () => must(await supabase!.rpc("finish_order_count", { p_count_id: open!.id })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["order-count"] });
      toast("Count finished. Thank you!");
      navigate("/orders");
    },
    onError: (e) => toast(friendlyError(e), "error"),
  });

  if (isPending) return <p className="text-sm text-ink-muted">Loading the weekly order…</p>;
  if (error) return <p className="text-sm text-out">{friendlyError(error)}</p>;

  if (!open) {
    return (
      <div className="max-w-3xl">
        <BackLink to="/orders" label="Orders" />
        <PageHeader title="Weekly count" />
        <Card>
          <p className="leading-relaxed text-ink">There's no count open right now.</p>
          <button type="button" disabled={start.isPending} onClick={() => start.mutate()} className={buttonClasses("primary", "lg", "mt-5")}>
            {start.isPending ? "Starting…" : "Start this week's count"}
          </button>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-4xl">
      <BackLink to="/orders" label="Orders" />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="font-display text-4xl font-semibold leading-[1.1] text-ink">Weekly count</h1>
        <Segmented
          label="How to count"
          value={view}
          onChange={(next) => {
            setView(next);
            try {
              localStorage.setItem(VIEW_KEY, next);
            } catch {
              // Private browsing: it just isn't remembered.
            }
          }}
          options={[
            { value: "walk", label: "One at a time" },
            { value: "list", label: "See the list" },
          ]}
        />
      </div>
      {view === "walk" ? (
        <CountWalk items={items} inv={inv} count={open} isManager={isManager} onFinish={() => finish.mutate()} finishing={finish.isPending} />
      ) : (
        <CountList items={items} inv={inv} open={open} isManager={isManager} onFinish={() => finish.mutate()} finishing={finish.isPending} />
      )}
    </div>
  );
}

/** Everything on one page, by place or by section: handy on an iPad, or for jumping around. */
function CountList(props: {
  items: WeeklyItem[];
  inv: ReturnType<typeof useWeeklyOrder>["inv"];
  open: { started_at: string };
  isManager: boolean;
  onFinish: () => void;
  finishing: boolean;
}) {
  const { items, inv, open, isManager } = props;
  const [groupBy, setGroupBy] = useState<"place" | "section">("place");
  /**
   * "What's left" hides what was already counted when it was tapped. Rows counted
   * after that stay put, so the list never moves under someone's finger.
   */
  const [hidden, setHidden] = useState<Set<string> | null>(null);
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<WeeklyItemTarget | null>(null);
  /** The shelf just counted: the best guess for where the next unplaced item is. */
  const [lastLocationId, setLastLocationId] = useState<string | null>(null);

  const groups = useMemo<Group[]>(() => {
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const byKey = new Map<string, Group & { position: number }>();
    for (const item of items) {
      const haystack = [item.name, ...item.aliases].join(" ").toLowerCase();
      if (!words.every((w) => haystack.includes(w))) continue;
      for (const place of item.places.length ? item.places : [null]) {
        const done = place !== null && countedSince(place.lastCounted, open.started_at);
        const rowKey = `${item.id}:${place?.locationId ?? UNPLACED}`;
        if (hidden?.has(rowKey)) continue;
        const location = place ? inv.locationById.get(place.locationId) : undefined;
        const category = item.categoryId ? inv.categoryById.get(item.categoryId) : undefined;
        let key: string, title: string, parent: string, position: number;
        if (groupBy === "section") {
          key = category?.id ?? "none";
          title = category?.name ?? "No section";
          parent = "";
          position = category ? inv.categories.indexOf(category) : Infinity;
        } else {
          const path = location?.full_path.split(" › ") ?? [];
          key = location?.id ?? UNPLACED;
          title = path.pop() ?? "Not placed yet";
          parent = path.join(" › ");
          // First, so that giving an item its place doesn't push the rest down.
          position = location ? (inv.locationOrder.get(location.id) ?? 0) : -1;
        }
        let group = byKey.get(key);
        if (!group) byKey.set(key, (group = { key, title, parent, rows: [], position }));
        group.rows.push({ key: rowKey, item, place, done });
      }
    }
    const sorted = [...byKey.values()].sort((a, b) => (a.position === b.position ? 0 : a.position - b.position));
    const section = (row: Row) => inv.categories.findIndex((c) => c.id === row.item.categoryId);
    for (const group of sorted) {
      group.rows.sort(
        (a, b) =>
          // Things of the same kind are usually on the same shelf, so list them together until they have a place.
          (group.key === UNPLACED ? section(a) - section(b) : 0) || a.item.name.localeCompare(b.item.name),
      );
    }
    return sorted;
  }, [items, open, filter, hidden, groupBy, inv]);

  function showLeft() {
    const counted = items.flatMap((item) =>
      item.places.filter((p) => countedSince(p.lastCounted, open.started_at)).map((p) => `${item.id}:${p.locationId}`),
    );
    setHidden(new Set(counted));
  }

  const progress = countProgress(items, open.started_at);
  const left = progress.total - progress.done;
  const allDone = progress.total > 0 && left === 0;
  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <>
      {/* Stays in view while walking down the list. */}
      <div className="sticky top-[65px] z-10 -mx-4 mt-4 border-b border-line bg-sand/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:top-0 lg:mx-0 lg:px-0">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink" aria-live="polite">
              <span className="tabular">{progress.done}</span> of <span className="tabular">{progress.total}</span> counted
              {left > 0 && <span className="font-normal text-ink-muted"> · {left} to go</span>}
            </p>
            <div
              role="progressbar"
              aria-label="Counted so far"
              aria-valuenow={percent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-2 h-2 overflow-hidden rounded-full bg-sand-deep"
            >
              <div className="h-full rounded-full bg-lagoon transition-[width] duration-300" style={{ width: `${percent}%` }} />
            </div>
          </div>
          {isManager ? (
            <Link to="/orders/review" className={buttonClasses(allDone ? "primary" : "secondary", "md", "shrink-0")}>
              See the order
            </Link>
          ) : (
            <button type="button" disabled={props.finishing} onClick={props.onFinish} className={buttonClasses(allDone ? "primary" : "secondary", "md", "shrink-0")}>
              Finish
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <label htmlFor="count-filter" className="sr-only">
            Find an item in this count
          </label>
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <input
            id="count-filter"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find an item"
            autoComplete="off"
            className={cn(inputClasses, "h-12 pl-10")}
          />
        </div>
        <Segmented
          label="Which items to show"
          value={hidden ? "left" : "all"}
          onChange={(value) => (value === "left" ? showLeft() : setHidden(null))}
          options={[
            { value: "all", label: "All" },
            { value: "left", label: "What's left" },
          ]}
        />
        <Segmented
          label="Group by"
          value={groupBy}
          onChange={setGroupBy}
          options={[
            { value: "place", label: "By place" },
            { value: "section", label: "By section" },
          ]}
        />
      </div>

      {allDone && (
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl bg-ok-tint px-4 py-4">
          <CircleCheck aria-hidden className="size-6 shrink-0 text-ok" />
          <p className="min-w-0 flex-1 font-medium text-ink">That's everything counted.</p>
          {isManager && (
            <Link to="/orders/review" className={buttonClasses("primary")}>
              See what to order
            </Link>
          )}
        </div>
      )}

      {groups.length === 0 && !(allDone && hidden) && (
        <p className="mt-10 flex items-center justify-center gap-2 text-ink-muted">
          <SearchX aria-hidden className="size-5" />
          {items.length === 0 ? "Nothing is on the weekly order yet." : "Nothing matches."}
        </p>
      )}

      {groups.map((group) => {
        const groupLeft = group.rows.filter((r) => !r.done).length;
        return (
          <section key={group.key} className="mt-7" aria-label={group.title}>
            <div className="mb-2.5 flex items-end justify-between gap-3 px-1">
              <div className="min-w-0">
                {group.parent && <p className="truncate text-sm text-ink-muted">{group.parent}</p>}
                <h2 className="font-display text-2xl font-semibold leading-tight text-ink">{group.title}</h2>
                {group.key === UNPLACED && (
                  <p className="mt-0.5 text-sm text-ink-muted">Count each one and say where it's kept. You only do this once.</p>
                )}
              </div>
              <p className="shrink-0 pb-0.5 text-sm text-ink-muted">
                {groupLeft ? `${groupLeft} left` : <span className="font-medium text-ok">Done</span>}
              </p>
            </div>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
              {group.rows.map((row) => (
                <CountRow
                  key={row.key}
                  row={row}
                  icon={row.item.categoryId ? inv.categoryById.get(row.item.categoryId)?.icon : null}
                  where={groupBy === "place" ? null : row.place ? (inv.locationById.get(row.place.locationId)?.full_path ?? null) : "No place yet"}
                  locations={inv.locations}
                  suggested={lastLocationId ? (inv.locationById.get(lastLocationId) ?? null) : null}
                  isManager={isManager}
                  onCounted={setLastLocationId}
                  onEdit={() => setEditing({ id: row.item.id })}
                />
              ))}
            </ul>
          </section>
        );
      })}

      {isManager && (
        <button type="button" onClick={() => setEditing({ newName: filter.trim() })} className={buttonClasses("secondary", "lg", "mt-8 w-full sm:w-auto")}>
          <Plus aria-hidden className="size-5" />
          Add an item
        </button>
      )}

      <WeeklyItemDialog target={editing} onClose={() => setEditing(null)} startLocationId={lastLocationId} />
    </>
  );
}

/** Saves this long after the last tap of − or +, so quick taps become one count. */
const SAVE_DELAY = 900;
const asText = (n: number) => String(Math.round(n * 100) / 100);

function CountRow(props: {
  row: Row;
  icon?: string | null;
  where: string | null;
  locations: LocationNode[];
  suggested: LocationNode | null;
  isManager: boolean;
  onCounted: (locationId: string) => void;
  onEdit: () => void;
}) {
  const { item, place, done } = props.row;
  const saveCount = useSaveCount();
  /** What's in the box but not saved yet. Null shows the saved count. */
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [choosingPlace, setChoosingPlace] = useState(false);
  /** What was here before this count, so it can still be compared after counting. */
  const lastTime = useRef<number | null>(null);
  if (!done) lastTime.current = place?.quantity ?? null;
  const latest = useRef<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  function edit(next: string | null, saveSoon: boolean) {
    latest.current = next;
    setDraft(next);
    setProblem(null);
    window.clearTimeout(timer.current);
    if (saveSoon) timer.current = window.setTimeout(() => void commitRef.current(), SAVE_DELAY);
  }

  /** For − + and ½: works from the newest number, however fast the taps come. */
  function step(change: (from: number) => number) {
    const typed = latest.current === null ? null : parseQty(latest.current);
    const from = typed !== null && !Number.isNaN(typed) ? typed : (place?.quantity ?? 0);
    // With no place yet, wait for the "Where is it?" button rather than interrupting the counting.
    edit(asText(Math.max(0, change(from))), place !== null);
  }

  async function commit(chosenPlace?: string) {
    window.clearTimeout(timer.current);
    const text = latest.current;
    // One save at a time, so a slow one can't overwrite a newer count.
    if (text === null || inFlight.current !== null) return;
    const value = parseQty(text);
    if (value === null) {
      edit(null, false); // box cleared: back to how it was
      return;
    }
    if (Number.isNaN(value)) {
      setProblem("Enter a number, like 3 or 0.5.");
      return;
    }
    const locationId = chosenPlace ?? place?.locationId;
    if (!locationId) {
      setChoosingPlace(true);
      return;
    }
    inFlight.current = text;
    let saved = false;
    setSaving(true);
    setProblem(null);
    try {
      await saveCount(item.id, locationId, value);
      saved = true;
      props.onCounted(locationId);
      if (latest.current === text) {
        latest.current = null;
        setDraft(null);
      }
    } catch (e) {
      setProblem(friendlyError(e));
    } finally {
      inFlight.current = null;
      setSaving(false);
    }
    // Changed again while that was saving.
    if (saved && latest.current !== null) void commitRef.current(locationId);
  }
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const placed = place !== null;
  const placedRef = useRef(placed);
  placedRef.current = placed;

  // Leaving the page in the moment before a tapped count is saved still saves it.
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (latest.current !== null && placedRef.current) void commitRef.current();
    },
    [],
  );

  const typed = draft === null ? null : parseQty(draft);
  const value = typed !== null && !Number.isNaN(typed) ? typed : null;
  const base = value ?? place?.quantity ?? 0;
  const shown = draft ?? (done && place ? asText(place.quantity) : "");
  const answered = value !== null || (draft === null && done);
  const onHand = item.total - (place?.quantity ?? 0) + (value ?? place?.quantity ?? 0);
  const packs = packsToOrder({ ...item, onHand });

  // Slightly smaller on phones, so everything fits on one line.
  const tapButton =
    "flex size-11 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-ink hover:bg-sand-deep active:bg-sand-deep sm:size-12";
  const answerButton =
    "inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-sm font-medium transition-colors disabled:opacity-60 sm:h-12 sm:px-4";
  const plainAnswer = cn(answerButton, "border border-line bg-white text-ink hover:bg-sand-deep");

  return (
    <li className={cn("px-3 py-3.5 transition-colors sm:px-4", answered && "bg-lagoon-tint/40")}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3 sm:gap-x-4">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
          <ItemPhoto path={item.photoPath} icon={props.icon} className="size-14 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="font-medium leading-snug text-ink">{item.name}</p>
            <p className="mt-0.5 text-sm text-ink-muted">
              {[
                item.description,
                props.where,
                lastTime.current !== null ? `Last\u00a0time\u00a0${formatQty(lastTime.current)}` : null,
                props.isManager && item.restockTo !== null ? `Par\u00a0${formatQty(item.restockTo)}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          {props.isManager && (
            <button type="button" onClick={props.onEdit} aria-label={`Change ${item.name}`} className="flex size-10 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-sand-deep hover:text-ink">
              <Pencil aria-hidden className="size-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5">
          <button type="button" aria-label={`One fewer ${item.name}`} onClick={() => step((n) => n - 1)} className={tapButton}>
            <Minus aria-hidden className="size-5" />
          </button>
          <input
            value={shown}
            onChange={(e) => edit(e.target.value, false)}
            onBlur={() => void commit()}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            aria-label={`How many ${item.name} are there?`}
            placeholder={place ? formatQty(place.quantity) : "0"}
            className={cn(inputClasses, "tabular max-w-14 px-1 text-center text-lg font-semibold placeholder:font-normal sm:h-12 sm:max-w-20 sm:text-xl")}
          />
          <button type="button" aria-label={`One more ${item.name}`} onClick={() => step((n) => n + 1)} className={tapButton}>
            <Plus aria-hidden className="size-5" />
          </button>
          <button
            type="button"
            aria-label={`Half a ${item.unit} of ${item.name}`}
            aria-pressed={answered && base % 1 === 0.5}
            onClick={() => step((n) => (n % 1 === 0.5 ? n - 0.5 : Math.floor(n) + 0.5))}
            className={cn(tapButton, "text-lg font-medium aria-pressed:border-lagoon aria-pressed:bg-lagoon-tint aria-pressed:text-lagoon")}
          >
            ½
          </button>
        </div>

        {/* Always the same height, so nothing below moves when a count is saved. */}
        <div className="relative flex min-h-11 min-w-0 flex-1 items-center justify-end sm:min-h-12 sm:min-w-32 sm:flex-none sm:basis-36">
          {saving && <span className="absolute -bottom-1 right-1 text-xs text-ink-muted">Saving…</span>}
          {!place && value !== null ? (
            <button type="button" disabled={saving} onClick={() => void commit()} className={cn(answerButton, "bg-lagoon text-white hover:bg-lagoon-dark")}>
              <MapPin aria-hidden className="hidden size-4 sm:block" />
              Where is it?
            </button>
          ) : answered ? (
            props.isManager ? (
              <OrderPill packs={packs} unit={item.packUnit} />
            ) : (
              <StockStatusBadge status={getStockStatus(onHand, item.reorderAt)} />
            )
          ) : place && draft === null ? (
            <button
              type="button"
              onClick={() => {
                edit(asText(place.quantity), false);
                void commit();
              }}
              className={plainAnswer}
            >
              <Check aria-hidden className="size-4" />
              Still {formatQty(place.quantity)}
            </button>
          ) : !place && draft === null ? (
            <button
              type="button"
              onClick={() => {
                edit("0", false);
                void commit();
              }}
              className={plainAnswer}
            >
              None left
            </button>
          ) : null}
        </div>
      </div>

      {(problem || item.onOrder > 0) && (
        <p aria-live="polite" className={cn("mt-2 text-sm", problem ? "text-out" : "text-ink-muted")}>
          {problem ? (
            <>
              {problem}{" "}
              <button type="button" onClick={() => void commit()} className="font-medium underline">
                Try again
              </button>
            </>
          ) : (
            `${qtyWithUnit(item.onOrder, item.unit)} already on order`
          )}
        </p>
      )}

      {!place && (
        <Dialog
          open={choosingPlace}
          onClose={() => setChoosingPlace(false)}
          title="Where is it kept?"
          description={
            <>
              {value !== null && `${qtyWithUnit(value, item.unit)} of `}
              {item.name}. The app remembers this for next time.
            </>
          }
        >
          {props.suggested && (
            <button
              type="button"
              onClick={() => {
                setChoosingPlace(false);
                void commit(props.suggested!.id);
              }}
              className={buttonClasses("primary", "lg", "mb-4 h-auto min-h-14 w-full py-3 text-left")}
            >
              <MapPin aria-hidden className="size-5 shrink-0" />
              Same place as the last one: {props.suggested.full_path}
            </button>
          )}
          <LocationPicker
            label={props.suggested ? "Or somewhere else" : "Choose its place"}
            locations={props.locations}
            value={null}
            onChange={(id) => {
              setChoosingPlace(false);
              void commit(id);
            }}
          />
        </Dialog>
      )}
    </li>
  );
}
