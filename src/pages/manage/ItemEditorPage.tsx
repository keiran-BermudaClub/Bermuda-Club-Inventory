import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Lock } from "lucide-react";
import { BackLink } from "./ManageHomePage";
import { Dialog } from "../../components/Dialog";
import { Field, FormActions, FormError, inputClasses, textareaClasses } from "../../components/forms";
import { LocationPicker } from "../../components/LocationPicker";
import { PhotoField } from "../../components/PhotoField";
import { useToast } from "../../components/Toast";
import { buttonClasses, Card, PageHeader } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import type { Tables } from "../../lib/database.types";
import { COMMON_UNITS, ITEM_TYPES, parseAliases, parseQty, unitLabel, type ItemType } from "../../lib/items";
import { deletePhoto, uploadPhoto } from "../../lib/photos";
import { useCategories, useSiteLocations, useVendors } from "../../lib/queries";
import { friendlyError, must, supabase } from "../../lib/supabase";
import { normaliseWebsite } from "../../lib/urls";

type Item = Tables<"items">;

type FormState = {
  name: string;
  categoryId: string;
  itemType: ItemType;
  unit: string;
  aliases: string;
  description: string;
  locationId: string | null;
  quantity: string;
  reorderAt: string;
  par: string;
  onOrderGuide: boolean;
  vendorId: string;
  purchaseUrl: string;
  vendorSku: string;
  orderUnit: string;
  unitsPerOrder: string;
  unitCost: string;
  retailPrice: string;
  barcode: string;
  notes: string;
};

/** This club's numbers for the item. */
type SiteNumbers = { reorderAt: number | null; par: number | null; onOrderGuide: boolean };
const NO_NUMBERS: SiteNumbers = { reorderAt: null, par: null, onOrderGuide: false };

const numberText = (n: number | null | undefined) => (n == null ? "" : String(n));

function initialState(
  item: Item | null,
  cost: number | null,
  numbers: SiteNumbers,
  locationId: string | null,
  startName = "",
): FormState {
  return {
    name: item?.name ?? startName,
    categoryId: item?.category_id ?? "",
    itemType: item?.item_type ?? "consumable",
    unit: item?.unit ?? "each",
    aliases: item?.aliases.join(", ") ?? "",
    description: item?.description ?? "",
    locationId,
    quantity: "",
    reorderAt: numberText(numbers.reorderAt),
    par: numberText(numbers.par),
    onOrderGuide: numbers.onOrderGuide,
    vendorId: item?.vendor_id ?? "",
    purchaseUrl: item?.purchase_url ?? "",
    vendorSku: item?.vendor_sku ?? "",
    orderUnit: item?.order_unit ?? "",
    unitsPerOrder: numberText(item?.units_per_order),
    unitCost: numberText(cost),
    retailPrice: numberText(item?.retail_price),
    barcode: item?.barcode ?? "",
    notes: item?.notes ?? "",
  };
}

/** Reads an optional number box; throws a friendly message if it isn't a number. */
function optionalNumber(input: string, label: string): number | undefined {
  const value = parseQty(input.replace(/^\s*\$/, ""));
  if (value === null) return undefined;
  if (Number.isNaN(value)) throw new Error(`“${label}” must be a number, like 12 or 4.50.`);
  return value;
}

export function ItemEditorPage() {
  const { id } = useParams();
  const { currentSite } = useAuth();
  const siteId = currentSite?.id;
  const [searchParams] = useSearchParams();

  const query = useQuery({
    queryKey: ["item-edit", id, siteId],
    enabled: Boolean(id && siteId),
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      const item = must(await supabase!.from("items").select("*").eq("id", id!).maybeSingle());
      if (!item) return null;
      const cost = must(await supabase!.from("item_costs").select("unit_cost").eq("item_id", id!).maybeSingle());
      const settings = must(
        await supabase!.from("item_site_settings").select("par_level, restock_to, on_order_guide").eq("item_id", id!).eq("site_id", siteId!).maybeSingle(),
      );
      const numbers: SiteNumbers = {
        reorderAt: settings?.par_level ?? null,
        par: settings?.restock_to ?? null,
        onOrderGuide: settings?.on_order_guide ?? false,
      };
      return { item, cost: cost?.unit_cost ?? null, numbers };
    },
  });

  if (!id) {
    return (
      <ItemForm
        key="new"
        item={null}
        cost={null}
        numbers={NO_NUMBERS}
        startLocationId={searchParams.get("location")}
        startName={searchParams.get("name")?.trim().slice(0, 120) ?? ""}
      />
    );
  }
  if (query.isPending) return <p className="text-sm text-ink-muted">Loading item…</p>;
  if (query.isError) return <p className="text-sm text-out">{friendlyError(query.error)}</p>;
  if (!query.data) {
    return (
      <div>
        <BackLink to="/manage/items" label="Items" />
        <p className="text-ink-muted">That item wasn't found. It may have been removed.</p>
      </div>
    );
  }
  return <ItemForm key={id} item={query.data.item} cost={query.data.cost} numbers={query.data.numbers} startLocationId={null} />;
}

