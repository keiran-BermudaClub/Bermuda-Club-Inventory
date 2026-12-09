import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Copy,
  FileUp,
  FolderInput,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  type LucideIcon,
} from "lucide-react";
import { BackLink } from "./ManageHomePage";
import { Dialog } from "../../components/Dialog";
import { Field, FormActions, FormError, inputClasses, textareaClasses } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { buttonClasses, Card, LocationPath, PageHeader } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import {
  buildTree,
  flatten,
  insideLabel,
  LOCATION_COLUMNS,
  MAX_LOCATION_DEPTH,
  moveTargets,
  subtree,
  suggestCopyName,
  withoutArchived,
  type LocationNode,
} from "../../lib/locations";
import { friendlyError, must, supabase } from "../../lib/supabase";

type DialogState =
  | { kind: "actions"; node: LocationNode }
  | { kind: "add"; parent: LocationNode | null }
  | { kind: "edit"; node: LocationNode }
  | { kind: "move"; node: LocationNode }
  | { kind: "copy"; node: LocationNode }
  | { kind: "archive"; node: LocationNode }
  | { kind: "restore"; node: LocationNode };

export function ManageLocationsPage() {
  const { currentSite } = useAuth();
  const siteId = currentSite?.id;
  const toast = useToast();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["manage-locations", siteId],
    enabled: Boolean(siteId),
    queryFn: async () => must(await supabase!.from("locations").select(LOCATION_COLUMNS).eq("site_id", siteId!)),
  });

  const [showArchived, setShowArchived] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState("");
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const fullTree = useMemo(() => buildTree(query.data ?? []), [query.data]);
  const activeTree = useMemo(() => withoutArchived(fullTree), [fullTree]);
  const tree = showArchived ? fullTree : activeTree;
  const activeById = useMemo(() => new Map(flatten(activeTree).map((n) => [n.id, n])), [activeTree]);
  const archivedCount = (query.data ?? []).filter((r) => r.is_archived).length;
  const activeCount = (query.data ?? []).length - archivedCount;

  /** Active locations that sit side by side with this one (same parent). */
  const siblingsOf = (parentId: string | null): LocationNode[] =>
    parentId ? (activeById.get(parentId)?.children ?? []) : activeTree;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["manage-locations"] });

  function finish(message: string, expandId?: string | null) {
    setDialog(null);
    toast(message);
    if (expandId) setExpanded((prev) => new Set(prev).add(expandId));
    return refresh();
  }

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const q = filter.trim().toLowerCase();
  const matches = q ? flatten(tree).filter((n) => n.full_path.toLowerCase().includes(q)) : [];

  return (
    <div>
      <BackLink />
      <PageHeader
        eyebrow="Manage"
        title="Locations"
        description={
          <>
            Every room, closet and shelf at {currentSite?.name ?? "this club"}. Locations can sit up to{" "}
            {MAX_LOCATION_DEPTH} levels deep, like <span className="whitespace-nowrap">Front Area › Front desk › Top cabinet</span>.
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor="location-filter" className="sr-only">
            Find a location
          </label>
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <input
            id="location-filter"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find a location"
            autoComplete="off"
            className={cn(inputClasses, "pl-10")}
          />
        </div>
        <button type="button" onClick={() => setDialog({ kind: "add", parent: null })} className={buttonClasses("primary", "md")}>
          <Plus aria-hidden className="size-4" />
          Add a location
        </button>
        <Link to="/manage/spreadsheets?import=locations" className={buttonClasses("secondary", "md")}>
          <FileUp aria-hidden className="size-4" />
          Import from a spreadsheet
        </Link>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="text-ink-muted">{activeCount} locations</span>
        {!q && (
          <>
            <button
              type="button"
              onClick={() => setExpanded(new Set(flatten(tree).filter((n) => n.children.length).map((n) => n.id)))}
              className="font-medium text-lagoon hover:underline"
            >
              Expand all
            </button>
            <button type="button" onClick={() => setExpanded(new Set())} className="font-medium text-lagoon hover:underline">
              Collapse all
            </button>
          </>
        )}
        {archivedCount > 0 && (
          <label className="ml-auto inline-flex cursor-pointer items-center gap-2 text-ink-muted">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="size-4 accent-lagoon"
            />
            Show archived ({archivedCount})
          </label>
        )}
      </div>

      <Card className="p-2 sm:p-3">
        {query.isPending ? (
          <p className="p-4 text-sm text-ink-muted">Loading locations…</p>
        ) : query.isError ? (
          <p className="p-4 text-sm text-out">{friendlyError(query.error)}</p>
        ) : q ? (
          matches.length ? (
            <ul>
              {matches.map((node) => (
                <li key={node.id}>
                  <button
                    type="button"
                    onClick={() => setDialog({ kind: "actions", node })}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-sand",
                      node.is_archived && "opacity-60",
                    )}
                  >
                    <LocationPath path={node.full_path.split(" › ")} className="min-w-0 flex-1" />
                    <MoreHorizontal aria-hidden className="size-5 shrink-0 text-ink-muted" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-4 text-sm text-ink-muted">No locations match “{filter.trim()}”.</p>
          )
        ) : tree.length ? (
          <ul>
            {tree.map((node) => (
              <TreeItem
                key={node.id}
                node={node}
                expanded={expanded}
                onToggle={toggle}
                onOpen={(n) => setDialog({ kind: "actions", node: n })}
              />
            ))}
          </ul>
        ) : (
          <div className="p-6 text-center">
            <p className="font-medium text-ink">No locations yet</p>
            <p className="mt-1 text-sm text-ink-muted">Start with the main areas of the club, then add closets and shelves inside them.</p>
          </div>
        )}
      </Card>

      <LocationDialogs
        dialog={dialog}
        setDialog={setDialog}
        siteId={siteId}
        allNodes={fullTree}
        activeTree={activeTree}
        siblingsOf={siblingsOf}
        finish={finish}
        refresh={refresh}
      />
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- */

function TreeItem(props: {
  node: LocationNode;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onOpen: (node: LocationNode) => void;
}) {
  const { node } = props;
  const hasKids = node.children.length > 0;
  const isOpen = hasKids && props.expanded.has(node.id);

  return (
    <li>
      <div
        className={cn("flex items-center gap-1 rounded-xl pr-1 hover:bg-sand", node.is_archived && "opacity-60")}
        style={{ paddingLeft: `${(node.depth - 1) * 1.25}rem` }}
      >
        {hasKids ? (
          <button
            type="button"
            onClick={() => props.onToggle(node.id)}
            aria-expanded={isOpen}
            aria-label={`${isOpen ? "Collapse" : "Expand"} ${node.name}`}
            className="flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-sand-deep hover:text-ink"
          >
            <ChevronRight aria-hidden className={cn("size-4 transition-transform", isOpen && "rotate-90")} />
          </button>
        ) : (
          <span aria-hidden className="size-10 shrink-0" />
        )}
        <button
          type="button"
          onClick={() => (hasKids ? props.onToggle(node.id) : props.onOpen(node))}
          className="flex min-w-0 flex-1 items-baseline gap-2 py-2.5 text-left"
        >
          <span className="truncate font-medium text-ink">{node.name}</span>
          {hasKids && <span className="shrink-0 text-xs text-ink-muted">{insideLabel(node)}</span>}
          {node.is_archived && (
            <span className="shrink-0 rounded-full bg-sand-deep px-2 py-0.5 text-[0.7rem] font-semibold text-ink-muted">
              Archived
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => props.onOpen(node)}
          aria-label={`Options for ${node.name}`}
          className="flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-sand-deep hover:text-ink"
        >
          <MoreHorizontal aria-hidden className="size-5" />
        </button>
      </div>
      {isOpen && (
        <ul>
          {node.children.map((child) => (
            <TreeItem key={child.id} {...props} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

/* ---------------------------------------------------------------------------------------------- */

type DialogsProps = {
  dialog: DialogState | null;
  setDialog: (d: DialogState | null) => void;
  siteId: string | undefined;
  allNodes: LocationNode[];
  activeTree: LocationNode[];
  siblingsOf: (parentId: string | null) => LocationNode[];
  finish: (message: string, expandId?: string | null) => Promise<unknown>;
  refresh: () => Promise<unknown>;
};

function LocationDialogs(props: DialogsProps) {
  const { dialog, setDialog } = props;
  const close = () => setDialog(null);

  let title = "";
  let description: ReactNode = undefined;
  let body: ReactNode = null;

  if (dialog?.kind === "actions") {
    title = dialog.node.name;
    description = <LocationPath path={dialog.node.full_path.split(" › ")} />;
    body = <ActionsSheet {...props} node={dialog.node} />;
  } else if (dialog?.kind === "add") {
    title = dialog.parent ? `Add inside ${dialog.parent.name}` : "Add a location";
    description = dialog.parent ? <LocationPath path={dialog.parent.full_path.split(" › ")} /> : "A main area of the club, like Gym or Laundry room.";
    body = <AddForm {...props} parent={dialog.parent} onCancel={close} />;
  } else if (dialog?.kind === "edit") {
    title = "Rename or describe";
    description = <LocationPath path={dialog.node.full_path.split(" › ")} />;
    body = <EditForm {...props} node={dialog.node} onCancel={close} />;
  } else if (dialog?.kind === "move") {
    title = `Move ${dialog.node.name}`;
    description = "Everything inside it moves too.";
    body = <MoveForm {...props} node={dialog.node} onCancel={close} />;
  } else if (dialog?.kind === "copy") {
    title = `Copy ${dialog.node.name}`;
    body = <CopyForm {...props} node={dialog.node} onCancel={close} />;
  } else if (dialog?.kind === "archive") {
    title = `Archive ${dialog.node.name}?`;
    body = <ArchiveForm {...props} node={dialog.node} onCancel={close} />;
  } else if (dialog?.kind === "restore") {
    title = `Restore ${dialog.node.name}?`;
    body = <RestoreForm {...props} node={dialog.node} onCancel={close} />;
  }

  return (
    <Dialog open={dialog !== null} onClose={close} title={title} description={description}>
      {body}
    </Dialog>
  );
}

const sheetButton =
  "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[0.95rem] font-medium text-ink hover:bg-sand disabled:pointer-events-none disabled:opacity-40";

function SheetButton(props: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const Icon = props.icon;
  return (
    <button type="button" onClick={props.onClick} disabled={props.disabled} className={cn(sheetButton, props.danger && "text-out")}>
      <Icon aria-hidden className={cn("size-5 shrink-0", props.danger ? "text-out" : "text-lagoon")} strokeWidth={1.75} />
      <span className="min-w-0">
        <span className="block">{props.label}</span>
        {props.hint && <span className="block text-xs font-normal text-ink-muted">{props.hint}</span>}
      </span>
    </button>
  );
}

function ActionsSheet(props: DialogsProps & { node: LocationNode }) {
  const { node, setDialog } = props;
  const toast = useToast();

  const siblings = props.siblingsOf(node.parent_id);
  const index = siblings.findIndex((s) => s.id === node.id);

  const reorder = useMutation({
    mutationFn: async (delta: -1 | 1) => {
      const ids = props.siblingsOf(node.parent_id).map((s) => s.id);
      const i = ids.indexOf(node.id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      must(await supabase!.rpc("reorder_locations", { p_ids: ids }));
      await props.refresh();
    },
    onError: (e) => toast(friendlyError(e), "error"),
  });

  if (node.is_archived) {
    return (
      <div className="flex flex-col gap-1">
        <p className="mb-2 text-sm text-ink-muted">Archived locations are hidden from everyday lists. Their history is kept.</p>
        <SheetButton icon={ArchiveRestore} label="Restore" onClick={() => setDialog({ kind: "restore", node })} />
      </div>
    );
  }

  const atMaxDepth = node.depth >= MAX_LOCATION_DEPTH;
  const inside = subtree(node).length - 1;

  return (
    <div className="flex flex-col gap-0.5">
      <SheetButton
        icon={FolderPlus}
        label="Add a location inside"
        hint={atMaxDepth ? `Already ${MAX_LOCATION_DEPTH} levels deep` : undefined}
        disabled={atMaxDepth}
        onClick={() => setDialog({ kind: "add", parent: node })}
      />
      <SheetButton icon={Pencil} label="Rename or describe" onClick={() => setDialog({ kind: "edit", node })} />
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => reorder.mutate(-1)}
          disabled={index <= 0 || reorder.isPending}
          className={cn(sheetButton, "flex-1 gap-2 whitespace-nowrap px-2")}
        >
          <ArrowUp aria-hidden className="size-5 shrink-0 text-lagoon" strokeWidth={1.75} />
          Move up
        </button>
        <button
          type="button"
          onClick={() => reorder.mutate(1)}
          disabled={index < 0 || index >= siblings.length - 1 || reorder.isPending}
          className={cn(sheetButton, "flex-1 gap-2 whitespace-nowrap px-2")}
        >
          <ArrowDown aria-hidden className="size-5 shrink-0 text-lagoon" strokeWidth={1.75} />
          Move down
        </button>
        <span className="shrink-0 px-2 text-xs text-ink-muted tabular" aria-live="polite">
          {index + 1} of {siblings.length}
        </span>
      </div>
      <SheetButton icon={FolderInput} label="Move somewhere else" onClick={() => setDialog({ kind: "move", node })} />
      <SheetButton
        icon={Copy}
        label="Make a copy"
        hint={inside ? `Copies the ${inside} locations inside too` : undefined}
        onClick={() => setDialog({ kind: "copy", node })}
      />
      <div className="my-1 border-t border-line" />
      <SheetButton icon={Archive} label="Archive" danger onClick={() => setDialog({ kind: "archive", node })} />
      <p className="mt-3 px-3 text-xs text-ink-muted">
        QR label code: <span className="font-mono font-semibold tracking-wider text-ink">{node.qr_code}</span>
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- */

function nextSortOrder(siblings: LocationNode[]): number {
  return siblings.reduce((max, s) => Math.max(max, s.sort_order), 0) + 1;
}

function AddForm(props: DialogsProps & { parent: LocationNode | null; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      must(
        await supabase!.from("locations").insert({
          site_id: props.siteId!,
          parent_id: props.parent?.id ?? null,
          name: name.trim(),
          description: description.trim() || null,
          sort_order: nextSortOrder(props.siblingsOf(props.parent?.id ?? null)),
        }),
      );
    },
    onSuccess: () => props.finish(`${name.trim()} added`, props.parent?.id),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) save.mutate();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Name" htmlFor="loc-name" hint={props.parent ? "For example: Top shelf, Left cabinet, Bin 3" : undefined}>
        <input id="loc-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus className={inputClasses} />
      </Field>
      <Field label="Description" htmlFor="loc-desc" optional hint="Helps people find it, e.g. “Behind the front desk, key on the hook”.">
        <textarea id="loc-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={textareaClasses} />
      </Field>
      <FormError message={save.isError ? friendlyError(save.error) : null} />
      <FormActions onCancel={props.onCancel} submitLabel="Add location" busy={save.isPending} disabled={!name.trim()} />
    </form>
  );
}

function EditForm(props: DialogsProps & { node: LocationNode; onCancel: () => void }) {
  const [name, setName] = useState(props.node.name);
  const [description, setDescription] = useState(props.node.description ?? "");
  const save = useMutation({
    mutationFn: async () => {
      must(
        await supabase!
          .from("locations")
          .update({ name: name.trim(), description: description.trim() || null })
          .eq("id", props.node.id),
      );
    },
    onSuccess: () => props.finish("Saved"),
  });
  const renamed = name.trim() !== props.node.name;
  const hasKids = props.node.children.length > 0;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) save.mutate();
      }}
      className="flex flex-col gap-4"
    >
      <Field
        label="Name"
        htmlFor="loc-name"
        hint={renamed && hasKids ? "Every location inside it will show the new name in its path." : undefined}
      >
        <input id="loc-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus className={inputClasses} />
      </Field>
      <Field label="Description" htmlFor="loc-desc" optional>
        <textarea id="loc-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={textareaClasses} />
      </Field>
      <FormError message={save.isError ? friendlyError(save.error) : null} />
      <FormActions onCancel={props.onCancel} submitLabel="Save" busy={save.isPending} disabled={!name.trim()} />
    </form>
  );
}

function MoveForm(props: DialogsProps & { node: LocationNode; onCancel: () => void }) {
  const { node } = props;
  const TOP = "__top__";
  const targets = moveTargets(props.activeTree, node).filter((t) => t.id !== node.parent_id);
  const canGoTop = node.parent_id !== null;
  const [target, setTarget] = useState("");

  const save = useMutation({
    mutationFn: async () => {
      const parentId = target === TOP ? null : target;
      must(
        await supabase!
          .from("locations")
          .update({ parent_id: parentId, sort_order: nextSortOrder(props.siblingsOf(parentId)) })
          .eq("id", node.id),
      );
      return parentId;
    },
    onSuccess: (parentId) => {
      const where = parentId ? targets.find((t) => t.id === parentId)?.full_path : "the top level";
      return props.finish(`Moved to ${where}`, parentId);
    },
  });

  if (!targets.length && !canGoTop) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-muted">
          There's nowhere else this can go without nesting something more than {MAX_LOCATION_DEPTH} levels deep.
        </p>
        <button type="button" onClick={props.onCancel} className={buttonClasses("secondary", "md")}>
          Close
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (target) save.mutate();
      }}
      className="flex flex-col gap-4"
    >
      <Field label="Put it inside" htmlFor="move-target" hint={`Now in: ${node.parent_id ? node.full_path.split(" › ").slice(0, -1).join(" › ") : "the top level"}`}>
        <select id="move-target" value={target} onChange={(e) => setTarget(e.target.value)} className={inputClasses}>
          <option value="" disabled>
            Choose a location…
          </option>
          {canGoTop && <option value={TOP}>Top level (a main area of the club)</option>}
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.full_path}
            </option>
          ))}
        </select>
      </Field>
      <FormError message={save.isError ? friendlyError(save.error) : null} />
      <FormActions onCancel={props.onCancel} submitLabel="Move" busyLabel="Moving…" busy={save.isPending} disabled={!target} />
    </form>
  );
}

