import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore, ArrowDown, ArrowUp, Pencil, Plus } from "lucide-react";
import { BackLink } from "./ManageHomePage";
import { Dialog } from "../../components/Dialog";
import { Field, FormActions, FormError, inputClasses, textareaClasses } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { buttonClasses, Card, PageHeader } from "../../components/ui";
import type { Tables } from "../../lib/database.types";
import { CATEGORY_ICONS, categoryIcon } from "../../lib/categoryIcons";
import { friendlyError, must, supabase } from "../../lib/supabase";

type Category = Tables<"categories">;

const iconButton =
  "flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-sand-deep hover:text-ink disabled:pointer-events-none disabled:opacity-30";

export function ManageCategoriesPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Category | "new" | null>(null);

  const query = useQuery({
    queryKey: ["categories"],
    queryFn: async () => must(await supabase!.from("categories").select("*").order("sort_order").order("name")),
  });

  const active = (query.data ?? []).filter((c) => !c.is_archived);
  const archived = (query.data ?? []).filter((c) => c.is_archived);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["categories"] });

  const reorder = useMutation({
    mutationFn: async ({ id, delta }: { id: string; delta: -1 | 1 }) => {
      const ids = active.map((c) => c.id);
      const i = ids.indexOf(id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      must(await supabase!.rpc("reorder_categories", { p_ids: ids }));
      await refresh();
    },
    onError: (e) => toast(friendlyError(e), "error"),
  });

  const restore = useMutation({
    mutationFn: async (category: Category) => {
      must(await supabase!.from("categories").update({ is_archived: false }).eq("id", category.id));
      return category;
    },
    onSuccess: (category) => {
      toast(`${category.name} restored`);
      return refresh();
    },
    onError: (e) => toast(friendlyError(e), "error"),
  });

  return (
    <div>
      <BackLink />
      <PageHeader
        eyebrow="Manage"
        title="Categories"
        description="How items are grouped on location pages and in reports. The order here is the order people see."
      >
        <button type="button" onClick={() => setEditing("new")} className={buttonClasses("primary", "md", "mt-5")}>
          <Plus aria-hidden className="size-4" />
          Add a category
        </button>
      </PageHeader>

      <Card className="p-2 sm:p-3">
        {query.isPending ? (
          <p className="p-4 text-sm text-ink-muted">Loading categories…</p>
        ) : query.isError ? (
          <p className="p-4 text-sm text-out">{friendlyError(query.error)}</p>
        ) : (
          <ul className="divide-y divide-line">
            {active.map((category, index) => {
              const Icon = categoryIcon(category.icon);
              return (
                <li key={category.id} className="flex items-center gap-3 px-2 py-2.5">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
                    <Icon aria-hidden className="size-5" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-ink">{category.name}</p>
                    {category.description && <p className="truncate text-sm text-ink-muted">{category.description}</p>}
                  </div>
                  <div className="flex shrink-0 items-center">
                    <button
                      type="button"
                      onClick={() => reorder.mutate({ id: category.id, delta: -1 })}
                      disabled={index === 0 || reorder.isPending}
                      aria-label={`Move ${category.name} up`}
                      className={iconButton}
                    >
                      <ArrowUp aria-hidden className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => reorder.mutate({ id: category.id, delta: 1 })}
                      disabled={index === active.length - 1 || reorder.isPending}
                      aria-label={`Move ${category.name} down`}
                      className={iconButton}
                    >
                      <ArrowDown aria-hidden className="size-4" />
                    </button>
                    <button type="button" onClick={() => setEditing(category)} aria-label={`Edit ${category.name}`} className={iconButton}>
                      <Pencil aria-hidden className="size-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {archived.length > 0 && (
        <section className="mt-8">
          <h2 className="eyebrow mb-3">Archived</h2>
          <Card className="p-2 sm:p-3">
            <ul className="divide-y divide-line">
              {archived.map((category) => (
                <li key={category.id} className="flex items-center gap-3 px-2 py-2.5">
                  <p className="min-w-0 flex-1 truncate text-ink-muted">{category.name}</p>
                  <button
                    type="button"
                    onClick={() => restore.mutate(category)}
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

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Add a category" : "Edit category"}
      >
        {editing !== null && (
          <CategoryForm
            category={editing === "new" ? null : editing}
            nextSortOrder={active.reduce((max, c) => Math.max(max, c.sort_order), 0) + 1}
            onCancel={() => setEditing(null)}
            onDone={(message) => {
              setEditing(null);
              toast(message);
              return refresh();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function CategoryForm(props: {
  category: Category | null;
  nextSortOrder: number;
  onCancel: () => void;
  onDone: (message: string) => Promise<unknown>;
}) {
  const { category } = props;
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [icon, setIcon] = useState(category?.icon ?? "package");

  const save = useMutation({
    mutationFn: async () => {
      const values = { name: name.trim(), description: description.trim() || null, icon };
      if (category) must(await supabase!.from("categories").update(values).eq("id", category.id));
      else must(await supabase!.from("categories").insert({ ...values, sort_order: props.nextSortOrder }));
    },
    onSuccess: () => props.onDone(category ? "Saved" : `${name.trim()} added`),
  });

  const archive = useMutation({
    mutationFn: async () => must(await supabase!.from("categories").update({ is_archived: true }).eq("id", category!.id)),
    onSuccess: () => props.onDone(`${category!.name} archived`),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) save.mutate();
  }

  const error = save.error ?? archive.error;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Name" htmlFor="cat-name">
        <input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus={!category} className={inputClasses} />
      </Field>
      <Field label="What goes in it" htmlFor="cat-desc" optional>
        <textarea id="cat-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={textareaClasses} />
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-ink">Icon</legend>
        <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-9">
          {Object.entries(CATEGORY_ICONS).map(([key, Icon]) => (
            <label key={key} className="relative">
              <input
                type="radio"
                name="category-icon"
                value={key}
                checked={icon === key}
                onChange={() => setIcon(key)}
                className="peer sr-only"
              />
              <span className="sr-only">{key.replace(/-/g, " ")}</span>
              <span
                aria-hidden
                className="flex aspect-square cursor-pointer items-center justify-center rounded-lg border border-line text-ink-muted hover:bg-sand peer-checked:border-lagoon peer-checked:bg-lagoon-tint peer-checked:text-lagoon peer-focus-visible:ring-2 peer-focus-visible:ring-lagoon"
              >
                <Icon className="size-5" strokeWidth={1.75} />
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <FormError message={error ? friendlyError(error) : null} />
      <FormActions onCancel={props.onCancel} submitLabel={category ? "Save" : "Add category"} busy={save.isPending} disabled={!name.trim()} />
      {category && (
        <button
          type="button"
          onClick={() => archive.mutate()}
          disabled={archive.isPending}
          className="mt-1 self-start rounded-lg px-2 py-1 text-sm font-medium text-out hover:bg-out-tint"
        >
          {archive.isPending ? "Archiving…" : "Archive this category"}
        </button>
      )}
    </form>
  );
}