function Section(props: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <h2 className="font-display text-2xl font-semibold text-ink">{props.title}</h2>
      {props.description && <p className="mt-1 text-sm text-ink-muted">{props.description}</p>}
      <div className="mt-5 flex flex-col gap-4">{props.children}</div>
    </Card>
  );
}

function ItemForm(props: {
  item: Item | null;
  cost: number | null;
  numbers: SiteNumbers;
  startLocationId: string | null;
  startName?: string;
}) {
  const { item } = props;
  const isNew = !item;
  const { currentSite, isManager } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const vendors = useVendors(isManager);
  const locations = useSiteLocations();
  const nameRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<FormState>(() => initialState(item, props.cost, props.numbers, props.startLocationId, props.startName));
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const text = (key: keyof FormState) => (e: { target: { value: string } }) => set(key, e.target.value as never);

  const unit = form.unit.trim() || "each";
  const category = (categories.data ?? []).find((c) => c.id === form.categoryId);
  const showRetail = form.itemType === "retail" || Boolean(form.retailPrice || form.barcode);

  const save = useMutation({
    mutationFn: async (mode: "view" | "another") => {
      const name = form.name.trim();
      if (!name) throw new Error("Give the item a name.");
      const quantity = form.locationId ? (optionalNumber(form.quantity, "How many are there now?") ?? 0) : undefined;
      const reorderAt = optionalNumber(form.reorderAt, "Reorder at");
      const par = optionalNumber(form.par, "Par");
      if (form.onOrderGuide && (reorderAt === undefined || par === undefined)) {
        throw new Error("Items on the weekly order need both numbers: Reorder at and Par.");
      }
      if (reorderAt !== undefined && par !== undefined && par < reorderAt) {
        throw new Error("Par can't be less than Reorder at.");
      }
      const unitCost = optionalNumber(form.unitCost, `Cost per ${unit}`);
      const retailPrice = optionalNumber(form.retailPrice, "Retail price");
      const perOrder = optionalNumber(form.unitsPerOrder, "How many in one");
      if (perOrder !== undefined && (!Number.isInteger(perOrder) || perOrder < 1)) {
        throw new Error("“How many in one” must be a whole number, like 48.");
      }
      const purchaseUrl = normaliseWebsite(form.purchaseUrl, "purchase link") ?? undefined;

      const newPath = photoFile ? await uploadPhoto(photoFile, "items") : null;
      const photoPath = newPath ?? (photoRemoved ? null : (item?.photo_path ?? null));

      let saved: Item;
      try {
        saved = must(
          await supabase!.rpc("save_item", {
            p_id: item?.id,
            p_site_id: currentSite?.id,
            p_name: name,
            p_category_id: form.categoryId || undefined,
            p_item_type: form.itemType,
            p_unit: unit,
            p_aliases: parseAliases(form.aliases),
            p_description: form.description.trim() || undefined,
            p_order_unit: form.orderUnit.trim() || undefined,
            p_units_per_order: perOrder,
            p_vendor_id: form.vendorId || undefined,
            p_vendor_sku: form.vendorSku.trim() || undefined,
            p_purchase_url: purchaseUrl,
            p_retail_price: retailPrice,
            p_barcode: form.barcode.trim() || undefined,
            p_photo_path: photoPath ?? undefined,
            p_notes: form.notes.trim() || undefined,
            p_unit_cost: unitCost,
            p_par_level: reorderAt,
            p_restock_to: par,
            p_on_order_guide: form.onOrderGuide,
            p_first_location_id: isNew && form.locationId ? form.locationId : undefined,
            p_first_quantity: isNew ? quantity : undefined,
          }),
        ) as Item;
      } catch (e) {
        if (newPath) await deletePhoto(newPath);
        throw e;
      }
      if (item?.photo_path && item.photo_path !== photoPath) await deletePhoto(item.photo_path);
      return { saved, mode };
    },
    onSuccess: async ({ saved, mode }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["items"] }),
        queryClient.invalidateQueries({ queryKey: ["item", saved.id] }),
        queryClient.invalidateQueries({ queryKey: ["item-stock", saved.id] }),
        queryClient.invalidateQueries({ queryKey: ["item-history", saved.id] }),
        queryClient.invalidateQueries({ queryKey: ["item-costs"] }),
        queryClient.invalidateQueries({ queryKey: ["item-edit", saved.id] }),
        queryClient.invalidateQueries({ queryKey: ["site-history"] }),
        queryClient.invalidateQueries({ queryKey: ["vendors"] }),
      ]);
      if (mode === "another") {
        toast(`${saved.name} added. Ready for the next one.`);
        // Keep what's likely the same for the next item on this shelf.
        setForm((f) => ({
          ...initialState(null, null, NO_NUMBERS, f.locationId),
          categoryId: f.categoryId,
          itemType: f.itemType,
          unit: f.unit,
          vendorId: f.vendorId,
        }));
        setPhotoFile(null);
        setPhotoRemoved(false);
        window.scrollTo({ top: 0, behavior: "smooth" });
        nameRef.current?.focus({ preventScroll: true });
        return;
      }
      toast(isNew ? `${saved.name} added` : "Saved");
      navigate(`/items/${saved.id}`, { replace: true });
    },
  });

  const archive = useMutation({
    mutationFn: async () => must(await supabase!.from("items").update({ is_archived: true }).eq("id", item!.id)),
    onSuccess: async () => {
      setArchiveOpen(false);
      toast(`${item!.name} archived`);
      await queryClient.invalidateQueries({ queryKey: ["items"] });
      navigate("/manage/items", { replace: true });
    },
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    save.mutate(submitter?.value === "another" ? "another" : "view");
  }

  const activeCategories = (categories.data ?? []).filter((c) => !c.is_archived || c.id === form.categoryId);
  const vendorChoices = (vendors.data ?? []).filter((v) => !v.is_archived || v.id === form.vendorId);

  return (
    <div className="max-w-2xl">
      <BackLink to={item ? `/items/${item.id}` : "/manage/items"} label={item ? item.name : "Items"} />
      <PageHeader
        eyebrow={isNew ? "New item" : "Edit item"}
        title={isNew ? "Add an item" : item.name}
        description={isNew ? "Only the name is required. Everything else can be added later." : undefined}
      />

      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <Section title="The basics">
          <PhotoField
            savedPath={item?.photo_path ?? null}
            file={photoFile}
            removed={photoRemoved}
            icon={category?.icon}
            onPick={(file) => {
              setPhotoFile(file);
              setPhotoRemoved(false);
            }}
            onRemove={() => {
              setPhotoFile(null);
              setPhotoRemoved(true);
            }}
          />
          <Field label="Name" htmlFor="item-name">
            <input
              ref={nameRef}
              id="item-name"
              value={form.name}
              onChange={text("name")}
              maxLength={120}
              autoFocus={isNew}
              autoComplete="off"
              placeholder="Toilet paper"
              className={inputClasses}
            />
          </Field>
          <Field label="Category" htmlFor="item-category" optional>
            <select id="item-category" value={form.categoryId} onChange={text("categoryId")} className={inputClasses}>
              <option value="">No category</option>
              {activeCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-ink">Type</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {ITEM_TYPES.map((t) => (
                <label
                  key={t.value}
                  className={cn(
                    "cursor-pointer rounded-xl border px-3.5 py-3 transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-lagoon",
                    form.itemType === t.value ? "border-lagoon bg-lagoon-tint" : "border-line hover:bg-sand",
                  )}
                >
                  <input
                    type="radio"
                    name="item-type"
                    value={t.value}
                    checked={form.itemType === t.value}
                    onChange={() => set("itemType", t.value)}
                    className="sr-only"
                  />
                  <span className="block text-sm font-medium text-ink">{t.label}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-ink-muted">{t.hint}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Counted in" htmlFor="item-unit" hint="One of them: roll, bottle, box, pair… Use “each” if unsure.">
            <input
              id="item-unit"
              value={form.unit}
              onChange={text("unit")}
              list="unit-suggestions"
              maxLength={30}
              autoCapitalize="none"
              autoComplete="off"
              className={inputClasses}
            />
            <datalist id="unit-suggestions">
              {COMMON_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field
            label="Other names"
            htmlFor="item-aliases"
            optional
            hint="Words people might search for instead, separated by commas. Like: TP, loo roll"
          >
            <input id="item-aliases" value={form.aliases} onChange={text("aliases")} autoComplete="off" className={inputClasses} />
          </Field>
          <Field label="Description" htmlFor="item-description" optional>
            <textarea
              id="item-description"
              value={form.description}
              onChange={text("description")}
              rows={2}
              placeholder="Brand, size, scent…"
              className={textareaClasses}
            />
          </Field>
        </Section>

        {isNew && (
          <Section
            title="Where it's kept"
            description="Optional. You can add more places after saving, and leave this blank if it isn't anywhere yet."
          >
            <LocationPicker
              label="Location"
              locations={locations.active}
              loading={locations.isPending}
              value={form.locationId}
              onChange={(locationId) => set("locationId", locationId)}
            />
            {form.locationId && (
              <Field label="How many are there now?" htmlFor="item-quantity" hint={`Counted in ${unitLabel(unit, 2)}. Leave blank for none.`}>
                <input
                  id="item-quantity"
                  value={form.quantity}
                  onChange={text("quantity")}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  className={cn(inputClasses, "tabular max-w-40")}
                />
              </Field>
            )}
          </Section>
        )}

        <Section title="Reordering" description={`For ${currentSite?.name ?? "this club"}, counted in ${unitLabel(unit, 2)}.`}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Reorder at"
              htmlFor="item-reorder-at"
              optional={!form.onOrderGuide}
              hint="Time to reorder at this many or fewer. It also shows as “Low”. 0.5 means half a pack left."
            >
              <input
                id="item-reorder-at"
                value={form.reorderAt}
                onChange={text("reorderAt")}
                inputMode="decimal"
                autoComplete="off"
                placeholder="e.g. 1"
                className={cn(inputClasses, "tabular max-w-40")}
              />
            </Field>
            <Field label="Par" htmlFor="item-par" optional={!form.onOrderGuide} hint="How many you want on the shelf right after restocking.">
              <input
                id="item-par"
                value={form.par}
                onChange={text("par")}
                inputMode="decimal"
                autoComplete="off"
                placeholder="e.g. 3"
                className={cn(inputClasses, "tabular max-w-40")}
              />
            </Field>
          </div>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line px-3.5 py-3 has-[:checked]:border-lagoon has-[:checked]:bg-lagoon-tint">
            <input
              type="checkbox"
              checked={form.onOrderGuide}
              onChange={(e) => set("onOrderGuide", e.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-lagoon"
            />
            <span>
              <span className="block text-sm font-medium text-ink">On the weekly order</span>
              <span className="mt-0.5 block text-sm text-ink-muted">Counted every week in Orders, and suggested when it's time to reorder.</span>
            </span>
          </label>
        </Section>

        <Section
          title="Buying"
          description={
            <span className="inline-flex items-center gap-1.5">
              <Lock aria-hidden className="size-3.5" />
              Only managers and admins see this section.
            </span>
          }
        >
          <Field
            label="Vendor"
            htmlFor="item-vendor"
            optional
            hint={
              vendorChoices.length === 0 ? (
                <>
                  No vendors yet. Add them in{" "}
                  <Link to="/manage/vendors" className="font-medium text-lagoon hover:underline">
                    Manage › Vendors
                  </Link>
                  .
                </>
              ) : undefined
            }
          >
            <select id="item-vendor" value={form.vendorId} onChange={text("vendorId")} className={inputClasses}>
              <option value="">No vendor</option>
              {vendorChoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Link to buy it again" htmlFor="item-url" optional>
            <input
              id="item-url"
              value={form.purchaseUrl}
              onChange={text("purchaseUrl")}
              inputMode="url"
              autoCapitalize="none"
              autoComplete="off"
              placeholder="amazon.com/…"
              className={inputClasses}
            />
          </Field>
          <Field label="Vendor's product code" htmlFor="item-sku" optional hint="Item or SKU number on the vendor's site or invoice.">
            <input id="item-sku" value={form.vendorSku} onChange={text("vendorSku")} autoComplete="off" className={inputClasses} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bought by the" htmlFor="item-order-unit" optional>
              <input
                id="item-order-unit"
                value={form.orderUnit}
                onChange={text("orderUnit")}
                maxLength={30}
                autoCapitalize="none"
                autoComplete="off"
                placeholder="case"
                className={inputClasses}
              />
            </Field>
            <Field
              label={unit === "each" ? "How many in each" : `${unitLabel(unit, 2).replace(/^./, (c) => c.toUpperCase())} in each`}
              htmlFor="item-per-order"
              optional
            >
              <input
                id="item-per-order"
                value={form.unitsPerOrder}
                onChange={text("unitsPerOrder")}
                inputMode="numeric"
                autoComplete="off"
                placeholder="48"
                className={cn(inputClasses, "tabular")}
              />
            </Field>
          </div>
          <Field label={`Cost per ${unit}`} htmlFor="item-cost" optional>
            <div className="relative max-w-40">
              <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted">
                $
              </span>
              <input
                id="item-cost"
                value={form.unitCost}
                onChange={text("unitCost")}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                className={cn(inputClasses, "tabular pl-7")}
              />
            </div>
          </Field>
        </Section>

        {showRetail && (
          <Section title="Retail" description="For merchandise sold to members.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Retail price" htmlFor="item-price" optional>
                <div className="relative">
                  <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted">
                    $
                  </span>
                  <input
                    id="item-price"
                    value={form.retailPrice}
                    onChange={text("retailPrice")}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0.00"
                    className={cn(inputClasses, "tabular pl-7")}
                  />
                </div>
              </Field>
              <Field label="Barcode" htmlFor="item-barcode" optional>
                <input id="item-barcode" value={form.barcode} onChange={text("barcode")} inputMode="numeric" autoComplete="off" className={inputClasses} />
              </Field>
            </div>
          </Section>
        )}

        <Section title="Notes">
          <Field label="Anything else to know" htmlFor="item-notes" optional>
            <textarea
              id="item-notes"
              value={form.notes}
              onChange={text("notes")}
              rows={3}
              placeholder="Where the spare key is, which brand members prefer…"
              className={textareaClasses}
            />
          </Field>
        </Section>

        {/* Stays in view while scrolling, so Save is always one tap away. */}
        <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 -mx-1 flex flex-col gap-2 rounded-2xl border border-line bg-white/95 p-2 shadow-lg backdrop-blur sm:p-3 lg:bottom-6">
          <FormError message={save.error ? friendlyError(save.error) : null} />
          {/* Primary button first in the page, so pressing Enter in a box saves normally. */}
          <div className="flex flex-row-reverse items-center gap-2">
            <button type="submit" value="view" disabled={save.isPending} className={buttonClasses("primary", "md", "flex-1 sm:flex-none")}>
              {save.isPending ? (photoFile ? "Uploading photo…" : "Saving…") : isNew ? "Save item" : "Save changes"}
            </button>
            {isNew && (
              <button type="submit" value="another" disabled={save.isPending} className={buttonClasses("secondary", "md", "flex-1 whitespace-nowrap px-3 sm:flex-none sm:px-4")}>
                <span className="sm:hidden">Save + another</span>
                <span className="hidden sm:inline">Save and add another</span>
              </button>
            )}
            <span className="hidden flex-1 sm:block" />
            <Link to={item ? `/items/${item.id}` : "/manage/items"} className={buttonClasses("quiet", "md", "max-sm:hidden")}>
              Cancel
            </Link>
          </div>
        </div>
      </form>

      {item && (
        <>
          <button
            type="button"
            onClick={() => setArchiveOpen(true)}
            className="mt-6 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-out hover:bg-out-tint"
          >
            <Archive aria-hidden className="size-4" />
            Archive this item
          </button>
          <Dialog open={archiveOpen} onClose={() => setArchiveOpen(false)} title={`Archive ${item.name}?`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                archive.mutate();
              }}
              className="flex flex-col gap-4"
            >
              <p className="text-sm leading-relaxed text-ink-muted">
                It disappears from lists and search, but its history is kept. You can restore it any time from Manage › Items.
                If some are still on hand, set those to zero first.
              </p>
              <FormError message={archive.error ? friendlyError(archive.error) : null} />
              <FormActions onCancel={() => setArchiveOpen(false)} submitLabel="Archive" busyLabel="Archiving…" busy={archive.isPending} danger />
            </form>
          </Dialog>
        </>
      )}
    </div>
  );
}
