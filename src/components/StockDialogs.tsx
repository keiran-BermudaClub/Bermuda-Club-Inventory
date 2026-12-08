import { useId, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Minus, Plus, Search, Trash2 } from "lucide-react";
import { Dialog } from "./Dialog";
import { Field, FormActions, FormError, inputClasses, textareaClasses } from "./forms";
import { ItemPhoto } from "./ItemPhoto";
import { LocationPicker } from "./LocationPicker";
import { useToast } from "./Toast";
import { useAuth } from "../lib/auth";
import { cn } from "../lib/cn";
import { formatQty, parseQty, qtyWithUnit, unitLabel } from "../lib/items";
import type { LocationNode } from "../lib/locations";
import { friendlyError, must, supabase } from "../lib/supabase";

export type StockItem = { id: string; name: string; unit: string };
export type StockPlace = { locationId: string; fullPath: string; quantity: number };

/** After any stock change, refresh everything that shows quantities. */
function useRefreshStock() {
  const queryClient = useQueryClient();
  return (itemId: string) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["item-stock", itemId] }),
      queryClient.invalidateQueries({ queryKey: ["item-history", itemId] }),
      queryClient.invalidateQueries({ queryKey: ["items"] }),
      queryClient.invalidateQueries({ queryKey: ["site-history"] }),
    ]);
}

/* ---------- Number box with − and + buttons (easy on a phone) ---------- */

export function QuantityInput(props: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  const step = (delta: number) => {
    const current = parseQty(props.value);
    const base = current === null || Number.isNaN(current) ? 0 : current;
    props.onChange(formatPlain(Math.max(0, base + delta)));
  };
  const stepButton =
    "flex size-14 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-ink hover:bg-sand-deep active:bg-sand-deep";
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => step(-1)} aria-label="One fewer" className={stepButton}>
        <Minus aria-hidden className="size-5" />
      </button>
      <input
        id={props.id}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        inputMode="decimal"
        autoComplete="off"
        autoFocus={props.autoFocus}
        placeholder="0"
        className={cn(inputClasses, "tabular h-14 min-w-0 flex-1 text-center text-2xl font-medium")}
      />
      <button type="button" onClick={() => step(1)} aria-label="One more" className={stepButton}>
        <Plus aria-hidden className="size-5" />
      </button>
    </div>
  );
}

/** 14 → "14", 2.5 → "2.5" (no thousands separators, so it can be typed back in). */
function formatPlain(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/* ---------- Change the quantity at one location ---------- */

type Mode = "count" | "add" | "take" | "move" | "fix";

const MODES: { value: Mode; label: string; managersOnly?: boolean }[] = [
  { value: "count", label: "Count" },
  { value: "add", label: "Add" },
  { value: "take", label: "Take" },
  { value: "move", label: "Move" },
  { value: "fix", label: "Fix", managersOnly: true },
];

const PROMPTS: Record<Mode, string> = {
  count: "How many are there now?",
  add: "How many are you adding?",
  take: "How many are you taking?",
  move: "How many are you moving?",
  fix: "What should the total be?",
};

export function StockChangeDialog(props: {
  open: boolean;
  onClose: () => void;
  item: StockItem;
  place: StockPlace | null;
  locations: LocationNode[];
  locationsLoading?: boolean;
  /** Show an "Item details" link (when opened from somewhere other than the item's own page). */
  itemLink?: boolean;
}) {
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title={props.item.name}
      description={props.place ? <>At {props.place.fullPath}</> : undefined}
    >
      {props.place && <StockChangeForm key={props.place.locationId} {...props} place={props.place} />}
    </Dialog>
  );
}

