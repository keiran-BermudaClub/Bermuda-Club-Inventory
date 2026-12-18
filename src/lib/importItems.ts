/**
 * Spreadsheet import: which column is which, what each row means, and
 * exactly what will be added, before anything is saved.
 *
 * One row = one item in one place. The same item name on several rows means
 * the same item kept in several places. Items already in the app are never
 * changed by an import: they're only placed in new locations. So importing
 * the same file twice adds nothing the second time.
 *
 * No imports, so scripts/test-spreadsheets.mjs can test it directly.
 */

export type FieldKey =
  | "name"
  | "location"
  | "quantity"
  | "category"
  | "type"
  | "unit"
  | "aliases"
  | "reorderAt"
  | "par"
  | "vendor"
  | "sku"
  | "url"
  | "orderUnit"
  | "unitsPerOrder"
  | "cost"
  | "price"
  | "barcode"
  | "description"
  | "notes";

export type Field = {
  key: FieldKey;
  /** Column header in the template and the export. */
  label: string;
  /** What to put in it (shown in the template's instructions and the app). */
  hint: string;
  example: string;
  width: number;
  /** Excel should keep it as text (barcodes). */
  text?: boolean;
  /** Other headers that mean the same thing in people's own spreadsheets. */
  headers: string[];
};

export const FIELDS: Field[] = [
  {
    key: "name",
    label: "Item name",
    hint: "Required. The same name on several rows means one item kept in several places.",
    example: "Toilet paper",
    width: 30,
    headers: ["item", "items", "name", "item name", "product", "product name", "item description", "what"],
  },
  {
    key: "location",
    label: "Location",
    hint: "Where it's kept, like Closet 1 > Back shelf (capitals don't matter). See the Locations sheet. A location that isn't in the app yet is added.",
    example: "Closet 1 > Back shelf",
    width: 34,
    headers: ["location", "locations", "where", "where kept", "where it s kept", "area", "place", "room", "storage", "storage location", "stored", "stored in", "shelf", "spot", "location path"],
  },
  {
    key: "quantity",
    label: "Quantity",
    hint: "How many are there now. Blank means none.",
    example: "48",
    width: 11,
    headers: ["quantity", "qty", "count", "on hand", "amount", "how many", "stock", "in stock", "current stock", "quantity on hand", "qty on hand", "current count"],
  },
  {
    key: "category",
    label: "Category",
    hint: "One from the Categories sheet. Blank is fine.",
    example: "Paper Products",
    width: 22,
    headers: ["category", "categories", "group", "department", "section"],
  },
  {
    key: "type",
    label: "Type",
    hint: "Supply (gets used up), Equipment (lasts) or Retail (sold to members). Blank means Supply.",
    example: "Supply",
    width: 12,
    headers: ["type", "item type", "kind"],
  },
  {
    key: "unit",
    label: "Unit",
    hint: "What you count in: each, roll, bottle, box… Blank means each.",
    example: "roll",
    width: 10,
    headers: ["unit", "units", "uom", "unit of measure", "counted in", "measure"],
  },
  {
    key: "aliases",
    label: "Other names",
    hint: "Nicknames people search for, separated by commas.",
    example: "TP, loo roll",
    width: 20,
    headers: ["other names", "other name", "aliases", "alias", "nicknames", "nickname", "also called", "aka", "search terms", "keywords"],
  },
  {
    key: "reorderAt",
    label: "Reorder at",
    hint: "Time to reorder: shows as Low at this many or fewer, across the club.",
    example: "40",
    width: 11,
    headers: ["reorder at", "reorder point", "reorder level", "low at", "minimum", "min", "min qty", "minimum quantity", "low stock", "low stock level", "alert at"],
  },
  {
    key: "par",
    label: "Par",
    hint: "How many you want on the shelf right after restocking. Orders fill back up to this.",
    example: "96",
    width: 9,
    headers: ["par", "par level", "par units", "restock to", "fill to", "fill up to", "order up to", "maximum", "max", "max qty", "target", "target quantity"],
  },
  {
    key: "vendor",
    label: "Vendor",
    hint: "Where you buy it. New vendors are added for you.",
    example: "Costco",
    width: 18,
    headers: ["vendor", "supplier", "store", "bought from", "buy from", "purchased from", "where to buy", "seller", "distributor"],
  },
  {
    key: "sku",
    label: "Product code",
    hint: "The vendor's code or item number.",
    example: "1148327",
    width: 14,
    text: true,
    headers: ["product code", "sku", "vendor sku", "item number", "item no", "item #", "part number", "part no", "model", "model number", "catalog number", "product number", "vendor code"],
  },
  {
    key: "url",
    label: "Buy link",
    hint: "The web page to reorder it.",
    example: "https://www.costco.com/…",
    width: 30,
    headers: ["buy link", "link", "url", "purchase link", "website", "reorder link", "product link", "order link"],
  },
  {
    key: "orderUnit",
    label: "Order unit",
    hint: "How you buy it, if different: case, pack…",
    example: "case",
    width: 11,
    headers: ["order unit", "bought by", "buy in", "purchase unit", "ordered by", "order by"],
  },
  {
    key: "unitsPerOrder",
    label: "Units per order",
    hint: "How many units in one order unit (a whole number).",
    example: "48",
    width: 14,
    headers: ["units per order", "pack size", "case size", "per case", "qty per case", "units per case", "case qty", "per pack", "units per pack"],
  },
  {
    key: "cost",
    label: "Cost per unit",
    hint: "What one unit costs you. Only managers see this.",
    example: "0.85",
    width: 12,
    headers: ["cost per unit", "unit cost", "cost", "cost each", "price paid", "purchase price", "our cost", "unit price"],
  },
  {
    key: "price",
    label: "Retail price",
    hint: "For retail items: what members pay.",
    example: "",
    width: 12,
    headers: ["retail price", "price", "sale price", "selling price", "msrp", "member price"],
  },
  {
    key: "barcode",
    label: "Barcode",
    hint: "UPC or EAN. Format this column as Text in Excel so leading zeros stay.",
    example: "",
    width: 16,
    text: true,
    headers: ["barcode", "bar code", "upc", "upc code", "ean", "gtin"],
  },
  {
    key: "description",
    label: "Description",
    hint: "Anything that helps tell it apart.",
    example: "2-ply, individually wrapped",
    width: 28,
    headers: ["description", "details", "desc"],
  },
  {
    key: "notes",
    label: "Notes",
    hint: "Anything else worth knowing.",
    example: "",
    width: 28,
    headers: ["notes", "note", "comments", "comment", "remarks"],
  },
];

