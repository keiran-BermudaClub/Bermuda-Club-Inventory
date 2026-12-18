import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowLeft, ArrowRight, Check, CircleCheck, MapPin, Minus, Pencil, Plus, TriangleAlert } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import { inputClasses } from "../../components/forms";
import { ItemPhoto } from "../../components/ItemPhoto";
import { LocationPicker } from "../../components/LocationPicker";
import { buttonClasses, StockStatusBadge } from "../../components/ui";
import { cn } from "../../lib/cn";
import { findStep, itemOf, mergeWalk, nextOpen, PILE, placeOf, splitPath, stepKey, stopOf, walkOrder, type Walk } from "../../lib/countWalk";
import { formatQty, parseQty, qtyWithUnit, unitLabel } from "../../lib/items";
import type { LocationNode } from "../../lib/locations";
import type { useInventory } from "../../lib/queries";
import { getStockStatus } from "../../lib/stock";
import { friendlyError } from "../../lib/supabase";
import { packsToOrder } from "../../lib/weeklyOrder";
import { countedSince, OrderPill, useSaveCount, type WeeklyItem } from "./shared";
import { WeeklyItemDialog, type WeeklyItemTarget } from "./WeeklyItemDialog";

type Inventory = ReturnType<typeof useInventory>;
type Save = { itemId: string; locationId: string; value: number; status: "saving" | "failed"; error?: string; token: number };
type Screen = { kind: "step" } | { kind: "between"; left: string; from: string } | { kind: "end"; from: string | null };
type StopTitle = { eyebrow: string | null; title: string };

/** Items skipped with "Skip for now", remembered on this device until the count is over. */
const SKIPPED_PREFIX = "count-skipped:";

function readSkipped(countId: string): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SKIPPED_PREFIX + countId) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((k): k is string => typeof k === "string") : []);
  } catch {
    return new Set();
  }
}

function storeSkipped(countId: string, skipped: ReadonlySet<string>) {
  try {
    // Skips from earlier counts are no longer needed.
    for (const old of Object.keys(localStorage)) {
      if (old.startsWith(SKIPPED_PREFIX) && old !== SKIPPED_PREFIX + countId) localStorage.removeItem(old);
    }
    if (skipped.size) localStorage.setItem(SKIPPED_PREFIX + countId, JSON.stringify([...skipped]));
    else localStorage.removeItem(SKIPPED_PREFIX + countId);
  } catch {
    // Private browsing: skips just aren't remembered after leaving.
  }
}

/**
 * The weekly count, one item at a time: room by room, closet by closet, in
 * the club's walking order. Items with no closet yet come first; the person
 * counting says where each is kept, once.
 *
 * Counts save in the background, so the next item comes up straight away even
 * on slow Wi-Fi. One that fails to save shows at the top with "Try again".
 */
