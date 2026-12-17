import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ListX } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import { Field, FormActions, FormError, inputClasses } from "../../components/forms";
import { LocationPicker } from "../../components/LocationPicker";
import { useToast } from "../../components/Toast";
import { buttonClasses } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import type { Tables } from "../../lib/database.types";
import { COMMON_UNITS, parseQty, unitLabel } from "../../lib/items";
import { useCategories, useSiteLocations, useVendors } from "../../lib/queries";
import { friendlyError, must, supabase } from "../../lib/supabase";
import { resolveBuyLink } from "./buyLink";
import { AmazonLinkHint } from "./AmazonLink";

/** What the dialog is open for: an item in the app, or a new one (with a name to start from). */
export type WeeklyItemTarget = { id: string } | { newName: string };

type Loaded = {
  item: Tables<"items"> | null;
  cost: number | null;
  reorderAt: number | null;
  restockTo: number | null;
};

/**
 * The quick way to set up an item for the weekly order: only what the order
 * guide needs. Everything else about the item is kept as it is.
 */
export function WeeklyItemDialog(props: {
  target: WeeklyItemTarget | null;
  onClose: () => void;
  /** Where a new item probably goes (the last shelf counted). */
  startLocationId?: string | null;
}) {
  const { currentSite } = useAuth();
  const siteId = currentSite?.id;
  const id = props.target && "id" in props.target ? props.target.id : null;
  const query = useQuery({
    queryKey: ["item-edit", id, siteId, "weekly"],
    enabled: Boolean(id && siteId),
    staleTime: 0,
    gcTime: 0,
    queryFn: async (): Promise<Loaded> => {
      const [item, cost, settings] = await Promise.all([
        supabase!.from("items").select("*").eq("id", id!).single(),
        supabase!.from("item_costs").select("unit_cost").eq("item_id", id!).maybeSingle(),
        supabase!.from("item_site_settings").select("par_level, restock_to").eq("item_id", id!).eq("site_id", siteId!).maybeSingle(),
      ]);
      const s = must(settings);
      return { item: must(item), cost: must(cost)?.unit_cost ?? null, reorderAt: s?.par_level ?? null, restockTo: s?.restock_to ?? null };
    },
  });

  const isNew = props.target !== null && !id;
  return (
    <Dialog
      open={props.target !== null}
      onClose={props.onClose}
      title={isNew ? "Add to the weekly order" : (query.data?.item?.name ?? "Loading…")}
      description={isNew ? "A new item. You can add a photo and more details later." : undefined}
    >
      {isNew ? (
        <WeeklyItemForm
          loaded={{ item: null, cost: null, reorderAt: null, restockTo: null }}
          startName={props.target && "newName" in props.target ? props.target.newName : ""}
          startLocationId={props.startLocationId ?? null}
          onClose={props.onClose}
        />
      ) : query.isError ? (
        <p className="text-sm text-out">{friendlyError(query.error)}</p>
      ) : query.data ? (
        <WeeklyItemForm key={id} loaded={query.data} startName="" startLocationId={null} onClose={props.onClose} />
      ) : (
        <p className="text-sm text-ink-muted">Loading…</p>
      )}
    </Dialog>
  );
}

const asText = (n: number | null) => (n === null ? "" : String(Number(n)));