export const FIELD_BY_KEY = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<FieldKey, Field>;

/* ---------------------------------------------------------------------
 * Text helpers
 * ------------------------------------------------------------------- */

/** "  Café  Crème " → "Café Crème" (also tidies non-breaking spaces from web pages). */
export function clean(value: string | undefined): string {
  return (value ?? "").replace(/[   ]/g, " ").replace(/\s+/g, " ").trim();
}

/** Lower case, spaces tidied: how names are compared. */
const key = (text: string) => clean(text).toLowerCase();

/** "Qty (on hand)*" → "qty on hand" */
function headerKey(text: string): string {
  return clean(text)
    .toLowerCase()
    .replace(/\((optional|required)\)|\*/g, " ")
    .replace(/[^a-z0-9#]+/g, " ")
    .trim();
}

/** "Towels & Linens" and "towels and linens" are the same category. */
const categoryKey = (text: string) => key(text).replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "");

/* ---------------------------------------------------------------------
 * Columns
 * ------------------------------------------------------------------- */

/** A column an import understands (items here; locations in importLocations.ts). */
export type ColumnField<K extends string = string> = { key: K; label: string; headers: string[] };

/** Which field each column holds, from its header ("Qty" → quantity). Each field is used once. */
export function matchColumnsFor<K extends string>(fields: ColumnField<K>[], header: string[]): (K | null)[] {
  const used = new Set<K>();
  return header.map((cell) => {
    const h = headerKey(cell);
    if (!h) return null;
    const field = fields.find((f) => !used.has(f.key) && (headerKey(f.label) === h || f.headers.includes(h)));
    if (!field) return null;
    used.add(field.key);
    return field.key;
  });
}

/**
 * The header row: of the first 10 rows, the one with the most recognised
 * column names. -1 when none are recognised (then every row is data).
 */
export function findHeaderRowFor(fields: ColumnField[], rows: string[][]): number {
  let best = -1;
  let bestCount = 0;
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const count = matchColumnsFor(fields, rows[i]).filter(Boolean).length;
    if (count > bestCount) {
      best = i;
      bestCount = count;
    }
  }
  return best;
}

