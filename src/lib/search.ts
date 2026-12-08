/**
 * "Where is it?" search.
 *
 * Runs on the device, over the item list the app has already loaded, so
 * results appear instantly as you type and keep working on patchy Wi-Fi.
 * Comfortable up to a few thousand items; past that, move it into the
 * database (the trigram indexes for that already exist).
 *
 * Forgiving by design:
 *   - partial words: "sham" finds Shampoo
 *   - typos: "shmapoo", "towles", "kleenx"
 *   - plurals: "towels" finds Hand towel
 *   - other names: "TP" finds Toilet paper
 *   - categories: "cleaning" lists Cleaning Supplies items
 *   - places: "balls sim 2" finds golf balls kept in Sim 2
 * Numbers must match exactly, so "sim 2" never shows Sim 3.
 *
 * Pure functions only (no imports), so scripts/test-search.mjs can test them.
 */

/** "Café  Crème–Brûlée!" → "cafe creme brulee" */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function words(text: string | null | undefined): string[] {
  return text ? normalize(text).split(" ").filter(Boolean) : [];
}

/** Typo distance between two words (a swapped pair of letters counts as one). Stops counting past `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = new Array<number>(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1);
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, before[j - 2] + 1);
      }
      cur[j] = value;
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > max) return max + 1;
    before = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** "towels" → "towel", "boxes" → "box"; short words are left alone. */
