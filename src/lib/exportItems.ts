import { FIELD_BY_KEY, FIELDS, type FieldKey } from "./importItems";
import { LOCATION_FIELD_BY_KEY, LOCATION_FIELDS, MAX_DEPTH, type LocationFieldKey } from "./importLocations";
import { ITEM_TYPE_LABELS } from "./items";
import type { LocationNode } from "./locations";
import { buildXlsx, type WriteColumn, type WriteSheet } from "./spreadsheet";
import { getStockStatus } from "./stock";
import { selectAll, supabase } from "./supabase";

/** "Closet 1 › Back shelf" → "Closet 1 > Back shelf" (easy to type in a spreadsheet; the import reads both). */
export const spreadsheetPath = (fullPath: string) => fullPath.replace(/ › /g, " > ");

/** "Bermuda Club" → "bermuda-club" */
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "club";

/** A date as YYYY-MM-DD on this device's calendar (an 11pm count in Bermuda stays on that day). */
const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => localDate(new Date());

const column = (key: FieldKey): WriteColumn => {
  const f = FIELD_BY_KEY[key];
  return { header: f.label, width: f.width, text: f.text };
};

/* ---------------------------------------------------------------------
 * Everything at this club
 * ------------------------------------------------------------------- */

export async function buildInventoryExport(site: { id: string; name: string }): Promise<{ bytes: Uint8Array; fileName: string }> {
  const [items, costs] = await Promise.all([
    selectAll((from, to) =>
      supabase!
        .from("items")
        .select(
          "id, name, description, item_type, unit, aliases, order_unit, units_per_order, vendor_sku, purchase_url, retail_price, barcode, notes, category:categories(name, sort_order), vendor:vendors(name), item_site_settings(par_level, restock_to, site_id), stock(quantity, last_counted_at, site_id, location:locations(full_path, is_archived))",
        )
        .eq("is_archived", false)
        .eq("item_site_settings.site_id", site.id)
        .eq("stock.site_id", site.id)
        .order("name")
        .order("id")
        .range(from, to),
    ),
    selectAll((from, to) => supabase!.from("item_costs").select("item_id, unit_cost").order("item_id").range(from, to)),
  ]);
  const costOf = new Map(costs.map((c) => [c.item_id, c.unit_cost === null ? null : Number(c.unit_cost)]));

  const stockRows: WriteSheet["rows"] = [];
  const totalRows: WriteSheet["rows"] = [];
  for (const item of items) {
    const reorderAt = item.item_site_settings[0]?.par_level ?? null;
    const par = item.item_site_settings[0]?.restock_to ?? null;
    const cost = costOf.get(item.id) ?? null;
    const places = item.stock
      .filter((s) => s.location && !s.location.is_archived)
      .map((s) => ({ path: s.location!.full_path, quantity: Number(s.quantity), counted: s.last_counted_at }))
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    const details = (location: string, quantity: number | null, counted: string | null) => [
      item.name,
      location,
      quantity,
      item.category?.name,
      ITEM_TYPE_LABELS[item.item_type],
      item.unit,
      item.aliases.join(", "),
      reorderAt,
      par,
      item.vendor?.name,
      item.vendor_sku,
      item.purchase_url,
      item.order_unit,
      item.units_per_order,
      cost,
      item.retail_price,
      item.barcode,
      item.description,
      item.notes,
      counted ? localDate(new Date(counted)) : null,
    ];
    if (places.length) for (const p of places) stockRows.push(details(spreadsheetPath(p.path), p.quantity, p.counted));
    else stockRows.push(details("", null, null));

    const total = places.reduce((sum, p) => sum + p.quantity, 0);
    const status = places.length ? { ok: "In stock", low: "Low", out: "Out" }[getStockStatus(total, reorderAt)] : "Not placed";
    totalRows.push([
      item.name,
      item.category?.name,
      ITEM_TYPE_LABELS[item.item_type],
      item.unit,
      places.length ? total : null,
      reorderAt,
      par,
      status,
      places.length,
      cost,
      cost !== null && places.length ? Math.round(cost * total * 100) / 100 : null,
    ]);
  }

  const sheets: WriteSheet[] = [
    {
      name: "Stock by location",
      columns: [...FIELDS.map((f) => column(f.key)), { header: "Last counted", width: 13 }],
      rows: stockRows,
    },
    {
      name: "Totals",
      columns: [
        column("name"),
        column("category"),
        column("type"),
        column("unit"),
        { header: "Total on hand", width: 13 },
        column("reorderAt"),
        column("par"),
        { header: "Status", width: 11 },
        { header: "Places", width: 8 },
        column("cost"),
        { header: "Stock value", width: 12 },
      ],
      rows: totalRows,
    },
  ];
  return { bytes: await buildXlsx(sheets), fileName: `${slug(site.name)}-inventory-${today()}.xlsx` };
}