export const matchColumns = (header: string[]): (FieldKey | null)[] => matchColumnsFor(FIELDS, header);
export const findHeaderRow = (rows: string[][]): number => findHeaderRowFor(FIELDS, rows);

/* ---------------------------------------------------------------------
 * Values
 * ------------------------------------------------------------------- */

/** "48", "1,200", "2.5" → number; "" → null; anything else → NaN. */
export function parseNumber(text: string): number | null {
  const t = clean(text).replace(/,/g, "");
  if (!t) return null;
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return Number.NaN;
  const n = Number(t);
  return n < 1e9 ? Math.round(n * 100) / 100 : Number.NaN;
}

/** "$12.50", "12.5", "USD 3" → number; "" → null; anything else → NaN. */
export function parseMoney(text: string): number | null {
  const t = clean(text).replace(/^(usd|bmd|us\$|bd\$)\s*/i, "").replace(/[$€£\s]/g, "");
  return parseNumber(t);
}

const TYPE_WORDS: Record<string, "consumable" | "asset" | "retail"> = {
  supply: "consumable",
  supplies: "consumable",
  consumable: "consumable",
  consumables: "consumable",
  equipment: "asset",
  asset: "asset",
  assets: "asset",
  durable: "asset",
  furniture: "asset",
  fixture: "asset",
  retail: "retail",
  merchandise: "retail",
  merch: "retail",
  "for sale": "retail",
  resale: "retail",
};

/* ---------------------------------------------------------------------
 * Locations
 * ------------------------------------------------------------------- */

/** Path parts as typed: "Closet 1 > Back shelf", "Closet 1 › Back shelf", "closet 1 -> back shelf". */
const splitPath = (text: string) => text.split(/\s*(?:›|»|→|->|>)\s*/);
/** Also splitting on slashes: "Closet 1 / Back shelf". */
const splitPathLoose = (text: string) => text.split(/\s*(?:›|»|→|->|>|\/|\\|\|)\s*/);
const pathKey = (parts: string[]) =>
  parts
    .map((p) => key(p).replace(/\s*\/\s*/g, "/"))
    .filter(Boolean)
    .join(" > ");

/** The database's limits for locations (importLocations.ts uses these too). */
export const LOCATION_MAX_DEPTH = 6;
export const LOCATION_NAME_MAX = 80;

/** One part of a path, ignoring capitals, spaces and punctuation: "Closet-1" and "closet 1" are the same. */
const squash = (part: string) => key(part).replace(/[^\p{L}\p{N}]+/gu, "");
const squashKey = (parts: string[]) => parts.map(squash).filter(Boolean).join(">");

/**
 * Finds the locations someone meant, from how they wrote it. The same words
 * count, whatever the capitals, spacing or punctuation, and so does the end
 * of a path: "Front desk" finds Front Area › Front desk. Returns every match:
 * none, one, or several when it's used in more than one place (two "Back shelf"s).
 */
function locationFinder(locations: { id: string; fullPath: string }[]) {
  const add = (map: Map<string, string[]>, k: string, id: string) => {
    if (!k) return;
    const ids = map.get(k) ?? [];
    if (!ids.includes(id)) map.set(k, [...ids, id]);
  };
  const exact = new Map<string, string[]>();
  const full = new Map<string, string[]>();
  const tail = new Map<string, string[]>();
  for (const l of locations) {
    const parts = l.fullPath.split(" › ");
    add(exact, pathKey(parts), l.id);
    add(full, squashKey(parts), l.id);
    add(full, squashKey(parts.flatMap(splitPathLoose)), l.id);
    for (let s = 1; s < parts.length; s++) add(tail, squashKey(parts.slice(s)), l.id);
  }
  return (parts: string[]): string[] => {
    const loose = parts.flatMap(splitPathLoose);
    return (
      exact.get(pathKey(parts)) ??
      full.get(squashKey(parts)) ??
      full.get(squashKey(loose)) ??
      tail.get(squashKey(parts)) ??
      tail.get(squashKey(loose)) ??
      []
    );
  };
}