function stem(word: string): string {
  if (word.length <= 3) return word;
  if (/(x|ch|sh|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** How well one typed word matches one word of a name: 0 (not at all) to 1 (exact). */
export function wordScore(typed: string, word: string): number {
  if (!typed || !word) return 0;
  if (word === typed) return 1;
  if (word.startsWith(typed)) return typed.length === 1 ? 0.7 : 0.9;
  if (/^\d+$/.test(typed) || /^\d+$/.test(word)) return 0;
  if (stem(word) === stem(typed)) return 0.95;
  if (typed.length >= 3 && word.includes(typed)) return 0.7;

  const allowed = typed.length >= 7 ? 2 : typed.length >= 4 ? 1 : 0;
  if (!allowed) return 0;
  const variants = typed.endsWith("s") ? [typed, typed.slice(0, -1)] : [typed];
  let whole = allowed + 1;
  let start = allowed + 1;
  for (const v of variants) {
    whole = Math.min(whole, editDistance(v, word, allowed));
    // Also compare against the start of a longer word, for typos in a half-typed word ("shmpo" → "shampoo").
    // Scored a little lower, so a typo of a whole word wins ("towles" → towel before toilet).
    if (word.length > v.length) start = Math.min(start, editDistance(v, word.slice(0, v.length), allowed));
  }
  if (whole <= allowed) return 0.65 - 0.1 * whole;
  if (start <= allowed) return 0.5 - 0.1 * start;
  return 0;
}

type Prepared = { words: string[]; joined: string };

function prepare(text: string | null | undefined): Prepared {
  const w = words(text);
  return { words: w, joined: w.join("") };
}

/** Best score of a typed word against any word in a field (or the field with spaces removed: "toiletpaper"). */
function fieldScore(typed: string, field: Prepared): number {
  let best = 0;
  for (const w of field.words) {
    const s = wordScore(typed, w);
    if (s > best) best = s;
    if (best === 1) return 1;
  }
  if (best < 0.6 && typed.length >= 5 && field.joined.includes(typed)) best = 0.6;
  return best;
}

const MATCH = 0.3;

/* ---------------------------------------------------------------------
 * Items
 * ------------------------------------------------------------------- */

export type SearchableItem = {
  name: string;
  aliases: string[];
  categoryName?: string | null;
  /** Barcode, vendor code: matched exactly or by their start. */
  codes: (string | null | undefined)[];
  places: { locationId: string; path: string }[];
};

export type ItemMatch<T> = {
  item: T;
  score: number;
  /** Places that matched place words in the search ("sim 2"). Empty when the search named no place. */
  matchedPlaces: string[];
};

type PreparedItem = {
  name: Prepared;
  nameNorm: string;
  aliases: Prepared[];
  category: Prepared;
  codes: string[];
  places: { locationId: string; field: Prepared }[];
};

function prepareItem(s: SearchableItem): PreparedItem {
  return {
    name: prepare(s.name),
    nameNorm: normalize(s.name),
    aliases: s.aliases.map(prepare),
    category: prepare(s.categoryName),
    codes: s.codes.filter((c): c is string => Boolean(c)).map((c) => normalize(c).replace(/ /g, "")),
    places: s.places.map((p) => ({ locationId: p.locationId, field: prepare(p.path) })),
  };
}

/** Builds a reusable search over a list of items. Call the result with each new query. */
export function itemSearcher<T>(items: T[], toSearchable: (item: T) => SearchableItem) {
  const prepared = items.map((item) => ({ item, p: prepareItem(toSearchable(item)) }));

  return (query: string, limit = 40): ItemMatch<T>[] => {
    const tokens = words(query);
    if (!tokens.length) return [];
    const queryNorm = tokens.join(" ");
    const results: ItemMatch<T>[] = [];

    for (const { item, p } of prepared) {
      let total = 0;
      let anyItemMatch = false;
      const placeTokens: string[] = [];
      let failed = false;

      for (const t of tokens) {
        let itemScore = fieldScore(t, p.name);
        for (const a of p.aliases) itemScore = Math.max(itemScore, fieldScore(t, a) * 0.95);
        itemScore = Math.max(itemScore, fieldScore(t, p.category) * 0.6);
        for (const c of p.codes) {
          if (c === t) itemScore = 1;
          else if (t.length >= 4 && c.startsWith(t)) itemScore = Math.max(itemScore, 0.9);
        }
        let placeScore = 0;
        for (const place of p.places) placeScore = Math.max(placeScore, fieldScore(t, place.field) * 0.7);

        if (itemScore >= MATCH) anyItemMatch = true;
        if (itemScore < MATCH && placeScore >= MATCH * 0.7) placeTokens.push(t);
        const best = Math.max(itemScore, placeScore);
        if (best < MATCH * 0.7) {
          failed = true;
          break;
        }
        total += best;
      }
      // At least one word has to describe the item itself, not just where it is.
      if (failed || !anyItemMatch) continue;

      // Place words must all fit the same place ("sim" + "2" → Sim 2, not Sim 1 + Closet 2).
      let matchedPlaces: string[] = [];
      if (placeTokens.length) {
        matchedPlaces = p.places
          .filter((place) => placeTokens.every((t) => fieldScore(t, place.field) >= MATCH))
          .map((place) => place.locationId);
        if (!matchedPlaces.length) continue;
      }

      let score = total / tokens.length;
      if (p.nameNorm === queryNorm) score += 0.5;
      else if (p.nameNorm.startsWith(queryNorm)) score += 0.3;
      results.push({ item, score, matchedPlaces });
    }

    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  };
}

/* ---------------------------------------------------------------------
 * Locations
 * ------------------------------------------------------------------- */

export type SearchableLocation = { id: string; name: string; fullPath: string; depth: number };

/**
 * Locations whose full path matches every word, where at least one word
 * matches the location's own name. So "sim 2" finds Sim 2 itself, not
 * everything inside it, and "sim 2 ball" finds Sim 2 › Ball storage.
 */
export function locationSearcher<T>(locations: T[], toSearchable: (location: T) => SearchableLocation) {
  const prepared = locations.map((loc, index) => {
    const s = toSearchable(loc);
    return { loc, index, depth: s.depth, own: prepare(s.name), path: prepare(s.fullPath), ownNorm: normalize(s.name) };
  });

  return (query: string, limit = 6): T[] => {
    const tokens = words(query);
    if (!tokens.length) return [];
    const queryNorm = tokens.join(" ");
    const scored: { loc: T; score: number; index: number }[] = [];

    for (const p of prepared) {
      let total = 0;
      let ownHits = 0;
      let failed = false;
      for (const t of tokens) {
        const s = fieldScore(t, p.path);
        if (s < MATCH) {
          failed = true;
          break;
        }
        total += s;
        if (fieldScore(t, p.own) >= MATCH) ownHits++;
      }
      if (failed || ownHits === 0) continue;
      let score = total / tokens.length + (0.2 * ownHits) / tokens.length - p.depth * 0.01;
      if (p.ownNorm === queryNorm) score += 0.5;
      scored.push({ loc: p.loc, score, index: p.index });
    }

    return scored
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, limit)
      .map((s) => s.loc);
  };
}
