import type { Tables } from "./database.types";

export const MAX_LOCATION_DEPTH = 6;

export type LocationRow = Pick<
  Tables<"locations">,
  "id" | "parent_id" | "name" | "description" | "depth" | "sort_order" | "is_archived" | "full_path" | "qr_code"
>;

export type LocationNode = LocationRow & { children: LocationNode[] };

export const LOCATION_COLUMNS = "id, parent_id, name, description, depth, sort_order, is_archived, full_path, qr_code";

const byOrder = (a: LocationRow, b: LocationRow) =>
  a.sort_order - b.sort_order || a.name.localeCompare(b.name, undefined, { numeric: true });

/** Turns the flat list from the database into nested branches, in display order. */
export function buildTree(rows: LocationRow[]): LocationNode[] {
  const nodes = new Map<string, LocationNode>(rows.map((r) => [r.id, { ...r, children: [] }]));
  const roots: LocationNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parent_id ? nodes.get(node.parent_id) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const sortAll = (list: LocationNode[]) => {
    list.sort(byOrder);
    list.forEach((n) => sortAll(n.children));
  };
  sortAll(roots);
  return roots;
}

/** Removes archived branches (an active location never sits inside an archived one). */
export function withoutArchived(nodes: LocationNode[]): LocationNode[] {
  return nodes.filter((n) => !n.is_archived).map((n) => ({ ...n, children: withoutArchived(n.children) }));
}

/** Every node, parents before children, in display order. */
export function flatten(nodes: LocationNode[]): LocationNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}

/** The node itself plus everything inside it. */
export function subtree(node: LocationNode): LocationNode[] {
  return [node, ...node.children.flatMap(subtree)];
}

/** How many levels sit below this node (0 = nothing inside). */
export function subtreeHeight(node: LocationNode): number {
  return node.children.length ? 1 + Math.max(...node.children.map(subtreeHeight)) : 0;
}

/** Places a location could be moved into without breaking the rules. */
export function moveTargets(all: LocationNode[], moving: LocationNode): LocationNode[] {
  const excluded = new Set(subtree(moving).map((n) => n.id));
  const height = subtreeHeight(moving);
  return flatten(all).filter(
    (n) => !n.is_archived && !excluded.has(n.id) && n.depth + 1 + height <= MAX_LOCATION_DEPTH,
  );
}

/**
 * Suggests a name for a copy that isn't taken by a sibling:
 * "Sim 4" → "Sim 5", "Closet" → "Closet copy", "Closet copy" → "Closet copy 2".
 */
export function suggestCopyName(name: string, siblingNames: string[]): string {
  const taken = new Set(siblingNames.map((s) => s.trim().toLowerCase()));
  const numbered = name.match(/^(.*?)(\d+)$/);
  if (numbered) {
    const [, prefix, digits] = numbered;
    for (let n = Number(digits) + 1; n < Number(digits) + 1000; n++) {
      const candidate = `${prefix}${n}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }
  const base = `${name} copy`;
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** "3 inside" / "1 inside" / "" */
export function insideLabel(node: LocationNode): string {
  const count = subtree(node).length - 1;
  return count ? `${count} inside` : "";
}