/** The choice that adds a location that isn't in the app yet. Location ids are UUIDs, so it can't clash. */
export const NEW_LOCATION = "new";
/** Stands in for a new location's id until it's been added. */
const NEW_PREFIX = "new:";
export const newLocationId = (l: NewLocation) => NEW_PREFIX + l.key;

/** "pool house" → "Pool house"; anything with a capital in it is left as typed. */
const tidyName = (name: string) => (name === name.toLowerCase() ? name.charAt(0).toUpperCase() + name.slice(1) : name);

/* ---------------------------------------------------------------------
 * Planning
 * ------------------------------------------------------------------- */

export type ImportContext = {
  /** Active items at this club, with where they're kept. */
  items: { id: string; name: string; barcode: string | null; locationIds: string[] }[];
  locations: { id: string; fullPath: string; name: string }[];
  categories: { id: string; name: string }[];
  vendors: { name: string }[];
  /** Best guesses for text that doesn't match exactly (the app's typo-tolerant search). */
  suggestLocation: (text: string) => string | null;
  suggestCategory: (text: string) => string | null;
};

/**
 * The person's answers for locations and categories that didn't match,
 * keyed by the text as written (lower case for categories; capitals, spaces
 * and punctuation left out for locations). A location id, NEW_LOCATION to
 * add it, or "" for "skip these rows"; a category id, or "" for "no category".
 */
export type Choices = { locations: Record<string, string>; categories: Record<string, string> };

export type PlannedPlace = { locationId: string; quantity: number; row: number };

export type PlannedItem = {
  /** Set when the item is already in the app: only new places are added. */
  existingId: string | null;
  name: string;
  row: number;
  categoryId: string | null;
  itemType: "consumable" | "asset" | "retail";
  unit: string;
  aliases: string[];
  description: string | null;
  orderUnit: string | null;
  unitsPerOrder: number | null;
  vendorName: string | null;
  sku: string | null;
  url: string | null;
  cost: number | null;
  price: number | null;
  barcode: string | null;
  notes: string | null;
  reorderAt: number | null;
  par: number | null;
  places: PlannedPlace[];
};

export type RowNote = { row: number; message: string };
export type Unmatched = { key: string; text: string; rows: number[]; suggestion: string | null };

/** A location that would be added: its new names, below the nearest location already in the app. */
export type NewLocation = { key: string; under: string | null; names: string[]; path: string };

export type UnmatchedLocation = Unmatched & {
  /** "new": not in the app at all. "several": the name is used in more than one place. */
  kind: "new" | "several";
  /** For "new": what would be added, or null with the reason it can't be. */
  create: NewLocation | null;
  cantCreate: string | null;
  /** For "several": the locations it could be. */
  candidates: string[];
};

export type ImportPlan = {
  /** New items, and existing items getting new places. */
  items: PlannedItem[];
  /** Rows that can't be imported as they are. */
  problems: RowNote[];
  /** Rows left out on purpose (already in the app, or the person chose to skip). */
  skipped: RowNote[];
  unmatchedLocations: UnmatchedLocation[];
  /** Locations to add before the items, because a planned place is in one. */
  newLocations: NewLocation[];
  unmatchedCategories: Unmatched[];
  newVendors: string[];
  newItemCount: number;
  placeCount: number;
  rowsRead: number;
};

type RowValues = { row: number; get: (field: FieldKey) => string };

