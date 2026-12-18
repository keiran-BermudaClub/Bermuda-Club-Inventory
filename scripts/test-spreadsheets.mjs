// Spreadsheet tests: reading and writing Excel and CSV files, matching
// columns, and working out what an import would add.
// Usage: npm run test:spreadsheets   (Node runs the TypeScript files directly)

import { buildXlsx, decodeText, parseCsv, readSpreadsheetBytes, readXlsx } from "../src/lib/spreadsheet.ts";
import {
  FIELDS,
  findHeaderRow,
  importPayload,
  matchColumns,
  NEW_LOCATION,
  newLocationPayload,
  parseMoney,
  parseNumber,
  planImport,
  planWithSuggestions,
  withNewLocationIds,
} from "../src/lib/importItems.ts";
import {
  LOCATION_FIELDS,
  locationImportPayload,
  matchLocationColumns,
  NEW_TOP_LEVEL,
  planLocationImport,
} from "../src/lib/importLocations.ts";

let passed = 0;
let failed = 0;
const check = (cond, label, detail) => {
  if (cond) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`);
  }
};
const same = (actual, expected, label) =>
  check(JSON.stringify(actual) === JSON.stringify(expected), label, `got ${JSON.stringify(actual)}\n      expected ${JSON.stringify(expected)}`);
async function rejects(fn, pattern, label) {
  try {
    await fn();
    check(false, label, "expected an error but it worked");
  } catch (e) {
    check(new RegExp(pattern, "i").test(e.message), label, `wrong error: ${e.message}`);
  }
}

// ---------------------------------------------------------------------
console.log("\nCSV files");
same(
  parseCsv('Item,Qty,Location\r\n"Towels, white",12,"Closet 1 > Back shelf"\r\n"He said ""hi""",3,"Line\nbreak"\r\n\r\n'),
  [
    ["Item", "Qty", "Location"],
    ["Towels, white", "12", "Closet 1 > Back shelf"],
    ['He said "hi"', "3", "Line\nbreak"],
  ],
  "quotes, commas inside quotes, doubled quotes and line breaks",
);
same(parseCsv("Item;Qty\nSoap;2\n"), [["Item", "Qty"], ["Soap", "2"]], "semicolon-separated (European Excel)");
same(parseCsv("Item\tQty\nSoap\t2"), [["Item", "Qty"], ["Soap", "2"]], "tab-separated (copied from a sheet)");
same(parseCsv("﻿Item,Qty\nSoap,1"), [["Item", "Qty"], ["Soap", "1"]], "the invisible mark Excel puts at the start is removed");
same(parseCsv("Item,Qty\nSoap,1\n,\n , \n"), [["Item", "Qty"], ["Soap", "1"]], "empty rows at the end are dropped");
same(decodeText(new Uint8Array([0x43, 0x61, 0x66, 0xe9])), "Café", "older Windows CSV encoding reads accents correctly");
same(decodeText(new TextEncoder().encode("Café")), "Café", "UTF-8 reads accents correctly");
same(decodeText(new Uint8Array([0xff, 0xfe, 0x48, 0, 0x69, 0])), "Hi", "UTF-16 text (Excel “Unicode text”) is read");
const csvSheets = await readSpreadsheetBytes(new TextEncoder().encode("Item,Qty\nSoap,2"), "stock list.csv");
same(csvSheets, [{ name: "stock list", rows: [["Item", "Qty"], ["Soap", "2"]] }], "a CSV file becomes one sheet named after the file");

// ---------------------------------------------------------------------
console.log("\nFiles that can't be read");
await rejects(() => readSpreadsheetBytes(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2]), "old.xls"), "older Excel file", "old .xls files get clear instructions");
await rejects(() => readSpreadsheetBytes(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), "inventory.numbers"), "Numbers file", "Numbers files get clear instructions");
await rejects(() => readSpreadsheetBytes(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0]), "broken.xlsx"), "damaged", "a damaged Excel file is explained");
await rejects(() => readSpreadsheetBytes(new Uint8Array([1, 0, 2, 0, 3]), "photo.csv"), "isn't a spreadsheet", "a non-spreadsheet file is refused");

// ---------------------------------------------------------------------
console.log("\nExcel files this app writes");
const written = await buildXlsx([
  {
    name: "Items/2026",
    columns: [{ header: "Name" }, { header: "Barcode", text: true }, { header: "Qty" }],
    rows: [
      ["Café “Crème” & <b>", "0012345", 12],
      ["Line\nbreak", null, 0.85],
      [null, "", undefined],
    ],
  },
  { name: "Items/2026", columns: [{ header: "Only" }], rows: [] },
]);
check(written[0] === 0x50 && written[1] === 0x4b, "the file is a zip, like every .xlsx");
const readBack = await readXlsx(written);
same(
  readBack.map((s) => s.name),
  ["Items 2026", "Items 2026 2"],
  "sheet names are made valid for Excel, and never repeat",
);
same(
  readBack[0].rows,
  [
    ["Name", "Barcode", "Qty"],
    ["Café “Crème” & <b>", "0012345", "12"],
    ["Line\nbreak", "", "0.85"],
  ],
  "what's written reads back exactly (accents, symbols, line breaks, leading zeros)",
);
same(readBack[1].rows, [["Only"]], "a sheet with only headings reads back");

// ---------------------------------------------------------------------
console.log("\nExcel files saved by Excel and others");

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (d) => {
  let c = 0xffffffff;
  for (const b of d) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const deflate = async (d) =>
  new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());

/** A minimal zip, compressed, with an extra field and a comment like real tools write. */
async function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const dir = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = enc.encode(text);
    const body = await deflate(data);
    const nameBytes = enc.encode(name);
    const extra = new Uint8Array([0xfe, 0xca, 0, 0]);
    const local = new Uint8Array(30 + nameBytes.length + extra.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(8, 8, true);
    l.setUint32(14, crc32(data), true);
    l.setUint32(18, body.length, true);
    l.setUint32(22, data.length, true);
    l.setUint16(26, nameBytes.length, true);
    l.setUint16(28, extra.length, true);
    local.set(nameBytes, 30);
    local.set(extra, 30 + nameBytes.length);
    const entry = new Uint8Array(46 + nameBytes.length);
    const c = new DataView(entry.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(10, 8, true);
    c.setUint32(16, crc32(data), true);
    c.setUint32(20, body.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, nameBytes.length, true);
    c.setUint32(42, offset, true);
    entry.set(nameBytes, 46);
    parts.push(local, body);
    dir.push(entry);
    offset += local.length + body.length;
  }
  const comment = enc.encode("made by a test");
  const end = new Uint8Array(22 + comment.length);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, dir.length, true);
  e.setUint16(10, dir.length, true);
  e.setUint32(12, dir.reduce((s, d) => s + d.length, 0), true);
  e.setUint32(16, offset, true);
  e.setUint16(20, comment.length, true);
  end.set(comment, 22);
  const all = [...parts, ...dir, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const NS = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const excelLike = await makeZip({
  "[Content_Types].xml": "<Types/>",
  "_rels/.rels": `<Relationships><Relationship Id="rId1" Type="${REL}/officeDocument" Target="/xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `<x:workbook ${NS}><x:sheets><x:sheet name="Old" sheetId="1" state="hidden" r:id="rId1"/><x:sheet name="Stock &amp; more" sheetId="2" r:id="rId2"/></x:sheets></x:workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  "xl/sharedStrings.xml":
    `<x:sst ${NS} count="5"><x:si><x:t>Item</x:t></x:si>` +
    `<x:si><x:r><x:t>Qty</x:t></x:r><x:r><x:rPr><x:b/></x:rPr><x:t xml:space="preserve"> on hand</x:t></x:r></x:si>` +
    `<x:si><x:t>Paper towels</x:t></x:si>` +
    `<x:si><x:t>Line one_x000D_\nLine two</x:t></x:si>` +
    `<x:si><x:t>AT&amp;T</x:t><x:rPh sb="0" eb="1"><x:t>ignored</x:t></x:rPh></x:si></x:sst>`,
  "xl/worksheets/sheet1.xml": `<x:worksheet ${NS}><x:sheetData><x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>hidden</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>`,
  "xl/worksheets/sheet2.xml":
    `<x:worksheet ${NS}><x:sheetData>` +
    `<x:row r="1" spans="1:4"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c><x:c r="D1" t="inlineStr"><x:is><x:t>Location</x:t></x:is></x:c></x:row>` +
    `<x:row r="3"><x:c r="A3" t="s"><x:v>2</x:v></x:c><x:c r="B3"><x:v>12</x:v></x:c><x:c r="D3" t="str"><x:f>A1</x:f><x:v>Closet 1 &gt; Back shelf</x:v></x:c></x:row>` +
    `<x:row r="4"><x:c r="A4" t="s"><x:v>4</x:v></x:c><x:c r="B4"><x:v>0.30000000000000004</x:v></x:c><x:c r="C4" t="b"><x:v>1</x:v></x:c><x:c r="D4" t="e"><x:v>#N/A</x:v></x:c></x:row>` +
    `<x:row><x:c t="s"><x:v>3</x:v></x:c><x:c><x:v>1.5E+3</x:v></x:c></x:row>` +
    `<x:row r="9"/>` +
    `</x:sheetData></x:worksheet>`,
});
const excelSheets = await readSpreadsheetBytes(excelLike, "From Excel.xlsx");
same(excelSheets.map((s) => s.name), ["Stock & more"], "hidden sheets are left out");
same(
  excelSheets[0]?.rows,
  [
    ["Item", "Qty on hand", "", "Location"],
    [],
    ["Paper towels", "12", "", "Closet 1 > Back shelf"],
    ["AT&T", "0.3", "TRUE"],
    ["Line one\r\nLine two", "1500"],
  ],
  "shared text, rich text, formulas, gaps, errors and numbers read as people see them",
);