function CopyForm(props: DialogsProps & { node: LocationNode; onCancel: () => void }) {
  const { node } = props;
  const siblings = props.siblingsOf(node.parent_id);
  const [name, setName] = useState(() => suggestCopyName(node.name, siblings.map((s) => s.name)));
  const inside = subtree(node).length - 1;

  const save = useMutation({
    mutationFn: async () => must(await supabase!.rpc("duplicate_location", { p_location_id: node.id, p_new_name: name.trim() })),
    onSuccess: (created) => props.finish(`${name.trim()} created`, inside ? created.id : null),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) save.mutate();
      }}
      className="flex flex-col gap-4"
    >
      <p className="text-sm leading-relaxed text-ink-muted">
        Makes a new location next to {node.name}
        {inside ? ` with the same ${inside} location${inside === 1 ? "" : "s"} inside` : ""}. Stock isn't copied, and the
        copy gets its own QR labels.
      </p>
      <Field label="Name for the copy" htmlFor="copy-name">
        <input id="copy-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus className={inputClasses} />
      </Field>
      <FormError message={save.isError ? friendlyError(save.error) : null} />
      <FormActions onCancel={props.onCancel} submitLabel="Make copy" busyLabel="Copying…" busy={save.isPending} disabled={!name.trim()} />
    </form>
  );
}