/** Works out exactly what an import would add. Saves nothing. */
export function planImport(
  rows: string[][],
  columns: (FieldKey | null)[],
  headerRow: number,
  ctx: ImportContext,
  choices: Choices = { locations: {}, categories: {} },
): ImportPlan {
  const problems: RowNote[] = [];
  const skipped: RowNote[] = [];
  const unmatchedLocations = new Map<string, UnmatchedLocation>();
  const unmatchedCategories = new Map<string, Unmatched>();
  const findLocations = locationFinder(ctx.locations);
  const pathOf = new Map(ctx.locations.map((l) => [l.id, l.fullPath]));
  const toCreate = new Map<string, NewLocation>();

  /** What a location that didn't match one-to-one would need: a new location, or a choice between several. */
  const describeUnmatched = (text: string, parts: string[], lk: string, found: string[]): UnmatchedLocation => {
    const base = { key: lk, text, rows: [], suggestion: ctx.suggestLocation(text) };
    if (found.length > 1) return { ...base, kind: "several", create: null, cantCreate: null, candidates: found };
    // Not in the app: it goes inside the longest start of its path that is ("Closet 1 > New bin" → inside Closet 1).
    let under: string | null = null;
    let depth = 0;
    for (let k = parts.length - 1; k > 0; k--) {
      const prefix = findLocations(parts.slice(0, k));
      if (prefix.length > 1) return { ...base, kind: "several", create: null, cantCreate: null, candidates: prefix };
      if (prefix.length === 1) {
        under = prefix[0];
        depth = k;
        break;
      }
    }
    const names = parts.slice(depth).map(tidyName);
    const underPath = under ? pathOf.get(under)! : null;
    const levels = (underPath ? underPath.split(" › ").length : 0) + names.length;
    const tooLong = names.find((n) => n.length > LOCATION_NAME_MAX);
    const cantCreate = tooLong
      ? `“${tooLong.slice(0, 40)}…” is longer than ${LOCATION_NAME_MAX} characters, too long for a location name.`
      : levels > LOCATION_MAX_DEPTH
        ? `It would be ${levels} levels deep, and locations go ${LOCATION_MAX_DEPTH} deep at most.`
        : null;
    const create = cantCreate ? null : { key: lk, under, names, path: [underPath, ...names].filter(Boolean).join(" › ") };
    return { ...base, kind: "new", create, cantCreate, candidates: [] };
  };
  const categoryByKey = new Map(ctx.categories.map((c) => [categoryKey(c.name), c.id]));
  const existingByName = new Map(ctx.items.map((i) => [key(i.name), i]));
  const barcodeOwner = new Map(ctx.items.filter((i) => i.barcode).map((i) => [clean(i.barcode!), i.name]));
  const vendorNames = new Set(ctx.vendors.map((v) => key(v.name)));
  const columnOf = (field: FieldKey) => columns.indexOf(field);

  // 1. Read the rows, grouping them by item name.
  const groups = new Map<string, RowValues[]>();
  let rowsRead = 0;
  for (let i = headerRow + 1; i < rows.length; i++) {
    const cells = rows[i] ?? [];
    const get = (field: FieldKey) => {
      const c = columnOf(field);
      return c < 0 ? "" : clean(cells[c]);
    };
    if (columns.every((field, c) => !field || !clean(cells[c]))) continue; // blank row
    rowsRead++;
    const row = i + 1;
    const name = get("name");
    if (!name) {
      problems.push({ row, message: "No item name." });
      continue;
    }
    if (name.length > 120) {
      problems.push({ row, message: "The item name is longer than 120 characters." });
      continue;
    }
    const k = key(name);
    groups.set(k, [...(groups.get(k) ?? []), { row, get }]);
  }

  // 2. Each item: check its details (new items only), then where it's kept.
  const items: PlannedItem[] = [];
  const newVendors = new Map<string, string>();
  const newBarcodes = new Map<string, string>();

  for (const [k, group] of groups) {
    const existing = existingByName.get(k);
    const name = existing?.name ?? group[0].get("name");
    /** First non-blank value for a field across the item's rows, with its row number. */
    const first = (field: FieldKey) => {
      for (const r of group) {
        const v = r.get(field);
        if (v) return { value: v, row: r.row };
      }
      return { value: "", row: group[0].row };
    };
    const itemProblems: RowNote[] = [];
    const fail = (row: number, message: string) => itemProblems.push({ row, message: `${message} So “${name}” can't be added yet.` });

    let details: Omit<PlannedItem, "existingId" | "name" | "row" | "places"> | null = null;
    if (!existing) {
      const type = first("type");
      const itemType = type.value ? TYPE_WORDS[key(type.value)] : "consumable";
      if (!itemType) fail(type.row, `Type “${type.value}” should be Supply, Equipment or Retail.`);

      const unit = first("unit");
      if (unit.value.length > 30) fail(unit.row, "The unit is longer than 30 characters.");

      const numberField = (field: FieldKey, label: string, money = false) => {
        const f = first(field);
        const n = money ? parseMoney(f.value) : parseNumber(f.value);
        if (Number.isNaN(n)) fail(f.row, `${label} “${f.value}” isn't a number.`);
        return Number.isNaN(n) ? null : n;
      };
      const reorderAt = numberField("reorderAt", "Reorder at");
      const par = numberField("par", "Par");
      if (par !== null && reorderAt !== null && par < reorderAt) {
        fail(first("par").row, `Par (${par}) can't be less than Reorder at (${reorderAt}).`);
      }
      const cost = numberField("cost", "Cost per unit", true);
      const price = numberField("price", "Retail price", true);
      const perOrder = numberField("unitsPerOrder", "Units per order");
      if (perOrder !== null && (!Number.isInteger(perOrder) || perOrder < 1)) {
        fail(first("unitsPerOrder").row, "Units per order should be a whole number, like 48.");
      }

      const link = first("url");
      let url: string | null = null;
      if (link.value) {
        const candidate = /^https?:\/\//i.test(link.value) ? link.value : `https://${link.value}`;
        try {
          const parsed = new URL(candidate);
          if (!parsed.hostname.includes(".")) throw new Error();
          url = parsed.href;
        } catch {
          fail(link.row, `Buy link “${link.value}” isn't a web address.`);
        }
      }

      const code = first("barcode");
      const barcode = code.value || null;
      if (barcode) {
        if (/^\d(\.\d+)?e\+\d+$/i.test(barcode)) {
          fail(code.row, `Barcode “${barcode}” was shortened by Excel. Format the column as Text and type it again.`);
        } else if (barcodeOwner.has(barcode)) {
          fail(code.row, `Barcode ${barcode} already belongs to “${barcodeOwner.get(barcode)}”.`);
        } else if (newBarcodes.has(barcode)) {
          fail(code.row, `Barcode ${barcode} is also used for “${newBarcodes.get(barcode)}” in this file.`);
        }
      }

      const category = first("category");
      let categoryId: string | null = null;
      if (category.value) {
        const ck = key(category.value);
        categoryId = categoryByKey.get(categoryKey(category.value)) ?? null;
        if (!categoryId) {
          const um = unmatchedCategories.get(ck) ?? {
            key: ck,
            text: category.value,
            rows: [],
            suggestion: ctx.suggestCategory(category.value),
          };
          um.rows.push(category.row);
          unmatchedCategories.set(ck, um);
          if (ck in choices.categories) categoryId = choices.categories[ck] || null;
          else fail(category.row, `Category “${category.value}” isn't in the app.`);
        }
      }

      const vendorCell = first("vendor");
      if (vendorCell.value.length > 120) fail(vendorCell.row, "The vendor name is longer than 120 characters.");

      if (!itemProblems.length) {
        const vendor = vendorCell.value || null;
        details = {
          categoryId,
          itemType: itemType ?? "consumable",
          unit: unit.value || "each",
          aliases: [...new Set(first("aliases").value.split(/[,;]/).map(clean).filter(Boolean))],
          description: first("description").value || null,
          orderUnit: first("orderUnit").value || null,
          unitsPerOrder: perOrder,
          vendorName: vendor,
          sku: first("sku").value || null,
          url,
          cost,
          price,
          barcode,
          notes: first("notes").value || null,
          reorderAt,
          par,
        };
      }
    }

    if (itemProblems.length) {
      problems.push(...itemProblems);
      continue;
    }

    // Where it's kept.
    const places: PlannedPlace[] = [];
    let anyLocation = false;
    /** Rows that go in as they are: a new item is only added when at least one of its rows does. */
    let goodRows = 0;
    for (const r of group) {
      const text = r.get("location");
      const qtyText = r.get("quantity");
      const qty = parseNumber(qtyText);
      if (!text) {
        if (qty) problems.push({ row: r.row, message: `Has a quantity (${qtyText}) but no location, so we don't know where they are.` });
        else goodRows++; // no place given: the item is added, unplaced
        continue;
      }
      anyLocation = true;
      const parts = splitPath(text).filter(Boolean);
      const found = findLocations(parts);
      let locationId: string | null = found.length === 1 ? found[0] : null;
      if (!locationId) {
        const lk = squashKey(parts) || key(text);
        const um = unmatchedLocations.get(lk) ?? describeUnmatched(text, parts, lk, found);
        um.rows.push(r.row);
        unmatchedLocations.set(lk, um);
        const choice = choices.locations[lk];
        if (choice === undefined) {
          problems.push({
            row: r.row,
            message:
              um.kind === "several"
                ? `“${text}” is in more than one place. Pick which one.`
                : `Location “${text}” isn't in the app yet.`,
          });
          continue;
        }
        if (!choice) {
          skipped.push({ row: r.row, message: `Skipped: you chose to leave out “${text}”.` });
          continue;
        }
        if (choice === NEW_LOCATION) {
          if (!um.create) {
            problems.push({ row: r.row, message: `“${text}” can't be added as a location. ${um.cantCreate ?? ""}`.trim() });
            continue;
          }
          locationId = NEW_PREFIX + lk;
          toCreate.set(lk, um.create);
        } else {
          locationId = choice;
        }
      }
      if (Number.isNaN(qty)) {
        problems.push({ row: r.row, message: `Quantity “${qtyText}” isn't a number. Use just the number, like 12.` });
        continue;
      }
      const path = pathOf.get(locationId) ?? toCreate.get(locationId.slice(NEW_PREFIX.length))?.path ?? text;
      if (existing?.locationIds.includes(locationId)) {
        skipped.push({ row: r.row, message: `${name} is already at ${path}. Use Count in the app to change how many.` });
        continue;
      }
      const earlier = places.find((p) => p.locationId === locationId);
      if (earlier) {
        problems.push({ row: r.row, message: `Row ${earlier.row} already puts ${name} at ${path}.` });
        continue;
      }
      places.push({ locationId, quantity: qty ?? 0, row: r.row });
      goodRows++;
    }

    if (existing) {
      if (places.length) items.push({ ...emptyDetails(), existingId: existing.id, name, row: group[0].row, places });
      else if (!anyLocation) skipped.push({ row: group[0].row, message: `${name} is already in the app.` });
    } else if (details && goodRows > 0) {
      items.push({ ...details, existingId: null, name, row: group[0].row, places });
      if (details.barcode) newBarcodes.set(details.barcode, name);
      const vendor = details.vendorName;
      if (vendor && !vendorNames.has(key(vendor)) && !newVendors.has(key(vendor))) newVendors.set(key(vendor), vendor);
    }
  }

  // Only add locations a planned place goes in (not ones whose rows all had problems).
  const used = new Set(items.flatMap((i) => i.places.map((p) => p.locationId)));
  const newLocations = [...toCreate.values()].filter((l) => used.has(NEW_PREFIX + l.key));

  const byRow = (a: RowNote, b: RowNote) => a.row - b.row;
  return {
    items,
    problems: problems.sort(byRow),
    skipped: skipped.sort(byRow),
    unmatchedLocations: [...unmatchedLocations.values()],
    newLocations,
    unmatchedCategories: [...unmatchedCategories.values()],
    newVendors: [...newVendors.values()],
    newItemCount: items.filter((i) => !i.existingId).length,
    placeCount: items.reduce((sum, i) => sum + i.places.length, 0),
    rowsRead,
  };
}