function StockChangeForm(props: {
  onClose: () => void;
  item: StockItem;
  place: StockPlace;
  locations: LocationNode[];
  locationsLoading?: boolean;
  itemLink?: boolean;
}) {
  const { item, place } = props;
  const { isManager } = useAuth();
  const toast = useToast();
  const refresh = useRefreshStock();
  const [mode, setMode] = useState<Mode>("count");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [destination, setDestination] = useState<string | null>(null);

  const value = parseQty(amount);
  const valid = value !== null && !Number.isNaN(value);
  const current = place.quantity;
  const after =
    !valid || value === null
      ? null
      : mode === "add"
        ? current + value
        : mode === "take" || mode === "move"
          ? current - value
          : value;

  let problem: string | null = null;
  if (amount.trim() && !valid) problem = "Enter a number, like 3 or 2.5.";
  else if (valid && value === 0 && (mode === "add" || mode === "take" || mode === "move")) problem = "Enter more than zero.";
  else if (after !== null && after < 0) problem = `Only ${qtyWithUnit(current, item.unit)} here. Use Count if that's wrong.`;

  const save = useMutation({
    mutationFn: async () => {
      if (!valid || value === null || problem) throw new Error(problem ?? "Enter a number first.");
      const p_note = note.trim() || undefined;
      if (mode === "move") {
        if (!destination) throw new Error("Choose where they're going.");
        must(
          await supabase!.rpc("move_stock", {
            p_item_id: item.id,
            p_from_location_id: place.locationId,
            p_to_location_id: destination,
            p_quantity: value,
            p_note,
          }),
        );
        const to = props.locations.find((l) => l.id === destination);
        return `Moved ${qtyWithUnit(value, item.unit)} to ${to?.name ?? "the new place"}`;
      }
      const changeType = mode === "fix" ? "correction" : mode;
      must(
        await supabase!.rpc("record_stock_change", {
          p_item_id: item.id,
          p_location_id: place.locationId,
          p_change_type: changeType,
          p_quantity: value,
          p_note,
        }),
      );
      return `${qtyWithUnit(after ?? 0, item.unit)} now at ${place.fullPath.split(" › ").pop()}`;
    },
    onSuccess: async (message) => {
      await refresh(item.id);
      toast(message);
      props.onClose();
    },
  });

  const remove = useMutation({
    mutationFn: async () =>
      must(await supabase!.rpc("remove_item_from_location", { p_item_id: item.id, p_location_id: place.locationId })),
    onSuccess: async () => {
      await refresh(item.id);
      toast(`Removed from ${place.fullPath.split(" › ").pop()}`);
      props.onClose();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  const modes = MODES.filter((m) => !m.managersOnly || isManager);
  const error = save.error ?? remove.error;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm text-ink-muted">
          Right now: <span className="tabular font-semibold text-ink">{qtyWithUnit(current, item.unit)}</span>
        </p>
        {props.itemLink && (
          <Link to={`/items/${item.id}`} onClick={props.onClose} className="text-sm font-medium text-lagoon hover:underline">
            Item details
          </Link>
        )}
      </div>

      <div role="radiogroup" aria-label="What are you doing?" className="grid gap-1 rounded-xl bg-sand-deep p-1" style={{ gridTemplateColumns: `repeat(${modes.length}, minmax(0, 1fr))` }}>
        {modes.map((m) => (
          <label
            key={m.value}
            className={cn(
              "flex h-10 cursor-pointer items-center justify-center rounded-lg text-sm font-medium transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-lagoon",
              mode === m.value ? "bg-white text-ink shadow-sm" : "text-ink-muted hover:text-ink",
            )}
          >
            <input
              type="radio"
              name="stock-mode"
              value={m.value}
              checked={mode === m.value}
              onChange={() => {
                setMode(m.value);
                save.reset();
              }}
              className="sr-only"
            />
            {m.label}
          </label>
        ))}
      </div>

      <Field label={PROMPTS[mode]} htmlFor="stock-amount">
        <QuantityInput id="stock-amount" value={amount} onChange={setAmount} autoFocus />
      </Field>

      <p aria-live="polite" className={cn("-mt-2 min-h-5 text-sm", problem ? "text-out" : "text-ink-muted")}>
        {problem ??
          (after === null
            ? mode === "fix"
              ? "For fixing a typo. It's recorded as a correction, not a count."
              : `Counted in ${unitLabel(item.unit, 2)}.`
            : mode === "move"
              ? `Leaves ${qtyWithUnit(after, item.unit)} here.`
              : after === current
                ? "Same as before. That's fine: it records that it was checked."
                : `${formatQty(current)} → ${qtyWithUnit(after, item.unit)} (${after > current ? "+" : "−"}${formatQty(Math.abs(after - current))})`)}
      </p>

      {mode === "move" && (
        <LocationPicker
          label="Moving to"
          locations={props.locations}
          loading={props.locationsLoading}
          value={destination}
          onChange={setDestination}
          unavailable={new Map([[place.locationId, "It's here now"]])}
        />
      )}

      <Field label="Note" htmlFor="stock-note" optional>
        <textarea
          id="stock-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder={mode === "take" ? "Restocked the men's locker room" : "Anything worth remembering"}
          className={cn(textareaClasses, "min-h-16")}
        />
      </Field>

      <FormError message={error ? friendlyError(error) : null} />
      <FormActions
        onCancel={props.onClose}
        submitLabel={mode === "move" ? "Move" : "Save"}
        busy={save.isPending}
        disabled={!valid || Boolean(problem) || (mode === "move" && !destination)}
      />

      {isManager && current === 0 && (
        <button
          type="button"
          onClick={() => remove.mutate()}
          disabled={remove.isPending}
          className="inline-flex items-center gap-1.5 self-start rounded-lg px-2 py-1 text-sm font-medium text-ink-muted hover:bg-sand-deep hover:text-ink"
        >
          <Trash2 aria-hidden className="size-3.5" />
          {remove.isPending ? "Removing…" : "It's no longer kept here"}
        </button>
      )}
    </form>
  );
}

/* ---------- Put an item in a new location (managers) ---------- */

export function PlaceItemDialog(props: {
  open: boolean;
  onClose: () => void;
  item: StockItem;
  locations: LocationNode[];
  locationsLoading?: boolean;
  /** Where it's already kept (can't be chosen again). */
  alreadyAt: Set<string>;
}) {
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title="Place in a location"
      description={<>Where else is {props.item.name} kept?</>}
    >
      {props.open && <PlaceItemForm {...props} />}
    </Dialog>
  );
}

function PlaceItemForm(props: {
  onClose: () => void;
  item: StockItem;
  locations: LocationNode[];
  locationsLoading?: boolean;
  alreadyAt: Set<string>;
}) {
  const { item } = props;
  const toast = useToast();
  const refresh = useRefreshStock();
  const [locationId, setLocationId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");

  const value = parseQty(amount);
  const problem = Number.isNaN(value) ? "Enter a number, like 3 or 2.5." : null;

  const save = useMutation({
    mutationFn: async () => {
      if (!locationId) throw new Error("Choose a location.");
      if (problem) throw new Error(problem);
      must(
        await supabase!.rpc("record_stock_change", {
          p_item_id: item.id,
          p_location_id: locationId,
          p_change_type: "initial",
          p_quantity: value ?? 0,
        }),
      );
      return props.locations.find((l) => l.id === locationId)?.full_path ?? "the new location";
    },
    onSuccess: async (path) => {
      await refresh(item.id);
      toast(`Placed in ${path}`);
      props.onClose();
    },
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="flex flex-col gap-4"
    >
      <LocationPicker
        label="Location"
        locations={props.locations}
        loading={props.locationsLoading}
        value={locationId}
        onChange={setLocationId}
        unavailable={new Map([...props.alreadyAt].map((id) => [id, "Already here"]))}
      />
      <Field label="How many are there now?" htmlFor="place-amount" hint={problem ?? `Counted in ${unitLabel(item.unit, 2)}. Leave blank for none.`}>
        <QuantityInput id="place-amount" value={amount} onChange={setAmount} />
      </Field>
      <FormError message={save.error ? friendlyError(save.error) : null} />
      <FormActions onCancel={props.onClose} submitLabel="Place it here" busy={save.isPending} disabled={!locationId || Boolean(problem)} />
    </form>
  );
}

/* ---------- Put an existing item in this location (managers, from a location page) ---------- */

export type PickableItem = { id: string; name: string; unit: string; photoPath: string | null; icon?: string | null };

export function PlaceExistingItemDialog(props: {
  open: boolean;
  onClose: () => void;
  location: { id: string; name: string; fullPath: string };
  /** Active items, in name order. */
  items: PickableItem[];
  /** The forgiving search, so typos work here too. */
  search: (query: string) => PickableItem[];
  /** Items already kept here (can't be chosen again). */
  alreadyHere: Set<string>;
}) {
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title="Place an item here"
      description={<>Choose something already in the app that's also kept at {props.location.fullPath}.</>}
    >
      {props.open && <PlaceExistingForm {...props} />}
    </Dialog>
  );
}

function PlaceExistingForm(props: {
  onClose: () => void;
  location: { id: string; name: string; fullPath: string };
  items: PickableItem[];
  search: (query: string) => PickableItem[];
  alreadyHere: Set<string>;
}) {
  const toast = useToast();
  const refresh = useRefreshStock();
  const [itemId, setItemId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const item = props.items.find((i) => i.id === itemId);

  const value = parseQty(amount);
  const problem = Number.isNaN(value) ? "Enter a number, like 3 or 2.5." : null;

  const save = useMutation({
    mutationFn: async () => {
      if (!item) throw new Error("Choose an item.");
      if (problem) throw new Error(problem);
      must(
        await supabase!.rpc("record_stock_change", {
          p_item_id: item.id,
          p_location_id: props.location.id,
          p_change_type: "initial",
          p_quantity: value ?? 0,
        }),
      );
      return item;
    },
    onSuccess: async (placed) => {
      await refresh(placed.id);
      toast(`${placed.name} placed in ${props.location.name}`);
      props.onClose();
    },
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="flex flex-col gap-4"
    >
      <ItemPicker
        label="Item"
        items={props.items}
        search={props.search}
        value={itemId}
        onChange={setItemId}
        unavailable={props.alreadyHere}
      />
      {item && (
        <Field
          label="How many are there now?"
          htmlFor="place-existing-amount"
          hint={problem ?? `Counted in ${unitLabel(item.unit, 2)}. Leave blank for none.`}
        >
          <QuantityInput id="place-existing-amount" value={amount} onChange={setAmount} />
        </Field>
      )}
      <FormError message={save.error ? friendlyError(save.error) : null} />
      <FormActions onCancel={props.onClose} submitLabel="Place it here" busy={save.isPending} disabled={!item || Boolean(problem)} />
    </form>
  );
}

/** Choose one item: type to narrow the list (typos are fine), tap to pick. */
function ItemPicker(props: {
  label: string;
  items: PickableItem[];
  search: (query: string) => PickableItem[];
  value: string | null;
  onChange: (id: string) => void;
  unavailable: Set<string>;
}) {
  const id = useId();
  const [filter, setFilter] = useState("");
  const q = filter.trim();
  const shown = q ? props.search(q) : props.items;
  const selected = props.items.find((i) => i.id === props.value);

  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink">{props.label}</legend>
      {selected && (
        <p className="mb-2 text-sm text-ink-muted">
          Chosen: <span className="font-medium text-ink">{selected.name}</span>
        </p>
      )}
      <div className="overflow-hidden rounded-xl border border-line">
        <div className="relative border-b border-line">
          <label htmlFor={`${id}-filter`} className="sr-only">
            Find an item
          </label>
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <input
            id={`${id}-filter`}
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Type to find an item"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            onKeyDown={(e) => {
              // Enter picks the only match instead of submitting the form.
              if (e.key === "Enter") {
                e.preventDefault();
                const choices = shown.filter((i) => !props.unavailable.has(i.id));
                if (choices.length === 1) props.onChange(choices[0].id);
              }
            }}
            className={cn(inputClasses, "rounded-none border-0 pl-10 focus:ring-0")}
          />
        </div>
        <div role="radiogroup" aria-label={props.label} className="max-h-64 overflow-y-auto overscroll-contain">
          {props.items.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-muted">No items have been added yet.</p>
          ) : shown.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-muted">No item matches “{q}”.</p>
          ) : (
            shown.map((item) => {
              const here = props.unavailable.has(item.id);
              const isSelected = item.id === props.value;
              return (
                <label
                  key={item.id}
                  className={cn(
                    "flex min-h-12 cursor-pointer items-center gap-3 border-b border-line/60 px-3 py-1.5 text-sm last:border-b-0 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-inset has-[input:focus-visible]:ring-lagoon",
                    isSelected ? "bg-lagoon-tint text-ink" : "hover:bg-sand",
                    here && "cursor-not-allowed text-ink-muted hover:bg-transparent",
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-item`}
                    value={item.id}
                    checked={isSelected}
                    disabled={here}
                    onChange={() => props.onChange(item.id)}
                    className="sr-only"
                  />
                  <ItemPhoto path={item.photoPath} icon={item.icon} className={cn("size-9 rounded-lg", here && "opacity-60")} />
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  {here && <span className="shrink-0 text-xs">Already here</span>}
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