function ArchiveForm(props: DialogsProps & { node: LocationNode; onCancel: () => void }) {
  const { node } = props;
  const inside = subtree(node).length - 1;
  const save = useMutation({
    mutationFn: async () => must(await supabase!.from("locations").update({ is_archived: true }).eq("id", node.id)),
    onSuccess: () => props.finish(`${node.name} archived`),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="flex flex-col gap-4"
    >
      <div className="text-sm leading-relaxed text-ink-muted">
        <p>
          This hides <span className="font-medium text-ink">{node.full_path}</span>
          {inside ? ` and the ${inside} location${inside === 1 ? "" : "s"} inside it` : ""} from everyday lists.
        </p>
        <p className="mt-2">
          Nothing is deleted: its history is kept, and you can restore it with “Show archived”. A location can't be archived
          while anything is still stored in it.
        </p>
      </div>
      <FormError message={save.isError ? friendlyError(save.error) : null} />
      <FormActions onCancel={props.onCancel} submitLabel="Archive" busyLabel="Archiving…" busy={save.isPending} danger />
    </form>
  );
}

function RestoreForm(props: DialogsProps & { node: LocationNode; onCancel: () => void }) {
  const { node } = props;
  const archived = subtree(node).filter((n) => n.is_archived);

  const save = useMutation({
    mutationFn: async () => {
      // Restore one level at a time: a location can only be active inside an active parent.
      const byDepth = new Map<number, string[]>();
      for (const n of archived) byDepth.set(n.depth, [...(byDepth.get(n.depth) ?? []), n.id]);
      for (const depth of [...byDepth.keys()].sort((a, b) => a - b)) {
        must(await supabase!.from("locations").update({ is_archived: false }).in("id", byDepth.get(depth)!));
      }
    },
    onSuccess: () => props.finish(`${node.name} restored`),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="flex flex-col gap-4"
    >
      <p className="text-sm leading-relaxed text-ink-muted">
        {node.full_path}
        {archived.length > 1 ? ` and the ${archived.length - 1} archived locations inside it` : ""} will appear in everyday lists
        again.
      </p>
      <FormError message={save.isError ? friendlyError(save.error) : null} />
      <FormActions onCancel={props.onCancel} submitLabel="Restore" busyLabel="Restoring…" busy={save.isPending} />
    </form>
  );
}