function emptyDetails(): Omit<PlannedItem, "existingId" | "name" | "row" | "places"> {
  return {
    categoryId: null,
    itemType: "consumable",
    unit: "each",
    aliases: [],
    description: null,
    orderUnit: null,
    unitsPerOrder: null,
    vendorName: null,
    sku: null,
    url: null,
    cost: null,
    price: null,
    barcode: null,
    notes: null,
    reorderAt: null,
    par: null,
  };
}

/**
 * planImport, with every location and category that didn't match answered:
 * by the person where they've picked (`picked`), otherwise by the best guess
 * (or "skip" / "no category" when there's no guess). Returns the answers
 * used, so the screen can show them as the starting choice.
 */
export function planWithSuggestions(
  rows: string[][],
  columns: (FieldKey | null)[],
  headerRow: number,
  ctx: ImportContext,
  picked: Choices,
): { plan: ImportPlan; choices: Choices } {
  // A location that isn't in the app is added unless the person picks otherwise; one used in several places waits for a pick.
  const answer = (plan: ImportPlan): Choices => ({
    locations: Object.fromEntries(
      plan.unmatchedLocations.map((u) => [
        u.key,
        picked.locations[u.key] ?? (u.create ? NEW_LOCATION : (u.suggestion ?? "")),
      ]),
    ),
    categories: Object.fromEntries(
      plan.unmatchedCategories.map((u) => [u.key, picked.categories[u.key] ?? u.suggestion ?? ""]),
    ),
  });
  const keysOf = (c: Choices) => [...Object.keys(c.locations).sort(), "|", ...Object.keys(c.categories).sort()].join("\n");
  const sameKeys = (a: Choices, b: Choices) => keysOf(a) === keysOf(b);

  // An answered category can bring that item's locations into view, so plan again until nothing new appears.
  let choices: Choices = { locations: {}, categories: {} };
  let plan = planImport(rows, columns, headerRow, ctx, choices);
  for (let pass = 0; pass < 4; pass++) {
    const next = answer(plan);
    if (pass > 0 && sameKeys(next, choices)) break;
    choices = next;
    plan = planImport(rows, columns, headerRow, ctx, choices);
  }
  return { plan, choices };
}