// ---------------------------------------------------------------------
console.log("\nMatching columns");
same(
  matchColumns(["Item Name*", "Qty", "Where", "Supplier", "UPC", "Notes", "Random", "Cost (optional)"]),
  ["name", "quantity", "location", "vendor", "barcode", "notes", null, "cost"],
  "common headings are recognised",
);
same(matchColumns(["Name", "Item"]), ["name", null], "each field is matched to one column only");
same(matchColumns(FIELDS.map((f) => f.label)), FIELDS.map((f) => f.key), "the template's own headings all match");
same(
  matchColumns(["Item", "Low at", "Par"]),
  ["name", "reorderAt", "par"],
  "“Low at” in older files means Reorder at, and Par is its own column",
);
same(findHeaderRow([["Bermuda Club stock list"], [], ["Item", "Qty", "Location"], ["Soap", "2", "Closet 1"]]), 2, "headings below a title row are found");
same(findHeaderRow([["Soap", "2"]]), -1, "a sheet with no headings is noticed");
same(
  [parseNumber("1,200"), parseNumber("2.5"), parseNumber(""), parseNumber("-3"), parseNumber("two")],
  [1200, 2.5, null, Number.NaN, Number.NaN],
  "numbers: thousands commas are fine; negatives and words are not",
);
same([parseMoney("$12.50"), parseMoney("USD 3"), parseMoney("free")], [12.5, 3, Number.NaN], "money: $ signs and currency codes are fine");