/* ---------------------------------------------------------------------
 * The import template
 * ------------------------------------------------------------------- */

export const TEMPLATE_SHEET = "Items to add";

export async function buildImportTemplate(
  site: { name: string },
  locations: LocationNode[],
  categories: { name: string; is_archived: boolean }[],
): Promise<{ bytes: Uint8Array; fileName: string }> {
  const tips: string[][] = [
    ["Tip", "One row for each item in each place. Toilet paper kept in 3 places = 3 rows with the same name."],
    ["Tip", "Only Item name is required. Leave any other column blank if you don't know it yet."],
    ["Tip", "Use the names on the Locations sheet; capitals don't matter. A location that isn't in the app yet is added when you import, and you see the list to check first."],
    ["Tip", "Items already in the app are never changed by an import; they're only placed in new locations. Importing the same file twice is safe."],
    ["Tip", "You can import in batches, like one closet at a time."],
  ];
  const sheets: WriteSheet[] = [
    { name: TEMPLATE_SHEET, columns: FIELDS.map((f) => column(f.key)), rows: [] },
    {
      name: "How to fill this in",
      columns: [
        { header: "Column", width: 18 },
        { header: "What to put", width: 70, wrap: true },
        { header: "Example", width: 26 },
      ],
      rows: [...FIELDS.map((f) => [f.label, f.hint, f.example]), [], ...tips],
    },
    {
      name: "Locations",
      columns: [{ header: `Locations at ${site.name}`, width: 50 }],
      rows: locations.map((l) => [spreadsheetPath(l.full_path)]),
    },
    {
      name: "Categories",
      columns: [{ header: "Category", width: 30 }],
      rows: categories.filter((c) => !c.is_archived).map((c) => [c.name]),
    },
  ];
  return { bytes: await buildXlsx(sheets), fileName: `${slug(site.name)}-import-template.xlsx` };
}

/* ---------------------------------------------------------------------
 * The locations template
 * ------------------------------------------------------------------- */

export const LOCATION_TEMPLATE_SHEET = "Locations";

/**
 * Every location at the club, one row each in Level columns, ready to add
 * rows to. Rows for locations already in the app are skipped when imported,
 * so the file can be imported as it is after adding to it.
 */
export async function buildLocationTemplate(
  site: { name: string },
  locations: { full_path: string; description: string | null }[],
): Promise<{ bytes: Uint8Array; fileName: string }> {
  const levelKeys = LOCATION_FIELDS.filter((f) => f.key.startsWith("level")).map((f) => f.key);
  const columnFor = (key: LocationFieldKey): WriteColumn => {
    const f = LOCATION_FIELD_BY_KEY[key];
    return { header: f.label, width: f.width };
  };
  const tips: string[][] = [
    ["Tip", "One row for each location. The rows already here are your locations now: keep them or delete them, either way they're left as they are."],
    ["Tip", "Add new rows anywhere. Anything missing along a path is added too: a row for Pool house › Towel cupboard adds Pool house if it isn't there yet."],
    ["Tip", "Leave the levels on the left blank to repeat the row above, so you can write a tree outline-style, one level per row."],
    ["Tip", `Locations can be ${MAX_DEPTH} levels deep at most. Names can't include “>”.`],
    ["Tip", "Importing never renames, moves or removes anything, and importing the same file twice adds nothing twice."],
  ];
  const sheets: WriteSheet[] = [
    {
      name: LOCATION_TEMPLATE_SHEET,
      columns: [...levelKeys.map(columnFor), columnFor("description")],
      rows: locations.map((l) => {
        const names = l.full_path.split(" › ");
        return [...levelKeys.map((_, i) => names[i] ?? null), l.description];
      }),
    },
    {
      name: "How to fill this in",
      columns: [
        { header: "Column", width: 16 },
        { header: "What to put", width: 70, wrap: true },
        { header: "Example", width: 40 },
      ],
      rows: [...LOCATION_FIELDS.map((f) => [f.label, f.hint, f.example]), [], ...tips],
    },
  ];
  return { bytes: await buildXlsx(sheets), fileName: `${slug(site.name)}-locations.xlsx` };
}