function WeeklyItemForm(props: {
  loaded: Loaded;
  startName: string;
  startLocationId: string | null;
  onClose: () => void;
}) {
  const { item } = props.loaded;
  const { currentSite } = useAuth();
  const siteId = currentSite?.id;
  const toast = useToast();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const vendors = useVendors();
  const locations = useSiteLocations();

  const [form, setForm] = useState(() => ({
    name: item?.name ?? props.startName,
    pack: item?.description ?? "",
    unit: item?.unit ?? "pack",
    categoryId: item?.category_id ?? "",
    reorderAt: asText(props.loaded.reorderAt),
    par: asText(props.loaded.restockTo),
    cost: asText(props.loaded.cost),
    url: item?.purchase_url ?? "",
    vendorId: item?.vendor_id ?? "",
    quantity: "",
  }));
  const [locationId, setLocationId] = useState(props.startLocationId);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const text = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  // New items default to the vendor nearly everything comes from.
  const activeVendors = (vendors.data ?? []).filter((v) => !v.is_archived || v.id === form.vendorId);
  const amazon = activeVendors.find((v) => /^amazon/i.test(v.name));
  const vendorId = form.vendorId || (!item && amazon ? amazon.id : "");
  const unit = form.unit.trim() || "each";

  const refresh = () =>
    Promise.all(
      ["items", "item", "item-edit", "item-costs", "item-stock", "item-history", "site-history"].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );

  const number = (input: string, label: string, required: boolean): number | undefined => {
    const value = parseQty(input.replace(/^\s*\$/, ""));
    if (value === null) {
      if (required) throw new Error(`Fill in “${label}”.`);
      return undefined;
    }
    if (Number.isNaN(value)) throw new Error(`“${label}” must be a number, like 3 or 0.5.`);
    return value;
  };

  const save = useMutation({
    mutationFn: async (onOrderGuide: boolean) => {
      const name = form.name.trim();
      if (!name) throw new Error("Give the item a name.");
      const reorderAt = number(form.reorderAt, "Reorder at", onOrderGuide);
      const par = number(form.par, "Par", onOrderGuide);
      if (reorderAt !== undefined && par !== undefined && par < reorderAt) {
        throw new Error("Par can't be less than Reorder at.");
      }
      const cost = number(form.cost, "Price", false);
      const quantity = number(form.quantity, "How many are there now?", false);
      const url = form.url.trim() === (item?.purchase_url ?? "") ? (item?.purchase_url ?? null) : await resolveBuyLink(form.url);
      must(
        await supabase!.rpc("save_item", {
          p_id: item?.id,
          p_site_id: siteId,
          p_name: name,
          p_description: form.pack.trim() || undefined,
          p_unit: unit,
          p_category_id: form.categoryId || undefined,
          p_vendor_id: vendorId || undefined,
          p_purchase_url: url ?? undefined,
          p_unit_cost: cost,
          p_par_level: reorderAt,
          p_restock_to: par,
          p_on_order_guide: onOrderGuide,
          p_first_location_id: !item && locationId ? locationId : undefined,
          p_first_quantity: !item && locationId ? quantity : undefined,
          // Not shown here, so passed through unchanged.
          p_item_type: item?.item_type ?? "consumable",
          p_aliases: item?.aliases ?? [],
          p_order_unit: item?.order_unit ?? undefined,
          p_units_per_order: item?.units_per_order ?? undefined,
          p_vendor_sku: item?.vendor_sku ?? undefined,
          p_retail_price: item?.retail_price ?? undefined,
          p_barcode: item?.barcode ?? undefined,
          p_photo_path: item?.photo_path ?? undefined,
          p_notes: item?.notes ?? undefined,
        }),
      );
      return onOrderGuide ? (item ? `${name} saved` : `${name} added`) : `${name} is off the weekly order`;
    },
    onSuccess: async (message) => {
      await refresh();
      toast(message);
      props.onClose();
    },
  });

  const archive = useMutation({
    mutationFn: async () => must(await supabase!.rpc("retire_item", { p_item_id: item!.id })),
    onSuccess: async () => {
      await refresh();
      toast(`${item!.name} archived`);
      props.onClose();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(true);
  }

  const busy = save.isPending || archive.isPending;
  const error = save.error ?? archive.error;

  if (confirmArchive && item) {
    return (
      <div className="flex flex-col gap-4">
        <p className="leading-relaxed text-ink-muted">
          Archive <span className="font-medium text-ink">{item.name}</span>? It disappears from the weekly order, lists and search, and
          anything left is set to zero. Its history is kept, and you can restore it any time from Manage › Items.
        </p>
        <FormError message={archive.error ? friendlyError(archive.error) : null} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => setConfirmArchive(false)} className={buttonClasses("secondary")}>
            Keep it
          </button>
          <button type="button" disabled={busy} onClick={() => archive.mutate()} className={buttonClasses("danger")}>
            {archive.isPending ? "Archiving…" : "Archive"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field label="Name" htmlFor="weekly-name">
        <input id="weekly-name" value={form.name} onChange={text("name")} maxLength={120} autoComplete="off" className={inputClasses} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Counted in" htmlFor="weekly-unit">
          <input
            id="weekly-unit"
            value={form.unit}
            onChange={text("unit")}
            list="weekly-units"
            maxLength={30}
            autoCapitalize="none"
            autoComplete="off"
            className={inputClasses}
          />
          <datalist id="weekly-units">
            {COMMON_UNITS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </Field>
        <Field label="Pack size" htmlFor="weekly-pack" optional>
          <input id="weekly-pack" value={form.pack} onChange={text("pack")} placeholder="100 cups" autoComplete="off" className={inputClasses} />
        </Field>
        <Field label="Reorder at" htmlFor="weekly-reorder" hint="This many or fewer">
          <input id="weekly-reorder" value={form.reorderAt} onChange={text("reorderAt")} inputMode="decimal" autoComplete="off" placeholder="1" className={cn(inputClasses, "tabular")} />
        </Field>
        <Field label="Par" htmlFor="weekly-par" hint="Fill back up to">
          <input id="weekly-par" value={form.par} onChange={text("par")} inputMode="decimal" autoComplete="off" placeholder="3" className={cn(inputClasses, "tabular")} />
        </Field>
        <Field label={`Price per ${unit}`} htmlFor="weekly-cost" optional>
          <div className="relative">
            <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted">$</span>
            <input id="weekly-cost" value={form.cost} onChange={text("cost")} inputMode="decimal" autoComplete="off" placeholder="0.00" className={cn(inputClasses, "tabular pl-7")} />
          </div>
        </Field>
        <Field label="Section" htmlFor="weekly-category" optional>
          <select id="weekly-category" value={form.categoryId} onChange={text("categoryId")} className={inputClasses}>
            <option value="">None</option>
            {(categories.data ?? [])
              .filter((c) => !c.is_archived || c.id === form.categoryId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </Field>
      </div>
      <Field label="Amazon link" htmlFor="weekly-url" optional hint={<AmazonLinkHint url={form.url} />}>
        <input
          id="weekly-url"
          value={form.url}
          onChange={text("url")}
          inputMode="url"
          autoCapitalize="none"
          autoComplete="off"
          placeholder="Paste the product's link"
          className={inputClasses}
        />
      </Field>
      <Field label="Vendor" htmlFor="weekly-vendor" optional>
        <select id="weekly-vendor" value={vendorId} onChange={text("vendorId")} className={inputClasses}>
          <option value="">No vendor</option>
          {activeVendors.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </Field>

      {!item && (
        <>
          <LocationPicker label="Where it's kept" locations={locations.active} loading={locations.isPending} value={locationId} onChange={setLocationId} />
          {locationId && (
            <Field label="How many are there now?" htmlFor="weekly-quantity" hint={`Counted in ${unitLabel(unit, 2)}. Blank means none.`}>
              <input id="weekly-quantity" value={form.quantity} onChange={text("quantity")} inputMode="decimal" autoComplete="off" placeholder="0" className={cn(inputClasses, "tabular max-w-40")} />
            </Field>
          )}
        </>
      )}

      <FormError message={error ? friendlyError(error) : null} />
      <FormActions onCancel={props.onClose} submitLabel={item ? "Save" : "Add it"} busy={busy} />

      {item && (
        <div className="flex flex-col items-start gap-1 border-t border-line pt-4">
          <Link to={`/manage/items/${item.id}/edit`} className="rounded-lg px-2 py-1.5 text-sm font-medium text-lagoon hover:bg-lagoon-tint">
            Photo, notes and more details
          </Link>
          <button
            type="button"
            disabled={busy}
            onClick={() => save.mutate(false)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-ink-muted hover:bg-sand-deep hover:text-ink"
          >
            <ListX aria-hidden className="size-4" />
            Take it off the weekly order
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmArchive(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-out hover:bg-out-tint"
          >
            <Archive aria-hidden className="size-4" />
            Archive it: we don't stock this any more
          </button>
        </div>
      )}
    </form>
  );
}