// ---------------------------------------------------------------------
console.log("\nWorking out what an import adds");
const ctx = {
  items: [{ id: "shampoo", name: "Shampoo", barcode: "111", locationIds: ["c1back"] }],
  locations: [
    { id: "c1", fullPath: "Closet 1", name: "Closet 1" },
    { id: "c1back", fullPath: "Closet 1 › Back shelf", name: "Back shelf" },
    { id: "c2back", fullPath: "Closet 2 › Back shelf", name: "Back shelf" },
    { id: "sim2balls", fullPath: "Sim 2 › Ball storage", name: "Ball storage" },
    { id: "desk", fullPath: "Front Area › Front desk", name: "Front desk" },
  ],
  categories: [
    { id: "clean", name: "Cleaning Supplies" },
    { id: "towels", name: "Towels & Linens" },
  ],
  vendors: [{ name: "Amazon" }],
  suggestLocation: (text) => (/clset 1/i.test(text) ? "c1" : null),
  suggestCategory: (text) => (/clean/i.test(text) ? "clean" : null),
};
const HEAD = ["Item name", "Location", "Quantity", "Category", "Type", "Unit", "Other names", "Low at", "Vendor", "Cost per unit", "Barcode", "Buy link"];
const sheet = [
  HEAD, //                                                                                   row 1
  ["Toilet paper", "Closet 1 > Back shelf", "48", "cleaning supplies", "Supply", "roll", "TP, loo roll", "24", "Island Supply", "$0.85", "", "amazon.com/tp"],
  ["toilet PAPER", "Front Area › Front desk", "6"], //                                       row 3: same item, second place
  ["Golf balls", "sim 2 -> ball storage", "30", "", "Retail", "sleeve", "", "", "amazon"], // row 4
  ["Shampoo", "Closet 1 / Back shelf", "10"], //                                             row 5: already there
  ["Shampoo", "Front desk", "4"], //                                                          row 6: existing item, new place
  ["Hand towel", "Back shelf", "5", "Towels and linens"], //                                   row 7: two Back shelves
  ["Soap", "Clset 1", "3", "Cleaning stuff"], //                                               row 8: typo + unknown category
  ["Mop", "Closet 1", "two"], //                                                               row 9
  ["Bucket", "", "4"], //                                                                      row 10
  ["Bleach", "Closet 1", "2", "", "Gadget"], //                                                row 11
  ["Paper towels", "Closet 1", "", "", "", "", "", "", "", "", "1.23457E+11"], //            row 12
  ["Conditioner", "Closet 1", "3", "", "", "", "", "", "", "", "111"], //                    row 13
  [], //                                                                                       row 14
  ["", "Closet 1", "3"], //                                                                    row 15
  ["Sponge"], //                                                                               row 16: no place yet
];
const columns = matchColumns(HEAD);
const plan = planImport(sheet, columns, 0, ctx);
const byName = Object.fromEntries(plan.items.map((i) => [i.name, i]));
same(Object.keys(byName), ["Toilet paper", "Golf balls", "Shampoo", "Sponge"], "only items with at least one good row are added");
same(
  byName["Toilet paper"],
  {
    categoryId: "clean",
    itemType: "consumable",
    unit: "roll",
    aliases: ["TP", "loo roll"],
    description: null,
    orderUnit: null,
    unitsPerOrder: null,
    vendorName: "Island Supply",
    sku: null,
    url: "https://amazon.com/tp",
    cost: 0.85,
    price: null,
    barcode: null,
    notes: null,
    reorderAt: 24,
    par: null,
    existingId: null,
    name: "Toilet paper",
    row: 2,
    places: [
      { locationId: "c1back", quantity: 48, row: 2 },
      { locationId: "desk", quantity: 6, row: 3 },
    ],
  },
  "rows with the same name (any capitals) become one item in two places, with every detail",
);
same(
  [byName["Golf balls"]?.itemType, byName["Golf balls"]?.places[0]?.locationId],
  ["retail", "sim2balls"],
  "“Retail” and a path typed with -> are understood",
);
same(
  [byName.Shampoo?.existingId, byName.Shampoo?.places],
  ["shampoo", [{ locationId: "desk", quantity: 4, row: 6 }]],
  "an item already in the app only gets the new place",
);
same(byName.Sponge?.places, [], "an item with no location is added without a place");
const parRows = [["Item", "Reorder at", "Par"], ["Goldfish", "2", "4"], ["Upside down", "4", "2"]];
const parPlan = planImport(parRows, matchColumns(parRows[0]), 0, ctx);
same([parPlan.items[0]?.reorderAt, parPlan.items[0]?.par], [2, 4], "Reorder at and Par are both read");
same(
  [parPlan.items.length, parPlan.problems.map((p) => p.row)],
  [1, [3]],
  "a Par smaller than Reorder at is reported, not imported",
);
same(plan.newVendors, ["Island Supply"], "only vendors not in the app are listed as new (Amazon matched in lower case)");
same([plan.newItemCount, plan.placeCount, plan.rowsRead], [3, 4, 14], "counts for the summary");
same(
  plan.skipped.map((s) => s.row),
  [5],
  "a place the item is already in is skipped, not doubled",
);
same(
  plan.problems.map((p) => p.row),
  [7, 8, 9, 10, 11, 12, 13, 15],
  "every problem row is reported, with its row number",
);
const problem = (row) => plan.problems.find((p) => p.row === row)?.message ?? "";
check(/Back shelf.*more than one place/.test(problem(7)), "a location name used twice (two Back shelves) needs a choice", problem(7));
check(/Category “Cleaning stuff”/.test(problem(8)), "an unknown category is reported", problem(8));
check(/Quantity “two” isn't a number/.test(problem(9)), "a quantity in words is reported", problem(9));
check(/no location/.test(problem(10)), "a quantity with no location is reported", problem(10));
check(/Supply, Equipment or Retail/.test(problem(11)), "an unknown type is reported", problem(11));
check(/shortened by Excel/.test(problem(12)), "a barcode Excel turned into 1.2E+11 is caught", problem(12));
check(/already belongs to “Shampoo”/.test(problem(13)), "a barcode already in use is caught", problem(13));
check(/No item name/.test(problem(15)), "a row with no name is reported", problem(15));
same(
  plan.unmatchedLocations.map((u) => [u.key, u.kind, u.candidates]),
  [["backshelf", "several", ["c1back", "c2back"]]],
  "locations that need a choice are listed, with the places they could be",
);

console.log("\nBest guesses and choices");
const guessed = planWithSuggestions(sheet, columns, 0, ctx, { locations: {}, categories: {} });
same(
  guessed.choices,
  { locations: { backshelf: "", clset1: NEW_LOCATION }, categories: { "cleaning stuff": "clean" } },
  "a location not in the app is added by default; one used in two places waits for a pick",
);
const soap = guessed.plan.items.find((i) => i.name === "Soap");
same(
  [soap?.categoryId, soap?.places, guessed.plan.newLocations],
  ["clean", [{ locationId: "new:clset1", quantity: 3, row: 8 }], [{ key: "clset1", under: null, names: ["Clset 1"], path: "Clset 1" }]],
  "Soap goes in a new location “Clset 1”, under Cleaning Supplies",
);
same(
  guessed.plan.unmatchedLocations.find((u) => u.key === "clset1")?.suggestion,
  "c1",
  "a close match is offered as “Did you mean…”, not used on its own",
);
check(
  !guessed.plan.items.some((i) => i.name === "Hand towel") && guessed.plan.skipped.some((s) => s.row === 7),
  "no pick for a name used in two places means its rows are skipped, not guessed",
);
const meant = planWithSuggestions(sheet, columns, 0, ctx, { locations: { clset1: "c1" }, categories: {} });
same(
  [meant.plan.items.find((i) => i.name === "Soap")?.places[0]?.locationId, meant.plan.newLocations],
  ["c1", []],
  "picking “Did you mean Closet 1” puts Soap there and adds no location",
);
const picked = planWithSuggestions(sheet, columns, 0, ctx, { locations: { backshelf: "c2back" }, categories: {} });
const towel = picked.plan.items.find((i) => i.name === "Hand towel");
same([towel?.categoryId, towel?.places[0]?.locationId], ["towels", "c2back"], "a picked location is used (and “Towels and linens” matched “Towels & Linens”)");
const declined = planWithSuggestions(sheet, columns, 0, ctx, { locations: {}, categories: { "cleaning stuff": "" } });
same(declined.plan.items.find((i) => i.name === "Soap")?.categoryId, null, "choosing “No category” adds the item without one");

console.log("\nMore rules");
const twice = planImport([["Item", "Location", "Qty"], ["Mop", "Closet 1", "1"], ["mop", "closet 1", "2"]], [ "name", "location", "quantity" ], 0, ctx);
check(/Row 2 already puts Mop at Closet 1/.test(twice.problems[0]?.message ?? ""), "the same item in the same place twice is caught", JSON.stringify(twice.problems));
const known = planImport([["Item"], ["shampoo"]], ["name"], 0, ctx);
same([known.items.length, known.skipped[0]?.message], [0, "Shampoo is already in the app."], "an item already in the app with no new place is skipped");
const dupCodes = planImport([["Item", "Barcode"], ["Soap", "555"], ["Lotion", "555"]], ["name", "barcode"], 0, ctx);
check(/also used for “Soap”/.test(dupCodes.problems[0]?.message ?? ""), "two new items with the same barcode are caught", JSON.stringify(dupCodes.problems));
const titled = planImport([["Stock list"], ["Item", "Qty", "Location"], ["Soap", "2", "CLOSET 1"]], [null, null, null].map((_, i) => ["name", "quantity", "location"][i]), 1, ctx);
same(titled.items[0]?.places, [{ locationId: "c1", quantity: 2, row: 3 }], "rows are numbered as in the spreadsheet when headings aren't on row 1");

console.log("\nLocations: same words, any capitals, and new ones added");
const where = (text) => {
  const p = planWithSuggestions([["Item", "Location"], ["Thing", text]], ["name", "location"], 0, ctx, { locations: {}, categories: {} }).plan;
  return { id: p.items[0]?.places[0]?.locationId ?? null, added: p.newLocations.map((l) => [l.under, l.names]) };
};
same(where("CLOSET 1 > back SHELF").id, "c1back", "capitals don't matter");
same(where("closet1 >  Back-Shelf").id, "c1back", "nor spaces or dashes: closet1 is Closet 1");
same(where("closet 1/back shelf").id, "c1back", "a slash works between levels too");
same(where("front DESK").id, "desk", "the end of a path is enough when it's only in one place");
same(where("Front Area > Front desk").id, "desk", "the whole path works");
same(where("Closet 1 > New bin"), { id: "new:closet1>newbin", added: [["c1", ["New bin"]]] }, "a new shelf goes inside the location it names");
same(where("front desk > drawer").added, [["desk", ["Drawer"]]], "…found by the end of its path, and lower-case names get a capital");
same(where("Pool house > Towel rack").added, [[null, ["Pool house", "Towel rack"]]], "a whole new path is added at the top");
const twoSpellings = planWithSuggestions(
  [["Item", "Location"], ["Noodles", "pool house"], ["Floats", "Pool-House"]],
  ["name", "location"],
  0,
  ctx,
  { locations: {}, categories: {} },
).plan;
same(
  [twoSpellings.newLocations.length, twoSpellings.items.map((i) => i.places[0].locationId)],
  [1, ["new:poolhouse", "new:poolhouse"]],
  "two spellings of the same new location add it once",
);
const underTwo = planWithSuggestions([["Item", "Location"], ["Thing", "Back shelf > Bin"]], ["name", "location"], 0, ctx, {
  locations: {},
  categories: {},
}).plan;
same(
  [underTwo.unmatchedLocations[0]?.kind, underTwo.unmatchedLocations[0]?.candidates, underTwo.newLocations],
  ["several", ["c1back", "c2back"], []],
  "a new location inside a name used twice waits for a pick, rather than being added in the wrong place",
);
const deep = planWithSuggestions([["Item", "Location"], ["Thing", "A > B > C > D > E > F > G"]], ["name", "location"], 0, ctx, {
  locations: {},
  categories: {},
}).plan;
check(
  /7 levels deep/.test(deep.unmatchedLocations[0]?.cantCreate ?? "") && deep.items.length === 0 && deep.newLocations.length === 0,
  "a location deeper than 6 levels isn't added, and says why",
  JSON.stringify(deep.unmatchedLocations[0]),
);
const badRow = planWithSuggestions([["Item", "Location", "Qty"], ["Mop", "Garage", "lots"]], ["name", "location", "quantity"], 0, ctx, {
  locations: {},
  categories: {},
}).plan;
same(badRow.newLocations, [], "a new location is only added when an item actually goes in it");

const placed = withNewLocationIds(
  [{ ...soap, places: [{ locationId: "new:clset1", quantity: 3, row: 8 }, { locationId: "c1back", quantity: 1, row: 9 }] }],
  guessed.plan.newLocations,
  [
    { id: "old-clset", parent_id: null, name: "clset 1", created_at: "2026-01-01T00:00:00Z" },
    { id: "newer", parent_id: null, name: "Clset  1", created_at: "2026-12-18T00:00:00Z" },
    { id: "c1", parent_id: null, name: "Closet 1", created_at: "2026-01-01T00:00:00Z" },
  ],
);
same(
  placed[0].places.map((p) => p.locationId),
  ["old-clset", "c1back"],
  "after adding, new locations get their real ids, found the way the database looks (oldest of the same name)",
);
let missing = "";
try {
  withNewLocationIds([soap], guessed.plan.newLocations, []);
} catch (e) {
  missing = e.message;
}
check(/Couldn't find the new location “Clset 1”/.test(missing), "a new location that can't be found stops the import", missing);
same(newLocationPayload(guessed.plan.newLocations), [{ under: null, names: ["Clset 1"], description: null }], "what's sent to add the locations");

const payload = importPayload([byName["Toilet paper"], byName.Shampoo]);
same(
  Object.keys(payload[0]),
  [
    "existing_item_id", "name", "category_id", "item_type", "unit", "aliases", "description", "order_unit", "units_per_order",
    "vendor_name", "vendor_sku", "purchase_url", "retail_price", "barcode", "notes", "unit_cost", "par_level", "restock_to", "places",
  ],
  "what's sent to the database has every field it expects",
);
same(
  [payload[0].places, payload[1].existing_item_id],
  [[{ location_id: "c1back", quantity: 48 }, { location_id: "desk", quantity: 6 }], "shampoo"],
  "places and existing items are sent as the database expects",
);

// ---------------------------------------------------------------------
console.log("\nWorking out what a location import adds");
const lctx = {
  locations: [
    { id: "club", name: "Clubhouse", fullPath: "Clubhouse", depth: 1 },
    { id: "c1", name: "Closet 1", fullPath: "Clubhouse › Closet 1", depth: 2 },
    { id: "fa", name: "Front Area", fullPath: "Front Area", depth: 1 },
    { id: "fd", name: "Front desk", fullPath: "Front Area › Front desk", depth: 2 },
    { id: "s1", name: "Sim 1", fullPath: "Sim 1", depth: 1 },
    { id: "s1b", name: "Ball storage", fullPath: "Sim 1 › Ball storage", depth: 2 },
    { id: "s2", name: "Sim 2", fullPath: "Sim 2", depth: 1 },
    { id: "s2b", name: "Ball storage", fullPath: "Sim 2 › Ball storage", depth: 2 },
  ],
};
same(
  matchLocationColumns(LOCATION_FIELDS.map((f) => f.label)),
  LOCATION_FIELDS.map((f) => f.key),
  "the locations template's own headings all match",
);
same(matchLocationColumns(["Level1", "Location", "Notes"]), ["level1", "path", "description"], "common location headings are recognised");

const LHEAD = ["Level 1", "Level 2", "Level 3", "Description"];
const lsheet = [
  LHEAD, //                                                    row 1
  ["Clubhouse", "Closet 1", "Top shelf", "Spare towels"], //   row 2: new, inside a closet already in the app
  ["", "", "Bottom shelf"], //                                 row 3: blanks on the left repeat row 2
  ["", "Closet 2"], //                                         row 4
  ["Pool house"], //                                           row 5: new top level
  ["", "Towel cupboard", "", "By the door"], //                row 6
  ["clubhouse", "closet 1"], //                                row 7: already in the app
  ["Front desk", "Drawer"], //                                 row 8: Front desk is only further down (once)
  ["Ball storage", "Bin"], //                                  row 9: …or in two places
  ["Clubhouse", "", "Shelf"], //                               row 10: gap
  ["", "Stray"], //                                            row 11: the row above has a problem
  ["Pool house", "A > B"], //                                  row 12
  [], //                                                       row 13
  ["Clubhouse", "Closet 1", "Top shelf"], //                   row 14: same as row 2
  ["", "", "", "Only a description"], //                       row 15
  ["x".repeat(81)], //                                         row 16
];
const lcols = matchLocationColumns(LHEAD);
const lplan = planLocationImport(lsheet, lcols, 0, lctx);
const newPaths = (p) => p.locations.filter((l) => !l.existingId).map((l) => l.names.join(" › "));
same(
  newPaths(lplan),
  [
    "Clubhouse › Closet 1 › Top shelf",
    "Clubhouse › Closet 1 › Bottom shelf",
    "Clubhouse › Closet 2",
    "Pool house",
    "Pool house › Towel cupboard",
    "Front Area › Front desk › Drawer",
  ],
  "new locations, parents first: outline-style rows, new top levels, and a name found further down",
);
same([lplan.newCount, lplan.existingCount, lplan.rowsRead], [6, 1, 14], "counts for the summary");
same(lplan.problems.map((p) => p.row), [10, 11, 12, 15, 16], "every problem row is reported");
const lproblem = (row) => lplan.problems.find((p) => p.row === row)?.message ?? "";
check(/Level 2 is blank but Level 3 isn't/.test(lproblem(10)), "a gap between levels is caught", lproblem(10));
check(/row 10 above has a problem/.test(lproblem(11)), "blanks on the left never build on a row with a problem", lproblem(11));
check(/can't include “>”/.test(lproblem(12)), "a > inside a level is caught", lproblem(12));
check(/No location name/.test(lproblem(15)), "a row with only a description is caught", lproblem(15));
check(/longer than 80/.test(lproblem(16)), "a name over 80 characters is caught", lproblem(16));
same(lplan.skipped.map((s) => s.row), [9, 14], "an unanswered choice between two places, and a repeated row, are skipped");
same(
  lplan.starts.map((q) => [q.key, q.suggestion, q.options.length]),
  [["front desk", "fd", 1], ["ball storage", "", 2]],
  "names only found further down are asked about, with the only match picked",
);
same(
  locationImportPayload(lplan.locations),
  [
    { under: "c1", names: ["Top shelf"], description: "Spare towels" },
    { under: "c1", names: ["Bottom shelf"], description: null },
    { under: "club", names: ["Closet 2"], description: null },
    { under: null, names: ["Pool house"], description: null },
    { under: null, names: ["Pool house", "Towel cupboard"], description: "By the door" },
    { under: "fd", names: ["Drawer"], description: null },
  ],
  "each new location is sent as its path below the nearest one already in the app",
);
const lchosen = planLocationImport(lsheet, lcols, 0, lctx, { "ball storage": "s2b", "front desk": NEW_TOP_LEVEL });
const chosenPaths = newPaths(lchosen);
check(
  chosenPaths.includes("Sim 2 › Ball storage › Bin") && chosenPaths.includes("Front desk › Drawer") && !chosenPaths.includes("Front Area › Front desk › Drawer"),
  "the person's choices are used (inside Sim 2's Ball storage; Front desk as a new top level)",
  JSON.stringify(chosenPaths),
);

const psheet = [
  ["Location", "Notes"],
  ["Gym > Rack", "By the door"],
  ["Gym >  > Rack"],
  ["Clubhouse › Closet 1 › A › B › C › D › E"],
  ["front area -> FRONT DESK"],
];
const pplan = planLocationImport(psheet, matchLocationColumns(psheet[0]), 0, lctx);
same([newPaths(pplan), pplan.existingCount], [["Gym", "Gym › Rack"], 1], "whole paths in one column work too (and match any capitals)");
check(/empty part/.test(pplan.problems[0]?.message ?? ""), "a path with an empty part is caught", JSON.stringify(pplan.problems));
check(/7 levels deep/.test(pplan.problems[1]?.message ?? ""), "a path more than 6 levels deep is caught", JSON.stringify(pplan.problems));
const orphan = planLocationImport([LHEAD, ["", "Shelf"]], lcols, 0, lctx);
check(/no row above/.test(orphan.problems[0]?.message ?? ""), "a first row with Level 1 blank is caught", JSON.stringify(orphan.problems));

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
