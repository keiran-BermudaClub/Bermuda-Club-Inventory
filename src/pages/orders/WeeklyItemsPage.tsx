import { useMemo, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import { Field, inputClasses } from "../../components/forms";
import { ItemPhoto } from "../../components/ItemPhoto";
import { buttonClasses, PageHeader } from "../../components/ui";
import { formatQty, qtyWithUnit } from "../../lib/items";
import type { ItemListRow } from "../../lib/queries";
import { friendlyError } from "../../lib/supabase";
import { BackLink } from "../manage/ManageHomePage";
import { money, shortDate, useWeeklyOrder, type WeeklyItem } from "./shared";
import { WeeklyItemDialog, type WeeklyItemTarget } from "./WeeklyItemDialog";

/** The order guide itself: every item counted each week, with its numbers. */
export function WeeklyItemsPage() {
  const { items, inv, isPending, error } = useWeeklyOrder();
  const [editing, setEditing] = useState<WeeklyItemTarget | null>(null);
  const [adding, setAdding] = useState(false);

  const sections = useMemo(() => {
    const bySection = new Map<string, WeeklyItem[]>();
    for (const item of items) {
      const key = item.categoryId ?? "";
      bySection.set(key, [...(bySection.get(key) ?? []), item]);
    }
    return [...bySection]
      .map(([id, list]) => ({
        id,
        name: inv.categoryById.get(id)?.name ?? "No section",
        position: id ? inv.categories.findIndex((c) => c.id === id) : Infinity,
        list: [...list].sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .sort((a, b) => (a.position === b.position ? 0 : a.position - b.position));
  }, [items, inv.categories, inv.categoryById]);

  if (isPending) return <p className="text-sm text-ink-muted">Loading the weekly order…</p>;
  if (error) return <p className="text-sm text-out">{friendlyError(error)}</p>;

  return (
    <div className="max-w-4xl">
      <BackLink to="/orders" label="Orders" />
      <PageHeader title="Items on the weekly order" description="Tap an item to change its numbers, take it off, or archive it.">
        <button type="button" onClick={() => setAdding(true)} className={buttonClasses("primary", "md", "mt-5")}>
          <Plus aria-hidden className="size-4" />
          Add an item
        </button>
      </PageHeader>

      {items.length === 0 && <p className="text-ink-muted">Nothing here yet. Add the first item to count each week.</p>}

      {sections.map((section) => (
        <section key={section.id} className="mb-8">
          <h2 className="mb-2.5 px-1 font-display text-2xl font-semibold text-ink">{section.name}</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {section.list.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => setEditing({ id: item.id })} className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-sand sm:px-4">
                  <ItemPhoto path={item.photoPath} icon={inv.categoryById.get(section.id)?.icon} className="size-12 rounded-xl" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium leading-snug text-ink">{item.name}</span>
                    <span className="mt-0.5 block text-sm text-ink-muted">
                      {[
                        item.description,
                        item.packPrice === null ? "no price" : money(item.packPrice),
                        item.lastOrdered ? `last ordered ${shortDate(item.lastOrdered)}` : null,
                        item.usually,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-sm leading-snug text-ink-muted">
                    <span className="block">
                      Par <span className="tabular font-semibold text-ink">{item.restockTo === null ? "–" : formatQty(item.restockTo)}</span>
                    </span>
                    <span className="block">
                      Reorder at <span className="tabular font-semibold text-ink">{item.reorderAt === null ? "–" : formatQty(item.reorderAt)}</span>
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-muted" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <AddDialog
        open={adding}
        others={inv.items.filter((i) => !i.onOrderGuide)}
        search={inv.searchItems}
        onClose={() => setAdding(false)}
        onPick={(target) => {
          setAdding(false);
          setEditing(target);
        }}
      />
      <WeeklyItemDialog target={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

/** Type a name: pick it if it's already in the app, otherwise add it as new. */
function AddDialog(props: {
  open: boolean;
  others: ItemListRow[];
  search: (query: string) => { item: ItemListRow }[];
  onClose: () => void;
  onPick: (target: WeeklyItemTarget) => void;
}) {
  return (
    <Dialog open={props.open} onClose={props.onClose} title="Add an item" description="Something to count and reorder every week.">
      {props.open && <AddForm {...props} />}
    </Dialog>
  );
}

function AddForm(props: {
  others: ItemListRow[];
  search: (query: string) => { item: ItemListRow }[];
  onPick: (target: WeeklyItemTarget) => void;
}) {
  const [name, setName] = useState("");
  const query = name.trim();
  const matches = query ? props.search(query).map((m) => m.item).filter((i) => !i.onOrderGuide).slice(0, 6) : [];
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (query) props.onPick({ newName: query });
      }}
      className="flex flex-col gap-4"
    >
      <Field label="What is it?" htmlFor="add-weekly-name">
        <input id="add-weekly-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus autoComplete="off" placeholder="Sparkling water" className={inputClasses} />
      </Field>
      {matches.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-medium text-ink">Already in the app</p>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {matches.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => props.onPick({ id: item.id })} className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left hover:bg-sand">
                  <span className="min-w-0 font-medium text-ink">{item.name}</span>
                  <span className="shrink-0 text-sm text-ink-muted">{qtyWithUnit(item.total, item.unit)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button type="submit" disabled={!query} className={buttonClasses("primary", "lg", "h-auto min-h-14 py-3")}>
        <Plus aria-hidden className="size-5 shrink-0" />
        {query ? `Add “${query}” as a new item` : "Type a name first"}
      </button>
    </form>
  );
}
