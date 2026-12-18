/**
 * Spreadsheet import of locations: build or extend the location tree.
 *
 * Each row names one location by its whole path, top level first, either
 * across Level 1…Level 6 columns or in one column ("Clubhouse > Closet 1").
 * Anything missing along the way is added; locations already in the app are
 * left exactly as they are, so importing the same file twice adds nothing.
 *
 * In the Level columns, blanks on the left repeat the row above, so a tree
 * can be written outline-style:
 *   Clubhouse
 *               Men's locker room
 *                                   Towel closet
 *
 * Only imports importItems.ts, so scripts/test-spreadsheets.mjs can test it directly.
 */

import {
  clean,
  findHeaderRowFor,
  LOCATION_MAX_DEPTH,
  LOCATION_NAME_MAX,
  matchColumnsFor,
  type ColumnField,
  type RowNote,
} from "./importItems.ts";

export const MAX_DEPTH = LOCATION_MAX_DEPTH;
export const NAME_MAX = LOCATION_NAME_MAX;
export const DESCRIPTION_MAX = 500;

export type LocationFieldKey = "level1" | "level2" | "level3" | "level4" | "level5" | "level6" | "path" | "description";

export type LocationField = ColumnField<LocationFieldKey> & {
  /** What to put in it (shown in the template's instructions). */
  hint: string;
  example: string;
  width: number;
};

const LEVEL_KEYS = ["level1", "level2", "level3", "level4", "level5", "level6"] as const;

const level = (n: number, hint: string, example: string): LocationField => ({
  key: LEVEL_KEYS[n - 1],
  label: `Level ${n}`,
  hint,
  example,
  width: 24,
  headers: [`level${n}`, `level ${n} name`, `l${n}`, `tier ${n}`],
});

export const LOCATION_FIELDS: LocationField[] = [
  level(1, "The top level: a building, area or room.", "Clubhouse"),
  level(2, "Inside Level 1. Leave the levels on the left blank to repeat the row above.", "Men's locker room"),
  level(3, "Inside Level 2.", "Towel closet"),
  level(4, "Inside Level 3.", "Top shelf"),
  level(5, "Inside Level 4.", ""),
  level(6, "Inside Level 5. Six levels is the most.", ""),
  {
    key: "path",
    label: "Whole path",
    hint: "Instead of the Level columns: the whole path in one column, top level first, with > between levels.",
    example: "Clubhouse > Men's locker room > Towel closet",
    width: 44,
    headers: ["location", "locations", "location path", "path", "full path", "where", "storage location"],
  },
  {
    key: "description",
    label: "Description",
    hint: "Optional. Anything that helps people find it. Only used for locations being added.",
    example: "Behind the sinks",
    width: 32,
    headers: ["description", "details", "desc", "notes", "note", "comments", "comment"],
  },
];

export const LOCATION_FIELD_BY_KEY = Object.fromEntries(LOCATION_FIELDS.map((f) => [f.key, f])) as Record<
  LocationFieldKey,
  LocationField
>;

export const matchLocationColumns = (header: string[]) => matchColumnsFor(LOCATION_FIELDS, header);
export const findLocationHeaderRow = (rows: string[][]) => findHeaderRowFor(LOCATION_FIELDS, rows);

/* ---------------------------------------------------------------------
 * Names and paths
 * ------------------------------------------------------------------- */

/** "Clubhouse > Closet 1", "Clubhouse › Closet 1", "clubhouse -> closet 1" */
const SEPARATOR = /\s*(?:›|»|→|->|>)\s*/;
const HAS_SEPARATOR = /›|»|→|->|>/;

/** How names are compared: capitals and extra spaces don't matter (the database agrees). */
const nameKey = (name: string) => clean(name).toLowerCase();
export const pathKey = (names: string[]) => names.map(nameKey).join(" > ");

/** Answer for a first name that's only found deeper in the tree: add it at the top level. */
export const NEW_TOP_LEVEL = "new";

/* ---------------------------------------------------------------------
 * Planning
 * ------------------------------------------------------------------- */

export type LocationImportContext = {
  /** Active locations at this club. */
  locations: { id: string; name: string; fullPath: string; depth: number }[];
};

/**
 * The person's answers for rows whose first name isn't a top-level location
 * but is the name of one further down, keyed by that name (lower case):
 * a location id to put them inside, NEW_TOP_LEVEL, or "" to skip them.
 */