/** What the database's import_locations function receives to add the new locations. */
export function newLocationPayload(locations: NewLocation[]) {
  return locations.map((l) => ({ under: l.under, names: l.names, description: null }));
}

/**
 * After the new locations are added: finds each one's id among the club's
 * locations, the way the database looked for them (same parent, same name
 * ignoring capitals and spacing, oldest first), and puts the ids in the
 * planned places.
 */
export function withNewLocationIds(
  items: PlannedItem[],
  added: NewLocation[],
  locations: { id: string; parent_id: string | null; name: string; created_at: string }[],
): PlannedItem[] {
  const byParent = new Map<string, typeof locations>();
  for (const l of [...locations].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const k = `${l.parent_id ?? ""}|${key(l.name)}`;
    if (!byParent.has(k)) byParent.set(k, [l]);
  }
  const ids = new Map<string, string>();
  for (const l of added) {
    let parent = l.under;
    for (const name of l.names) {
      parent = byParent.get(`${parent ?? ""}|${key(name)}`)?.[0]?.id ?? null;
      if (!parent) break;
    }
    if (!parent) throw new Error(`Couldn't find the new location “${l.path}” after adding it. Nothing else was imported.`);
    ids.set(NEW_PREFIX + l.key, parent);
  }
  return items.map((i) => ({
    ...i,
    places: i.places.map((p) => (p.locationId.startsWith(NEW_PREFIX) ? { ...p, locationId: ids.get(p.locationId)! } : p)),
  }));
}

/** What the database's import_items function receives, in batches. */
export function importPayload(items: PlannedItem[]) {
  return items.map((i) => ({
    existing_item_id: i.existingId,
    name: i.name,
    category_id: i.categoryId,
    item_type: i.itemType,
    unit: i.unit,
    aliases: i.aliases,
    description: i.description,
    order_unit: i.orderUnit,
    units_per_order: i.unitsPerOrder,
    vendor_name: i.vendorName,
    vendor_sku: i.sku,
    purchase_url: i.url,
    retail_price: i.price,
    barcode: i.barcode,
    notes: i.notes,
    unit_cost: i.cost,
    par_level: i.reorderAt,
    restock_to: i.par,
    places: i.places.map((p) => ({ location_id: p.locationId, quantity: p.quantity })),
  }));
}
