/*
 * The order of the weekly count's walk-through: one item at a time, room by
 * room, closet by closet.
 *
 * Each step is one item in one place ("Toilet paper in Closet 1"), written as
 * a key: "<item id>:<location id>". An item with no closet yet is one step,
 * "<item id>:unplaced", and those come first: the person counting says where
 * each one is kept, and from then on it's counted with the rest of its closet.
 *
 * No imports, so scripts/test-orders.mjs can test it directly.
 */

export const UNPLACED = "unplaced";
/** The stop for items that had no closet when the walk began. */
export const PILE = "pile";

export const stepKey = (itemId: string, locationId: string | null): string => `${itemId}:${locationId ?? UNPLACED}`;
export const itemOf = (key: string): string => key.slice(0, key.indexOf(":"));
export const placeOf = (key: string): string | null => {
  const place = key.slice(key.indexOf(":") + 1);
  return place === UNPLACED ? null : place;
};
export const isUnplaced = (key: string): boolean => placeOf(key) === null;

export type StepInput = {
  key: string;
  name: string;
  /** Where its closet comes in the club's walking order (Manage › Locations). Null: no closet yet. */
  placePos: number | null;
  /** Where its section comes in the list of sections. */
  sectionPos: number;
};

/**
 * Items with no closet first, grouped by section (things of a kind are often
 * kept together). Then closet by closet in walking order, A–Z inside each.
 */
export function walkOrder(steps: StepInput[]): string[] {
  const rank = (s: StepInput) => (s.placePos === null ? -1 : s.placePos);
  return [...steps]
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.placePos === null ? a.sectionPos - b.sectionPos : 0) ||
        a.name.localeCompare(b.name) ||
        a.key.localeCompare(b.key),
    )
    .map((s) => s.key);
}

export type Walk = {
  order: string[];
  /** Items that had no closet when they joined this walk. They stay in the "No closet yet" stop. */
  pile: string[];
};

/**
 * Keeps the walk steady while counts come in. Without this, giving an item
 * its closet would move it to that closet's place in the walk, and the next
 * item would jump somewhere else. Instead:
 *  - an item that gets a closet stays exactly where it was;
 *  - steps that are gone (taken off the weekly order) drop out;
 *  - new steps (an item added, a second place) slot in next to whatever
 *    comes before them in walking order.
 * The result always has exactly the fresh steps, so running it twice changes nothing.
 */
export function mergeWalk(prev: Walk | null, fresh: string[]): Walk {
  const pile = new Set(prev?.pile ?? []);
  for (const key of fresh) if (isUnplaced(key)) pile.add(itemOf(key));
  if (!prev) return { order: [...fresh], pile: [...pile] };

  const freshSet = new Set(fresh);
  const prevSet = new Set(prev.order);
  const order: string[] = [];
  const used = new Set<string>();
  const take = (key: string) => {
    if (used.has(key)) return;
    order.push(key);
    used.add(key);
  };

  for (const key of prev.order) {
    if (freshSet.has(key)) take(key);
    else if (isUnplaced(key)) {
      const item = itemOf(key);
      for (const k of fresh) if (itemOf(k) === item && !prevSet.has(k)) take(k);
    }
  }

  fresh.forEach((key, i) => {
    if (used.has(key)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const before = order.indexOf(fresh[j]);
      if (before >= 0) {
        at = before + 1;
        break;
      }
    }
    order.splice(at, 0, key);
    used.add(key);
  });

  return { order, pile: [...pile] };
}

/**
 * Where a step is now. Falls back to the same item in another place (it was
 * just given its closet), then to the same position.
 */
export function findStep(order: string[], key: string | null, fallback: number): number {
  if (key !== null) {
    const exact = order.indexOf(key);
    if (exact >= 0) return exact;
    const item = itemOf(key);
    const same = order.findIndex((k) => itemOf(k) === item);
    if (same >= 0) return same;
  }
  return Math.max(0, Math.min(fallback, order.length - 1));
}

/** Which stop a step belongs to: a location id, or PILE. */
export function stopOf(key: string, pile: ReadonlySet<string>): string {
  return pile.has(itemOf(key)) ? PILE : (placeOf(key) ?? PILE);
}

/** The next step after `from` that still needs counting, or -1 when there's none. */
export function nextOpen(order: string[], from: number, isOpen: (key: string) => boolean): number {
  for (let i = from + 1; i < order.length; i++) if (isOpen(order[i])) return i;
  return -1;
}

/** "Main area › Bar Cabinet 1" → room "Main area", spot "Bar Cabinet 1". A room on its own has no spot. */
export function splitPath(fullPath: string): { room: string; spot: string | null } {
  const parts = fullPath.split(" › ");
  return { room: parts[0], spot: parts.length > 1 ? parts.slice(1).join(" › ") : null };
}