export type StartChoices = Record<string, string>;

export type StartQuestion = {
  key: string;
  text: string;
  rows: number[];
  /** Existing locations with that name. */
  options: { id: string; fullPath: string }[];
  /** The answer used until the person picks: the only match, or skip when there are several. */
  suggestion: string;
};

export type PlannedLocation = {
  key: string;
  /** The whole path, top first: spelled as in the app for existing parts, as in the file for new ones. */
  names: string[];
  /** Set when it's already in the app (it's listed so new locations can be shown in place). */
  existingId: string | null;
  description: string | null;
  /** The first row that mentions it. */
  row: number;
};

export type LocationImportPlan = {
  /** Every location the file names or passes through, parents before children, in file order. */
  locations: PlannedLocation[];
  newCount: number;
  /** Rows naming a location that's already in the app (left as it is). */
  existingCount: number;
  rowsRead: number;
  problems: RowNote[];
  skipped: RowNote[];
  starts: StartQuestion[];
};

/** Works out exactly which locations an import would add. Saves nothing. */
export function planLocationImport(
  rows: string[][],
  columns: (LocationFieldKey | null)[],
  headerRow: number,
  ctx: LocationImportContext,
  choices: StartChoices = {},
): LocationImportPlan {
  const problems: RowNote[] = [];
  const skipped: RowNote[] = [];
  const columnOf = (field: LocationFieldKey) => columns.indexOf(field);
  const levelColumns = LEVEL_KEYS.map(columnOf);
  const pathColumn = columnOf("path");
  const descriptionColumn = columnOf("description");

  const existingByKey = new Map(ctx.locations.map((l) => [pathKey(l.fullPath.split(" › ")), l]));
  const topLevel = new Set(ctx.locations.filter((l) => l.depth === 1).map((l) => nameKey(l.name)));
  const deeperByName = new Map<string, { id: string; fullPath: string }[]>();
  for (const l of ctx.locations) {
    if (l.depth === 1) continue;
    const k = nameKey(l.name);
    deeperByName.set(k, [...(deeperByName.get(k) ?? []), { id: l.id, fullPath: l.fullPath }]);
  }

  const planned = new Map<string, PlannedLocation>();
  const starts = new Map<string, StartQuestion>();
  /** Location key → the row that named it. */
  const named = new Map<string, number>();
  const existingNamed = new Set<string>();
  /** The previous row's names as written, for blanks on the left. */
  let previous: string[] = [];
  /** Set when the row above couldn't be read, so blanks on the left can't be filled from it. */
  let brokenRow: number | null = null;
  let rowsRead = 0;

  for (let i = headerRow + 1; i < rows.length; i++) {
    const cells = rows[i] ?? [];
    const cell = (c: number) => (c < 0 ? "" : clean(cells[c]));
    if (columns.every((field, c) => !field || !clean(cells[c]))) continue; // blank row
    rowsRead++;
    const row = i + 1;
    /** A problem with the names themselves: the rows below can't build on this one. */
    const problem = (message: string) => {
      problems.push({ row, message });
      brokenRow = row;
    };

    // 1. The names, top level first, as written.
    let names: string[];
    const pathText = cell(pathColumn);
    if (pathText) {
      names = pathText.split(SEPARATOR).map(clean);
      if (names.some((n) => !n)) {
        problem(`“${pathText}” has an empty part. Write it like Clubhouse > Closet 1.`);
        continue;
      }
    } else {
      const levels = levelColumns.map(cell);
      const first = levels.findIndex(Boolean);
      if (first < 0) {
        problem("No location name.");
        continue;
      }
      const last = levels.length - 1 - [...levels].reverse().findIndex(Boolean);
      const gap = levels.slice(first, last + 1).findIndex((v) => !v);
      if (gap >= 0) {
        problem(`Level ${first + gap + 1} is blank but Level ${last + 1} isn't. Fill in each level from the top down.`);
        continue;
      }
      const written = levels.slice(first, last + 1);
      if (written.some((n) => HAS_SEPARATOR.test(n))) {
        problem("A location name can't include “>”. Put each level in its own column.");
        continue;
      }
      if (first > 0 && brokenRow !== null) {
        problem(`The levels on the left are blank, and row ${brokenRow} above has a problem, so it isn't clear where this goes.`);
        continue;
      }
      if (first > previous.length) {
        problem(
          first === 1
            ? "Level 1 is blank and there's no row above to take it from."
            : `Levels 1 to ${first} are blank and the row above doesn't have that many to take from.`,
        );
        continue;
      }
      names = [...previous.slice(0, first), ...written];
    }
    const tooLong = names.find((n) => n.length > NAME_MAX);
    if (tooLong) {
      problem(`“${tooLong.slice(0, 40)}…” is longer than ${NAME_MAX} characters.`);
      continue;
    }
    previous = names;
    brokenRow = null;
    const description = cell(descriptionColumn);
    if (description.length > DESCRIPTION_MAX) {
      problems.push({ row, message: `The description is longer than ${DESCRIPTION_MAX} characters.` });
      continue;
    }

    // 2. Where it starts: at the top level, or (when the first name is only found
    //    further down the tree) wherever the person chooses.
    let full = names;
    const firstKey = nameKey(names[0]);
    const deeper = deeperByName.get(firstKey);
    if (!topLevel.has(firstKey) && deeper) {
      const question = starts.get(firstKey) ?? {
        key: firstKey,
        text: names[0],
        rows: [],
        options: deeper,
        suggestion: deeper.length === 1 ? deeper[0].id : "",
      };
      question.rows.push(row);
      starts.set(firstKey, question);
      const answer = choices[firstKey] ?? question.suggestion;
      const inside = deeper.find((d) => d.id === answer);
      if (inside) {
        full = [...inside.fullPath.split(" › "), ...names.slice(1)];
      } else if (answer !== NEW_TOP_LEVEL) {
        skipped.push({ row, message: `Skipped: you chose to leave out rows starting with “${names[0]}”.` });
        continue;
      }
    }
    if (full.length > MAX_DEPTH) {
      problems.push({ row, message: `That's ${full.length} levels deep. Locations can be at most ${MAX_DEPTH} levels deep.` });
      continue;
    }

    // 3. Walk down the path, noting what's new along the way.
    for (let depth = 1; depth <= full.length; depth++) {
      const k = pathKey(full.slice(0, depth));
      if (planned.has(k)) continue;
      const existing = existingByKey.get(k);
      const parent = depth > 1 ? planned.get(pathKey(full.slice(0, depth - 1))) : undefined;
      planned.set(k, {
        key: k,
        names: existing ? existing.fullPath.split(" › ") : [...(parent?.names ?? []), full[depth - 1]],
        existingId: existing?.id ?? null,
        description: null,
        row,
      });
    }

    const target = planned.get(pathKey(full))!;
    const earlier = named.get(target.key);
    if (earlier !== undefined) {
      skipped.push({ row, message: `Same location as row ${earlier}.` });
      continue;
    }
    named.set(target.key, row);
    if (target.existingId) existingNamed.add(target.key);
    else if (description && !target.description) target.description = description;
  }

  const locations = [...planned.values()];
  const byRow = (a: RowNote, b: RowNote) => a.row - b.row;
  return {
    locations,
    newCount: locations.filter((l) => !l.existingId).length,
    existingCount: existingNamed.size,
    rowsRead,
    problems: problems.sort(byRow),
    skipped: skipped.sort(byRow),
    starts: [...starts.values()],
  };
}

/** The sheet to start on: the first with recognisable column names and some rows, else the first with anything. */
export function defaultLocationSheet(sheets: { rows: string[][] }[]): number {
  const withHeader = sheets.findIndex((s) => findLocationHeaderRow(s.rows) >= 0 && s.rows.length > 1);
  if (withHeader >= 0) return withHeader;
  return Math.max(0, sheets.findIndex((s) => s.rows.length > 0));
}

/**
 * What the database's import_locations function receives, in order (parents
 * first): each new location as its path below the nearest location already
 * in the app.
 */
export function locationImportPayload(locations: PlannedLocation[]) {
  const byKey = new Map(locations.map((l) => [l.key, l]));
  return locations
    .filter((l) => !l.existingId)
    .map((l) => {
      let depth = l.names.length - 1;
      let under: string | null = null;
      for (; depth > 0; depth--) {
        under = byKey.get(pathKey(l.names.slice(0, depth)))?.existingId ?? null;
        if (under) break;
      }
      return { under, names: l.names.slice(depth), description: l.description };
    });
}