export function CountWalk(props: {
  items: WeeklyItem[];
  inv: Inventory;
  count: { id: string; started_at: string };
  isManager: boolean;
  onFinish: () => void;
  finishing: boolean;
}) {
  const { items, inv, count, isManager } = props;
  const saveCount = useSaveCount();
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  /* ---------- The walk ---------- */

  const fresh = useMemo(() => {
    const sectionPos = new Map(inv.categories.map((c, i) => [c.id, i]));
    const noSection = inv.categories.length;
    return walkOrder(
      items.flatMap((item) => {
        const section = item.categoryId ? (sectionPos.get(item.categoryId) ?? noSection) : noSection;
        const places = item.places.length ? item.places.map((p) => p.locationId) : [null];
        return places.map((locationId) => ({
          key: stepKey(item.id, locationId),
          name: item.name,
          placePos: locationId === null ? null : (inv.locationOrder.get(locationId) ?? Number.MAX_SAFE_INTEGER),
          sectionPos: section,
        }));
      }),
    );
  }, [items, inv.categories, inv.locationOrder]);

  // Follows changes (someone else counting, an item added) without reshuffling the walk.
  const freshSig = fresh.join("|");
  const [walk, setWalk] = useState<Walk>(() => mergeWalk(null, fresh));
  const [walkSig, setWalkSig] = useState(freshSig);
  if (walkSig !== freshSig) {
    setWalkSig(freshSig);
    setWalk(mergeWalk(walk, fresh));
  }
  const { order } = walk;
  const pile = useMemo(() => new Set(walk.pile), [walk.pile]);

  const stops = useMemo(() => {
    const byStop = new Map<string, string[]>();
    for (const k of order) {
      const stop = stopOf(k, pile);
      const list = byStop.get(stop);
      if (list) list.push(k);
      else byStop.set(stop, [k]);
    }
    return byStop;
  }, [order, pile]);

  /* ---------- What's counted ---------- */

  const [saves, setSaves] = useState<ReadonlyMap<string, Save>>(() => new Map());
  const chains = useRef(new Map<string, Promise<unknown>>());
  const tokens = useRef(0);
  /** Item id → the closet chosen for an item that had none. */
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({});
  /** The closet just counted: the best guess for where the next new item is. */
  const [lastPlace, setLastPlace] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => readSkipped(count.id));
  useEffect(() => storeSkipped(count.id, skipped), [count.id, skipped]);
  /** What each spot had before this count, so "Last time" still shows after counting. */
  const [before] = useState(
    () =>
      new Map(
        items.flatMap((item) =>
          item.places
            .filter((p) => !countedSince(p.lastCounted, count.started_at))
            .map((p) => [stepKey(item.id, p.locationId), p.quantity] as const),
        ),
      ),
  );
  const [jumping, setJumping] = useState(false);
  const [editing, setEditing] = useState<WeeklyItemTarget | null>(null);

  const placeFor = (key: string) => placeOf(key) ?? chosen[itemOf(key)] ?? null;
  const saveFor = (key: string) => {
    const locationId = placeFor(key);
    return locationId ? saves.get(stepKey(itemOf(key), locationId)) : undefined;
  };
  const dataPlace = (key: string) => {
    const locationId = placeOf(key);
    return locationId ? itemById.get(itemOf(key))?.places.find((p) => p.locationId === locationId) : undefined;
  };
  const isCounted = (key: string) => {
    const save = saveFor(key);
    if (save) return save.status === "saving";
    const place = dataPlace(key);
    return Boolean(place && countedSince(place.lastCounted, count.started_at));
  };
  const isOpen = (key: string) => !isCounted(key) && !skipped.has(key);

  /* ---------- Where we are ---------- */

  const [at, setAt] = useState(() => {
    const first = order.findIndex(isOpen);
    return { key: first >= 0 ? order[first] : null, index: Math.max(0, first) };
  });
  const [screen, setScreen] = useState<Screen>(() =>
    order.length > 0 && !order.some(isOpen) ? { kind: "end", from: null } : { kind: "step" },
  );
  const index = findStep(order, at.key, at.index);
  const key: string | undefined = order[index];

  // Each new item, closet or the end appears just under the progress bar, so the buttons stay where the thumb is.
  const stickyRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const stage = screen.kind === "step" ? (key ?? "") : `${screen.kind}:${key ?? ""}`;
  const lastStage = useRef(stage);
  useEffect(() => {
    const el = stageRef.current;
    if (lastStage.current === stage || !el) return;
    lastStage.current = stage;
    // After a closing pop-up has handed focus back (which can scroll the page too).
    const frame = requestAnimationFrame(() => {
      const { top, bottom } = el.getBoundingClientRect();
      const bar = stickyRef.current;
      // Where the progress bar's bottom edge is once it's stuck to the top of the screen.
      const below = bar ? (Number.parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight : 0;
      if (top < below || bottom > window.innerHeight - 80) window.scrollBy({ top: top - below - 12 });
    });
    return () => cancelAnimationFrame(frame);
  }, [stage]);

  const busy = [...saves.values()].some((s) => s.status === "saving");
  useEffect(() => {
    if (!busy) return;
    // Closing the page in the moment before a count is saved would lose it.
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  if (!order.length || key === undefined) {
    return <p className="mt-10 text-center text-ink-muted">Nothing is on the weekly order yet.</p>;
  }

  function goTo(i: number) {
    setAt({ key: order[i], index: i });
    setScreen({ kind: "step" });
  }

  /** On to the next thing still to count, skipping anything already done. */
  function advance(fromKey: string) {
    const from = findStep(order, fromKey, index);
    const next = nextOpen(order, from, (k) => k !== fromKey && isOpen(k));
    if (next < 0) {
      setScreen({ kind: "end", from: fromKey });
      return;
    }
    setAt({ key: order[next], index: next });
    const left = stopOf(order[from], pile);
    setScreen(stopOf(order[next], pile) === left ? { kind: "step" } : { kind: "between", left, from: fromKey });
  }

  function save(itemId: string, locationId: string, value: number) {
    const k = stepKey(itemId, locationId);
    const token = ++tokens.current;
    setLastPlace(locationId);
    setSaves((m) => new Map(m).set(k, { itemId, locationId, value, status: "saving", token }));
    // One save at a time for each spot, so a slow one can't overwrite a newer count.
    const run = (chains.current.get(k) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => saveCount(itemId, locationId, value));
    chains.current.set(k, run);
    run.then(
      () =>
        setSaves((m) => {
          if (m.get(k)?.token !== token) return m;
          const next = new Map(m);
          next.delete(k);
          return next;
        }),
      (e: unknown) =>
        setSaves((m) => {
          const s = m.get(k);
          return s?.token === token ? new Map(m).set(k, { ...s, status: "failed", error: friendlyError(e) }) : m;
        }),
    );
  }

  function stopTitle(stop: string): StopTitle {
    if (stop === PILE) return { eyebrow: "First time only", title: "No closet yet" };
    const location = inv.locationById.get(stop);
    if (!location) return { eyebrow: null, title: "Another spot" };
    const { room, spot } = splitPath(location.full_path);
    return spot ? { eyebrow: room, title: spot } : { eyebrow: null, title: room };
  }
  const roomOf = (stop: string) => (stop === PILE ? PILE : splitPath(inv.locationById.get(stop)?.full_path ?? stop).room);
  const leftIn = (stop: string) => (stops.get(stop) ?? []).filter((k) => !isCounted(k)).length;

  const done = order.filter(isCounted).length;
  const toGo = order.length - done;
  const percent = Math.round((done / order.length) * 100);
  const failed = [...saves.values()].filter((s) => s.status === "failed");

  const stop = stopOf(key, pile);
  const stopKeys = stops.get(stop) ?? [key];
  const item = itemById.get(itemOf(key))!;
  const place = dataPlace(key);
  const save_ = saveFor(key);
  const locationId = placeFor(key);
  const otherPlaces = item.places
    .filter((p) => p.locationId !== locationId)
    .map((p) => inv.locationById.get(p.locationId)?.full_path)
    .filter((path): path is string => Boolean(path));

  return (
    <div className="max-w-2xl">
      {/* Stays in view while walking. */}
      <div ref={stickyRef} className="sticky top-[65px] z-10 -mx-4 mt-4 border-b border-line bg-sand/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:top-0 lg:mx-0 lg:px-0">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink" aria-live="polite">
              <span className="tabular">{done}</span> of <span className="tabular">{order.length}</span> counted
              {toGo > 0 && <span className="font-normal text-ink-muted"> · {toGo} to go</span>}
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
          <button type="button" onClick={() => setJumping(true)} className={buttonClasses("secondary", "md", "shrink-0")}>
            <MapPin aria-hidden className="size-4" />
            Jump to
          </button>
        </div>
      </div>

      {failed.map((s) => (
        <div key={`${s.itemId}:${s.locationId}`} role="alert" className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-out-tint px-4 py-3 text-sm text-ink">
          <TriangleAlert aria-hidden className="size-4 shrink-0 text-out" />
          <p className="min-w-0 flex-1">
            <span className="font-medium">{itemById.get(s.itemId)?.name ?? "A count"}</span> didn't save. {s.error}
          </p>
          <button type="button" onClick={() => save(s.itemId, s.locationId, s.value)} className="font-medium text-lagoon underline">
            Try again
          </button>
        </div>
      ))}

      <div ref={stageRef}>
      {screen.kind === "between" ? (
        <BetweenStops
          left={stopTitle(screen.left)}
          leftIsPile={screen.left === PILE}
          missed={leftIn(screen.left)}
          next={stopTitle(stop)}
          nextLeft={leftIn(stop)}
          newRoom={roomOf(screen.left) !== roomOf(stop)}
          onBack={() => goTo(findStep(order, screen.from, index))}
          onGo={() => setScreen({ kind: "step" })}
        />
      ) : screen.kind === "end" ? (
        <EndOfWalk
          open={order
            .map((k, i) => ({ k, i }))
            .filter(({ k }) => !isCounted(k))
            .map(({ k, i }) => {
              const where = placeFor(k);
              return {
                key: k,
                index: i,
                name: itemById.get(itemOf(k))?.name ?? "",
                where: where ? (inv.locationById.get(where)?.full_path ?? null) : "No closet yet",
                skipped: skipped.has(k),
              };
            })}
          isManager={isManager}
          finishing={props.finishing}
          onFinish={props.onFinish}
          onGoTo={goTo}
          onBack={screen.from ? () => goTo(findStep(order, screen.from, index)) : null}
        />
      ) : (
        <WalkStep
          key={key}
          item={item}
          icon={item.categoryId ? inv.categoryById.get(item.categoryId)?.icon : null}
          where={stopTitle(stop)}
          firstTime={stop === PILE}
          position={stopKeys.indexOf(key) + 1}
          stopSize={stopKeys.length}
          location={locationId ? (inv.locationById.get(locationId) ?? null) : null}
          placeQuantity={place?.quantity ?? 0}
          lastTime={before.get(key) ?? (place && !isCounted(key) ? place.quantity : null)}
          counted={isCounted(key)}
          savedValue={save_ ? save_.value : (place?.quantity ?? null)}
          otherPlaces={otherPlaces}
          locations={inv.locations}
          suggested={lastPlace ? (inv.locationById.get(lastPlace) ?? null) : null}
          isManager={isManager}
          canGoBack={index > 0}
          onBack={() => goTo(index - 1)}
          onSkip={() => {
            setSkipped((s) => new Set(s).add(key));
            advance(key);
          }}
          onAdvance={() => advance(key)}
          onChoosePlace={(id) => setChosen((c) => ({ ...c, [item.id]: id }))}
          onSave={(value, at, andNext) => {
            save(item.id, at, value);
            if (skipped.has(key)) {
              setSkipped((s) => {
                const next = new Set(s);
                next.delete(key);
                return next;
              });
            }
            if (andNext) advance(key);
          }}
          onEdit={() => setEditing({ id: item.id })}
        />
      )}
      </div>

      <Dialog open={jumping} onClose={() => setJumping(false)} title="Jump to" description="Go straight to a room or closet, for example to split the walk with someone.">
        <ul className="-mx-2 divide-y divide-line">
          {[...stops.keys()].map((s) => {
            const title = stopTitle(s);
            const left = leftIn(s);
            return (
              <li key={s} className="py-1">
                <button
                  type="button"
                  onClick={() => {
                    const keys = stops.get(s) ?? [];
                    goTo(order.indexOf(keys.find((k) => !isCounted(k)) ?? keys[0]));
                    setJumping(false);
                  }}
                  className={cn(
                    "flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-sand",
                    s === stop && screen.kind === "step" && "bg-lagoon-tint",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    {title.eyebrow && <span className="eyebrow block">{title.eyebrow}</span>}
                    <span className="block font-medium text-ink">{title.title}</span>
                  </span>
                  {left ? (
                    <span className="shrink-0 text-sm text-ink-muted">{left} left</span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-ok">
                      <Check aria-hidden className="size-4" />
                      Done
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </Dialog>

      <WeeklyItemDialog target={editing} onClose={() => setEditing(null)} startLocationId={lastPlace} />
    </div>
  );
}

/* ---------- One item ---------- */

/** The square Back button. */
const squareButton =
  "inline-flex size-14 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-ink transition-colors hover:bg-sand-deep disabled:pointer-events-none disabled:opacity-50";

const asText = (n: number) => String(Math.round(n * 100) / 100);

function WalkStep(props: {
  item: WeeklyItem;
  icon?: string | null;
  where: StopTitle;
  /** In the "No closet yet" stop. */
  firstTime: boolean;
  position: number;
  stopSize: number;
  /** Its closet: where it's recorded, or the one just chosen. */
  location: LocationNode | null;
  /** What's recorded at this spot now. */
  placeQuantity: number;
  /** What was here before this count. */
  lastTime: number | null;
  counted: boolean;
  savedValue: number | null;
  otherPlaces: string[];
  locations: LocationNode[];
  suggested: LocationNode | null;
  isManager: boolean;
  canGoBack: boolean;
  onBack: () => void;
  onSkip: () => void;
  onAdvance: () => void;
  onChoosePlace: (locationId: string) => void;
  onSave: (value: number, locationId: string, andNext: boolean) => void;
  onEdit: () => void;
}) {
  const { item, counted, savedValue } = props;
  /** What's in the box but not saved yet. Null shows the saved count. */
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  /** A count waiting for its closet to be chosen. */
  const [waiting, setWaiting] = useState<number | null>(null);

  const typed = draft === null ? null : parseQty(draft);
  const value = typed !== null && !Number.isNaN(typed) ? typed : null;
  const shown = draft ?? (counted && savedValue !== null ? asText(savedValue) : "");
  const answer = value ?? (counted ? savedValue : null);
  const onHand = props.item.total - props.placeQuantity + (answer ?? props.placeQuantity);
  const packs = packsToOrder({ ...item, onHand });

  // Going Back or jumping away still keeps a number that was typed in.
  const keep = useRef<() => void>(() => undefined);
  keep.current = () => {
    if (value !== null && props.location && !(counted && value === savedValue)) props.onSave(value, props.location.id, false);
  };
  useEffect(() => () => keep.current(), []);

  function edit(next: string | null) {
    setDraft(next);
    setProblem(null);
  }

  /** For − + and ½: from what's typed, else the saved count, else last time. */
  function step(change: (from: number) => number) {
    const from = value ?? (counted ? savedValue : null) ?? props.lastTime ?? 0;
    edit(asText(Math.max(0, change(from))));
  }

  function commit(count: number) {
    if (!props.location) {
      setWaiting(count);
      setChoosing(true);
      return;
    }
    keep.current = () => undefined;
    props.onSave(count, props.location.id, true);
  }

  function next() {
    if (typed !== null && Number.isNaN(typed)) {
      setProblem("Enter a number, like 3 or 0.5.");
      return;
    }
    if (value === null || (counted && value === savedValue)) {
      if (counted) {
        keep.current = () => undefined;
        props.onAdvance();
      }
      return;
    }
    commit(value);
  }

  function choose(locationId: string) {
    setChoosing(false);
    props.onChoosePlace(locationId);
    if (waiting !== null) {
      keep.current = () => undefined;
      props.onSave(waiting, locationId, true);
    }
  }

  const tapButton =
    "flex size-14 shrink-0 items-center justify-center rounded-2xl border border-line bg-white text-ink hover:bg-sand-deep active:bg-sand-deep";
  const canNext = value !== null || counted;

  return (
    <div className="mt-5">
      {props.where.eyebrow && <p className="eyebrow">{props.where.eyebrow}</p>}
      <div className="flex items-end justify-between gap-3">
        <h2 className="min-w-0 font-display lining-nums text-2xl font-semibold leading-tight text-ink sm:text-3xl">{props.where.title}</h2>
        <p className="shrink-0 pb-1 text-sm text-ink-muted">
          <span className="tabular">{props.position}</span> of <span className="tabular">{props.stopSize}</span>
          {props.firstTime ? "" : " here"}
        </p>
      </div>
      {props.firstTime && <p className="mt-0.5 text-sm text-ink-muted">Count it, then say where it's kept. Only needed once.</p>}

      <section aria-label={item.name} className="mt-4 rounded-2xl border border-line bg-white p-4 sm:p-6">
        <div className="flex items-start gap-4">
          <ItemPhoto path={item.photoPath} icon={props.icon} className="size-20 rounded-2xl sm:size-32" />
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold leading-snug text-ink sm:text-2xl">{item.name}</h3>
            {item.description && <p className="mt-1 text-sm text-ink-muted">{item.description}</p>}
            <p className="mt-1 text-sm text-ink-muted">
              {[
                props.lastTime !== null ? `Last time ${formatQty(props.lastTime)}` : null,
                props.isManager && item.restockTo !== null ? `Par ${formatQty(item.restockTo)}` : null,
                item.unit && item.unit !== "each" ? `Count ${unitLabel(item.unit, 2)}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {props.otherPlaces.length > 0 && (
              <p className="mt-1 text-sm text-ink-muted">Also kept in {props.otherPlaces.join(", ")} (counted there separately)</p>
            )}
          </div>
          {props.isManager && (
            <button type="button" onClick={props.onEdit} aria-label={`Change ${item.name}`} className="-mr-1 -mt-1 flex size-10 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-sand-deep hover:text-ink">
              <Pencil aria-hidden className="size-4" />
            </button>
          )}
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 sm:gap-3">
          <button type="button" aria-label={`One fewer ${item.name}`} onClick={() => step((n) => n - 1)} className={tapButton}>
            <Minus aria-hidden className="size-6" />
          </button>
          <input
            value={shown}
            onChange={(e) => edit(e.target.value)}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                next();
              }
            }}
            inputMode="decimal"
            enterKeyHint="next"
            autoComplete="off"
            aria-label={`How many ${item.name} are there?`}
            placeholder={props.lastTime !== null ? formatQty(props.lastTime) : "0"}
            className={cn(inputClasses, "tabular h-14 w-24 max-w-24 px-1 text-center text-3xl font-semibold placeholder:font-normal placeholder:text-ink-muted/50")}
          />
          <button type="button" aria-label={`One more ${item.name}`} onClick={() => step((n) => n + 1)} className={tapButton}>
            <Plus aria-hidden className="size-6" />
          </button>
          <button
            type="button"
            aria-label={`Half a ${item.unit} of ${item.name}`}
            aria-pressed={answer !== null && answer % 1 === 0.5}
            onClick={() => step((n) => (n % 1 === 0.5 ? n - 0.5 : Math.floor(n) + 0.5))}
            className={cn(tapButton, "text-xl font-medium aria-pressed:border-lagoon aria-pressed:bg-lagoon-tint aria-pressed:text-lagoon")}
          >
            ½
          </button>
        </div>

        {/* Always the same height, so the buttons below don't move. */}
        <div className="mt-4 flex min-h-11 flex-wrap items-center justify-center gap-2">
          {draft === null && !counted ? (
            <>
              {props.lastTime !== null && (
                <button type="button" onClick={() => commit(props.lastTime!)} className={buttonClasses("secondary", "md")}>
                  <Check aria-hidden className="size-4" />
                  Still {formatQty(props.lastTime)}
                </button>
              )}
              <button type="button" onClick={() => commit(0)} className={buttonClasses("secondary", "md")}>
                None left
              </button>
            </>
          ) : answer !== null ? (
            <>
              {counted && draft === null && (
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-ok">
                  <CircleCheck aria-hidden className="size-4" />
                  Counted
                </span>
              )}
              {props.isManager ? <OrderPill packs={packs} unit={item.packUnit} /> : <StockStatusBadge status={getStockStatus(onHand, item.reorderAt)} />}
            </>
          ) : null}
        </div>

        {props.firstTime && (
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-sand px-4 py-3 text-sm">
            <MapPin aria-hidden className="size-4 shrink-0 text-lagoon" />
            {props.location ? (
              <p className="min-w-0 flex-1 text-ink">
                Kept in <span className="font-medium">{props.location.full_path}</span>
              </p>
            ) : (
              <p className="min-w-0 flex-1 text-ink-muted">Where is it kept?</p>
            )}
            {!counted && (
              <button type="button" onClick={() => setChoosing(true)} className="font-medium text-lagoon underline">
                {props.location ? "Change" : "Choose"}
              </button>
            )}
          </div>
        )}

        {(problem || item.onOrder > 0) && (
          <p aria-live="polite" className={cn("mt-3 text-center text-sm", problem ? "text-out" : "text-ink-muted")}>
            {problem ?? `${qtyWithUnit(item.onOrder, item.unit)} already on order`}
          </p>
        )}
      </section>

      <div className="mt-4 flex items-center gap-2">
        <button type="button" onClick={props.onBack} disabled={!props.canGoBack} aria-label="Back to the last item" className={squareButton}>
          <ArrowLeft aria-hidden className="size-5" />
        </button>
        {!counted && (
          <button type="button" onClick={props.onSkip} className={buttonClasses("quiet", "lg", "whitespace-nowrap")}>
            Skip for now
          </button>
        )}
        <button type="button" onClick={next} disabled={!canNext && !(typed !== null && Number.isNaN(typed))} className={buttonClasses("primary", "lg", "ml-auto min-w-32 flex-1 sm:flex-none")}>
          Next
          <ArrowRight aria-hidden className="size-5" />
        </button>
      </div>

      <Dialog
        open={choosing}
        onClose={() => {
          setChoosing(false);
          setWaiting(null);
        }}
        title="Where is it kept?"
        description={
          <>
            {waiting !== null && `${qtyWithUnit(waiting, item.unit)} of `}
            {item.name}. The app remembers this for next week.
          </>
        }
      >
        {props.suggested && props.suggested.id !== props.location?.id && (
          <button
            type="button"
            onClick={() => choose(props.suggested!.id)}
            className={buttonClasses("primary", "lg", "mb-4 h-auto min-h-14 w-full justify-start py-3 text-left")}
          >
            <MapPin aria-hidden className="size-5 shrink-0" />
            Same place as the last one: {props.suggested.full_path}
          </button>
        )}
        <LocationPicker
          label={props.suggested ? "Or somewhere else" : "Choose its place"}
          locations={props.locations}
          value={props.location?.id ?? null}
          onChange={choose}
        />
      </Dialog>
    </div>
  );
}

/* ---------- Between closets ---------- */

function BetweenStops(props: {
  left: StopTitle;
  leftIsPile: boolean;
  missed: number;
  next: StopTitle;
  nextLeft: number;
  newRoom: boolean;
  onBack: () => void;
  onGo: () => void;
}) {
  return (
    <div className="mt-6 rounded-2xl border border-line bg-white p-6 text-center sm:p-8">
      {props.missed ? (
        <TriangleAlert aria-hidden className="mx-auto size-10 text-low-icon" strokeWidth={1.75} />
      ) : (
        <CircleCheck aria-hidden className="mx-auto size-10 text-ok" strokeWidth={1.75} />
      )}
      <h2 className="mt-3 font-display lining-nums text-3xl font-semibold leading-tight text-ink">
        {props.missed
          ? `${props.left.title}: ${props.missed} not counted`
          : props.leftIsPile
            ? "Every new item has a closet now"
            : `${props.left.title} is done`}
      </h2>
      {props.missed > 0 && <p className="mt-1 text-sm text-ink-muted">Skipped items come back at the end.</p>}

      <div className="mx-auto mt-6 max-w-sm rounded-xl bg-sand px-4 py-4">
        <p className="eyebrow">{props.newRoom ? "Next room" : "Next"}</p>
        <p className="mt-1 font-display lining-nums text-2xl font-semibold leading-tight text-ink">
          {props.next.eyebrow && <span className="text-ink-muted">{props.next.eyebrow} › </span>}
          {props.next.title}
        </p>
        <p className="mt-0.5 text-sm text-ink-muted">
          {props.nextLeft} {props.nextLeft === 1 ? "item" : "items"} to count
        </p>
      </div>

      <div className="mt-6 flex items-center justify-center gap-2">
        <button type="button" onClick={props.onBack} aria-label="Back to the last item" className={squareButton}>
          <ArrowLeft aria-hidden className="size-5" />
        </button>
        <button type="button" onClick={props.onGo} autoFocus className={buttonClasses("primary", "lg", "min-w-48")}>
          I'm there
          <ArrowRight aria-hidden className="size-5" />
        </button>
      </div>
    </div>
  );
}

/* ---------- The end ---------- */

function EndOfWalk(props: {
  open: { key: string; index: number; name: string; where: string | null; skipped: boolean }[];
  isManager: boolean;
  finishing: boolean;
  onFinish: () => void;
  onGoTo: (index: number) => void;
  onBack: (() => void) | null;
}) {
  const allDone = props.open.length === 0;
  const back = props.onBack && (
    <button type="button" onClick={props.onBack} aria-label="Back to the last item" className={squareButton}>
      <ArrowLeft aria-hidden className="size-5" />
    </button>
  );
  const finish = props.isManager ? (
    <Link to="/orders/review" className={buttonClasses(allDone ? "primary" : "secondary", "lg")}>
      See what to order
      {allDone && <ArrowRight aria-hidden className="size-5" />}
    </Link>
  ) : (
    <button type="button" disabled={props.finishing} onClick={props.onFinish} className={buttonClasses(allDone ? "primary" : "secondary", "lg")}>
      {props.finishing ? "Finishing…" : allDone ? "Finish" : "Finish anyway"}
    </button>
  );

  if (allDone) {
    return (
      <div className="mt-6 rounded-2xl border border-line bg-white p-6 text-center sm:p-8">
        <CircleCheck aria-hidden className="mx-auto size-12 text-ok" strokeWidth={1.75} />
        <h2 className="mt-3 font-display lining-nums text-3xl font-semibold leading-tight text-ink">That's everything counted</h2>
        <p className="mt-1 text-ink-muted">Thank you!</p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {back}
          {finish}
        </div>
      </div>
    );
  }

  // Skipped ones last: they were probably skipped for a reason.
  const first = props.open.find((o) => !o.skipped) ?? props.open[0];
  return (
    <div className="mt-6 rounded-2xl border border-line bg-white p-6 sm:p-8">
      <h2 className="font-display lining-nums text-3xl font-semibold leading-tight text-ink">
        {props.open.length} still to count
      </h2>
      <p className="mt-1 text-sm text-ink-muted">Skipped items, and anything not counted yet.</p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {back}
        <button type="button" onClick={() => props.onGoTo(first.index)} className={buttonClasses("primary", "lg", "flex-1 sm:flex-none")}>
          Count what's left
          <ArrowRight aria-hidden className="size-5" />
        </button>
        {finish}
      </div>
      <ul className="mt-6 divide-y divide-line rounded-xl border border-line">
        {props.open.map((o) => (
          <li key={o.key} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink">{o.name}</p>
              <p className="text-sm text-ink-muted">{[o.where, o.skipped ? "Skipped" : null].filter(Boolean).join(" · ")}</p>
            </div>
            <button type="button" onClick={() => props.onGoTo(o.index)} className={buttonClasses("secondary", "md", "shrink-0")}>
              Count it
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
