import { useDeferredValue, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore, ChevronRight, Package, Plus, Search } from "lucide-react";
import { BackLink } from "./ManageHomePage";
import { ItemPhoto } from "../../components/ItemPhoto";
import { inputClasses } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { buttonClasses, Card, PageHeader, StockStatusBadge } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import { qtyWithUnit } from "../../lib/items";
import { useCategories, useItemList, type ItemListRow } from "../../lib/queries";
import { itemSearcher } from "../../lib/search";
import { getStockStatus } from "../../lib/stock";
import { friendlyError, must, supabase } from "../../lib/supabase";

export function ManageItemsPage() {
  const { currentSite } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const items = useItemList();
  const categories = useCategories();
  const [filter, setFilter] = useState("");
  // Category and status live in the address (?status=low&category=…) so the dashboard can link straight to a list.
  const [params, setParams] = useSearchParams();
  const statusParam = params.get("status");
  const status = STATUS_FILTERS.some((s) => s.value === statusParam) ? (statusParam as StatusFilter) : "";
  const categoryId = params.get("category") ?? "";
  const setParam = (key: string, value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const categoryById = useMemo(() => new Map((categories.data ?? []).map((c) => [c.id, c])), [categories.data]);

  // Same forgiving search as the home screen (typos, nicknames, barcodes), keeping A–Z order.
  const search = useMemo(
    () =>
      itemSearcher(items.data ?? [], (i) => ({
        name: i.name,
        aliases: i.aliases,
        categoryName: i.categoryId ? categoryById.get(i.categoryId)?.name : null,
        codes: [i.barcode, i.sku],
        places: [],
      })),
    [items.data, categoryById],
  );
  const q = useDeferredValue(filter.trim());
  const found = useMemo(() => (q ? new Set(search(q, 100_000).map((m) => m.item.id)) : null), [search, q]);
  const matches = (item: ItemListRow) => {
    if (categoryId === "none" ? item.categoryId !== null : categoryId && item.categoryId !== categoryId) return false;
    if (status && !matchesStatus(item, status)) return false;
    return !found || found.has(item.id);
  };
  const all = items.data ?? [];
  const active = all.filter((i) => !i.isArchived);
  const shown = active.filter(matches);
  const archived = all.filter((i) => i.isArchived && matches(i));

  const restore = useMutation({
    mutationFn: async (item: ItemListRow) => {
      must(await supabase!.from("items").update({ is_archived: false }).eq("id", item.id));
      return item;
    },
    onSuccess: (item) => {
      toast(`${item.name} restored`);
      return queryClient.invalidateQueries({ queryKey: ["items"] });
    },
    onError: (e) => toast(friendlyError(e), "error"),
  });

  return (
    <div>
      <BackLink />
      <PageHeader
        eyebrow="Manage"
        title="Items"
        description={`Everything you keep in stock at ${currentSite?.name ?? "the club"}. Tap an item to see where it's kept and change how many there are.`}
      >
        <Link to="/manage/items/new" className={buttonClasses("primary", "md", "mt-5")}>
          <Plus aria-hidden className="size-4" />
          Add an item
        </Link>
      </PageHeader>

      {active.length > 0 && (
        <div className="mb-4 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <label htmlFor="item-filter" className="sr-only">
              Find an item
            </label>
            <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            <input
              id="item-filter"
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Find an item"
              autoComplete="off"
              className={cn(inputClasses, "pl-10")}
            />
          </div>
          <label htmlFor="item-category" className="sr-only">
            Category
          </label>
          <select
            id="item-category"
            value={categoryId}
            onChange={(e) => setParam("category", e.target.value)}
            className={cn(inputClasses, "sm:w-60")}
          >
            <option value="">All categories</option>
            {(categories.data ?? [])
              .filter((c) => !c.is_archived)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            <option value="none">No category</option>
          </select>
          <label htmlFor="item-status" className="sr-only">
            Status
          </label>
          <select
            id="item-status"
            value={status}
            onChange={(e) => setParam("status", e.target.value)}
            className={cn(inputClasses, "sm:w-48")}
          >
            <option value="">Any status</option>
            {STATUS_FILTERS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {items.isPending ? (
        <p className="text-sm text-ink-muted">Loading items…</p>
      ) : items.isError ? (
        <p className="text-sm text-out">{friendlyError(items.error)}</p>
      ) : active.length === 0 ? (
        <Card className="max-w-xl text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
            <Package aria-hidden className="size-6" strokeWidth={1.75} />
          </span>
          <p className="mt-4 font-medium text-ink">No items yet</p>
          <p className="mt-1 text-sm text-ink-muted">
            Add your first item with a photo and where it's kept. Tip: walk one closet at a time and use “Save and add another”.
          </p>
          <Link to="/manage/items/new" className={buttonClasses("primary", "md", "mt-5")}>
            <Plus aria-hidden className="size-4" />
            Add your first item
          </Link>
        </Card>
      ) : (
        <>
          <p className="mb-3 text-sm text-ink-muted">
            {shown.length === active.length ? `${active.length} items` : `${shown.length} of ${active.length} items`}
          </p>
          {shown.length === 0 ? (
            <p className="text-sm text-ink-muted">
              {status && !filter.trim() && !categoryId
                ? `No items are ${STATUS_FILTERS.find((s) => s.value === status)?.label.toLowerCase()} right now.`
                : "No items match. Try a different word, category or status."}
            </p>
          ) : (
            <Card className="p-0 sm:p-0">
              <ul className="divide-y divide-line">
                {shown.map((item) => (
                  <li key={item.id}>
                    <ItemRow item={item} icon={item.categoryId ? categoryById.get(item.categoryId)?.icon : null} categoryName={item.categoryId ? categoryById.get(item.categoryId)?.name : undefined} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      {archived.length > 0 && (
        <section className="mt-8">
          <h2 className="eyebrow mb-3">Archived</h2>
          <Card className="p-2 sm:p-3">
            <ul className="divide-y divide-line">
              {archived.map((item) => (
                <li key={item.id} className="flex items-center gap-3 px-2 py-2.5">
                  <Link to={`/items/${item.id}`} className="min-w-0 flex-1 truncate text-ink-muted hover:text-ink hover:underline">
                    {item.name}
                  </Link>
                  <button
                    type="button"
                    onClick={() => restore.mutate(item)}
                    disabled={restore.isPending}
                    className={buttonClasses("quiet", "md")}
                  >
                    <ArchiveRestore aria-hidden className="size-4" />
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}

const STATUS_FILTERS = [
  { value: "attention", label: "Low or out" },
  { value: "low", label: "Low" },
  { value: "out", label: "Out of stock" },
  { value: "unplaced", label: "Not placed yet" },
] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number]["value"];

function matchesStatus(item: ItemListRow, status: StatusFilter): boolean {
  if (status === "unplaced") return item.places.length === 0;
  if (item.places.length === 0) return false;
  const s = getStockStatus(item.total, item.reorderAt);
  return status === "attention" ? s !== "ok" : s === status;
}

function ItemRow({ item, icon, categoryName }: { item: ItemListRow; icon?: string | null; categoryName?: string }) {
  const placed = item.places.length > 0;
  return (
    <Link to={`/items/${item.id}`} className="flex items-center gap-3 px-3 py-3 transition-colors hover:bg-sand sm:px-4">
      <ItemPhoto path={item.photoPath} icon={icon} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium leading-snug text-ink">{item.name}</span>
        <span className="block truncate text-sm text-ink-muted">
          {[categoryName, placed ? (item.places.length === 1 ? "1 place" : `${item.places.length} places`) : "Not placed yet"]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      {placed && (
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="tabular text-sm font-medium text-ink">{qtyWithUnit(item.total, item.unit)}</span>
          {getStockStatus(item.total, item.reorderAt) !== "ok" && <StockStatusBadge status={getStockStatus(item.total, item.reorderAt)} />}
        </span>
      )}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-muted" />
    </Link>
  );
}
