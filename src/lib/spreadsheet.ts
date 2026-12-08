/**
 * Spreadsheet files, with no extra libraries:
 *   - reads Excel (.xlsx) and CSV files into plain rows of text
 *   - writes Excel (.xlsx) files
 *
 * An .xlsx file is a zip of small XML files. Browsers can unzip and zip
 * ("DecompressionStream" / "CompressionStream"), so all this file does is find
 * the right parts and read or write the cells.
 *
 * No imports, so scripts/test-spreadsheets.mjs can test it directly.
 */

export type Sheet = { name: string; rows: string[][] };

/** A problem with the file itself, explained in plain words. */
export class SpreadsheetError extends Error {}

const MAX_FILE_BYTES = 10 * 1024 * 1024;

/* =====================================================================
 * Reading
 * =================================================================== */

/** Reads an .xlsx or .csv file the person picked. */
export async function readSpreadsheetFile(file: File): Promise<Sheet[]> {
  if (file.size > MAX_FILE_BYTES) throw new SpreadsheetError("That file is over 10 MB. Split it into smaller files.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  return readSpreadsheetBytes(bytes, file.name);
}

export async function readSpreadsheetBytes(bytes: Uint8Array, fileName: string): Promise<Sheet[]> {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase() ?? "";
  // "PK": a zip, so an Excel workbook (or another zip-based format).
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    if (ext === "numbers") throw new SpreadsheetError(NUMBERS_HELP);
    if (ext === "ods") throw new SpreadsheetError(SAVE_AS_XLSX);
    return readXlsx(bytes);
  }
  // Old binary Excel (.xls), or a workbook protected with a password.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    throw new SpreadsheetError(
      "This is an older Excel file (.xls) or it has a password. In Excel, remove any password, then choose File › Save As › Excel Workbook (.xlsx) and try again.",
    );
  }
  if (ext === "xlsx" || ext === "xlsm") throw new SpreadsheetError("This Excel file seems damaged. Open it in Excel, save it again, and retry.");
  if (ext === "xls") throw new SpreadsheetError(SAVE_AS_XLSX);
  if (ext === "numbers") throw new SpreadsheetError(NUMBERS_HELP);
  const text = decodeText(bytes);
  if (text.includes("\u0000")) throw new SpreadsheetError("That isn't a spreadsheet file. Choose an Excel (.xlsx) or CSV file.");
  const name = fileName.replace(/\.[^.]+$/, "") || "Sheet1";
  return [{ name, rows: parseCsv(text) }];
}

const SAVE_AS_XLSX = "Save the file as an Excel Workbook (.xlsx) first, then try again.";
const NUMBERS_HELP = "This is a Numbers file. In Numbers, choose File › Export To › Excel, then import that file.";

/* ---------- CSV ---------- */

/** Text from a CSV file saved by Excel, Google Sheets, Numbers… in whatever encoding it used. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Older Excel "CSV (Comma delimited)" on Windows saves in this encoding.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Comma, semicolon (European Excel) or tab separated text → rows of cells. */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let fieldStarted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && !fieldStarted) {
      quoted = true;
      fieldStarted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
      fieldStarted = false;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      fieldStarted = false;
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (fieldStarted || field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return trimEmptyRows(rows);
}

function detectDelimiter(text: string): string {
  let firstLine = "";
  let quoted = false;
  for (const ch of text.slice(0, 5000)) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && (ch === "\n" || ch === "\r")) break;
    if (!quoted) firstLine += ch;
  }
  const counts = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length - 1] as const);
  const best = counts.reduce((a, b) => (b[1] > a[1] ? b : a));
  return best[1] > 0 ? best[0] : ",";
}

function trimEmptyRows(rows: string[][]): string[][] {
  let end = rows.length;
  while (end > 0 && rows[end - 1].every((c) => !c.trim())) end--;
  return rows.slice(0, end);
}

/* ---------- XLSX ---------- */

type ZipEntry = { method: number; compressedSize: number; dataStart: number };

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** The files inside a zip, found through its table of contents at the end. */
function zipEntries(bytes: Uint8Array): Map<string, ZipEntry> {
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (u32(bytes, i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new SpreadsheetError("This Excel file seems damaged. Open it in Excel, save it again, and retry.");
  const total = u16(bytes, end + 10);
  let p = u32(bytes, end + 16);
  const entries = new Map<string, ZipEntry>();
  const utf8 = new TextDecoder();
  for (let n = 0; n < total; n++) {
    if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) {
      throw new SpreadsheetError("This Excel file seems damaged. Open it in Excel, save it again, and retry.");
    }
    const method = u16(bytes, p + 10);
    const compressedSize = u32(bytes, p + 20);
    const nameLength = u16(bytes, p + 28);
    const extraLength = u16(bytes, p + 30);
    const commentLength = u16(bytes, p + 32);
    const local = u32(bytes, p + 42);
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLength)).replace(/\\/g, "/");
    if (u32(bytes, local) === 0x04034b50) {
      const dataStart = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
      entries.set(name.toLowerCase(), { method, compressedSize, dataStart });
    }
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new SpreadsheetError("This browser can't open Excel files. Update it, or save the sheet as CSV and import that.");
  }
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Reads an Excel workbook: every visible sheet, as rows of text. */
export async function readXlsx(bytes: Uint8Array): Promise<Sheet[]> {
  const entries = zipEntries(bytes);
  const utf8 = new TextDecoder();
  const read = async (path: string): Promise<string | null> => {
    const entry = entries.get(path.toLowerCase());
    if (!entry) return null;
    const raw = bytes.subarray(entry.dataStart, entry.dataStart + entry.compressedSize);
    if (entry.method === 0) return utf8.decode(raw);
    if (entry.method === 8) return utf8.decode(await inflateRaw(raw));
    throw new SpreadsheetError("This Excel file uses an unusual format. Open it in Excel, save it again, and retry.");
  };

  // The package says where the workbook is (almost always xl/workbook.xml).
  let workbookPath = "xl/workbook.xml";
  for (const rel of relationships((await read("_rels/.rels")) ?? "")) {
    if (rel.type.endsWith("/officeDocument")) workbookPath = resolvePath("", rel.target);
  }
  const workbook = await read(workbookPath);
  if (!workbook) throw new SpreadsheetError(SAVE_AS_XLSX);
  const dir = workbookPath.slice(0, workbookPath.lastIndexOf("/") + 1);
  const rels = relationships((await read(`${dir}_rels/${workbookPath.slice(dir.length)}.rels`)) ?? "");
  const byId = new Map(rels.map((r) => [r.id, r]));

  const sharedPath = rels.find((r) => r.type.endsWith("/sharedStrings"))?.target;
  const shared = parseSharedStrings((await read(sharedPath ? resolvePath(dir, sharedPath) : `${dir}sharedStrings.xml`)) ?? "");

  const sheets: (Sheet & { hidden: boolean })[] = [];
  for (const m of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*?)\/?>/g)) {
    const attrs = m[1];
    const relId = /(?:^|\s)[\w-]+:id\s*=\s*"([^"]*)"/.exec(attrs)?.[1];
    const target = relId ? byId.get(relId)?.target : undefined;
    const xml = target ? await read(resolvePath(dir, target)) : null;
    if (xml === null) continue;
    const state = attr(attrs, "state");
    sheets.push({
      name: attr(attrs, "name") ?? `Sheet${sheets.length + 1}`,
      rows: trimEmptyRows(parseWorksheet(xml, shared)),
      hidden: state === "hidden" || state === "veryHidden",
    });
  }
  const visible = sheets.filter((s) => !s.hidden);
  const result = (visible.length ? visible : sheets).map(({ name, rows }) => ({ name, rows }));
  if (!result.length) throw new SpreadsheetError("No sheets were found in this file.");
  return result;
}

function relationships(xml: string): { id: string; target: string; type: string }[] {
  return [...xml.matchAll(/<(?:\w+:)?Relationship\b([^>]*?)\/?>/g)].map((m) => ({
    id: attr(m[1], "Id") ?? "",
    target: attr(m[1], "Target") ?? "",
    type: attr(m[1], "Type") ?? "",
  }));
}

function resolvePath(dir: string, target: string): string {
  const parts = (target.startsWith("/") ? target.slice(1) : dir + target).split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}

function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? decodeXml(m[1] ?? m[2] ?? "") : undefined;
}

function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity: string) => {
    const e = entity.toLowerCase();
    if (e === "amp") return "&";
    if (e === "lt") return "<";
    if (e === "gt") return ">";
    if (e === "quot") return '"';
    if (e === "apos") return "'";
    const code = e.startsWith("#x") ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : "";
  });
}

/** Excel writes some characters as _x000D_ (here, a line break). */
const unescapeExcel = (text: string) => text.replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** All the text runs inside a cell or shared string, ignoring phonetic guides. */
function textOf(xml: string): string {
  const clean = xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "");
  let text = "";
  for (const m of clean.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)) text += m[1];
  return unescapeExcel(decodeXml(text));
}

function parseSharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => (m[1] ? textOf(m[1]) : ""));
}

/** "B" → 1, "AA" → 26 */
function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Numbers as people typed them: 12 not 12.0, 0.3 not 0.30000000000000004. */
function numberText(raw: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (Number.isInteger(n)) return Math.abs(n) < 1e21 ? n.toFixed(0) : String(n);
  return String(Number(n.toPrecision(12)));
}

function parseWorksheet(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  let nextRow = 0;
  for (const row of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const r = Number(attr(row[1], "r"));
    const rowIndex = Number.isInteger(r) && r > 0 ? r - 1 : nextRow;
    nextRow = rowIndex + 1;
    if (!row[2]) continue;
    const cells: string[] = [];
    let nextCol = 0;
    for (const cell of row[2].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = attr(cell[1], "r");
      const col = ref ? columnIndex(ref) : nextCol;
      nextCol = col + 1;
      const value = cellValue(attr(cell[1], "t"), cell[2] ?? "", shared);
      if (value !== "") cells[col] = value;
    }
    rows[rowIndex] = Array.from(cells, (v) => v ?? "");
  }
  return Array.from(rows, (r) => r ?? []);
}

function cellValue(type: string | undefined, inner: string, shared: string[]): string {
  const v = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner)?.[1];
  switch (type) {
    case "s":
      return v === undefined ? "" : (shared[Number(v)] ?? "");
    case "inlineStr":
      return textOf(inner);
    case "str":
      return v === undefined ? "" : unescapeExcel(decodeXml(v));
    case "b":
      return v === undefined ? "" : v.trim() === "1" ? "TRUE" : "FALSE";
    case "e":
      return ""; // #N/A, #REF! and other formula errors count as empty
    case "d":
      return v === undefined ? "" : decodeXml(v);
    default:
      return v === undefined ? "" : numberText(decodeXml(v).trim());
  }
}

/* =====================================================================
 * Writing
 * =================================================================== */

export type WriteColumn = {
  header: string;
  /** Width in characters. */
  width?: number;
  /** Keep as text in Excel (barcodes: no lost leading zeros, no 1.2E+11). */
  text?: boolean;
  /** Wrap long text onto several lines. */
  wrap?: boolean;
};
export type WriteCell = string | number | null | undefined;
export type WriteSheet = { name: string; columns: WriteColumn[]; rows: WriteCell[][] };

const STYLE = { normal: 0, header: 1, text: 2, wrap: 3 } as const;

/** Builds an Excel workbook: a bold, frozen header row on every sheet. */
export async function buildXlsx(sheets: WriteSheet[]): Promise<Uint8Array> {
  const names = uniqueSheetNames(sheets.map((s) => s.name));
  const encoder = new TextEncoder();
  const files: [string, string][] = [
    ["[Content_Types].xml", contentTypes(sheets.length)],
    ["_rels/.rels", ROOT_RELS],
    ["xl/workbook.xml", workbookXml(names)],
    ["xl/_rels/workbook.xml.rels", workbookRels(sheets.length)],
    ["xl/styles.xml", STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, worksheetXml(s, i === 0)]),
  ];
  return zip(files.map(([name, xml]) => [name, encoder.encode(xml)]));
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";

const ROOT_RELS =
  XML_HEAD +
  `<Relationships xmlns="${PKG_REL_NS}"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

const STYLES =
  XML_HEAD +
  `<styleSheet xmlns="${MAIN_NS}">` +
  `<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>` +
  `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FFF4EDE6"/><bgColor indexed="64"/></patternFill></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="4">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` +
  `<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>` +
  `</cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
  `</styleSheet>`;

function contentTypes(sheetCount: number): string {
  const sheets = Array.from(
    { length: sheetCount },
    (_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join("");
  return (
    XML_HEAD +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    sheets +
    `</Types>`
  );
}

function workbookXml(names: string[]): string {
  const sheets = names.map((name, i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
  return XML_HEAD + `<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><bookViews><workbookView/></bookViews><sheets>${sheets}</sheets></workbook>`;
}

function workbookRels(sheetCount: number): string {
  const sheets = Array.from(
    { length: sheetCount },
    (_, i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
  ).join("");
  return (
    XML_HEAD +
    `<Relationships xmlns="${PKG_REL_NS}">${sheets}<Relationship Id="rId${sheetCount + 1}" Type="${REL_NS}/styles" Target="styles.xml"/></Relationships>`
  );
}

/** Sheet names: at most 31 characters, none of []:*?/\ and no repeats. */
function uniqueSheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    const base = raw.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || `Sheet${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 28)} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
}

function columnLetters(index: number): string {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function escapeXml(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function worksheetXml(sheet: WriteSheet, selected: boolean): string {
  const cols = sheet.columns
    .map((c, i) => {
      const style = c.text ? ` style="${STYLE.text}"` : c.wrap ? ` style="${STYLE.wrap}"` : "";
      return `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 16}" customWidth="1"${style}/>`;
    })
    .join("");
  const cell = (value: WriteCell, col: number, row: number, style: number) => {
    if (value === null || value === undefined || value === "") return "";
    const ref = `${columnLetters(col)}${row}`;
    const s = style ? ` s="${style}"` : "";
    if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"${s}><v>${value}</v></c>`;
    const text = escapeXml(String(value).slice(0, 32_767));
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
  };
  const header = `<row r="1">${sheet.columns.map((c, i) => cell(c.header, i, 1, STYLE.header)).join("")}</row>`;
  const body = sheet.rows
    .map((values, r) => {
      const cells = values
        .map((v, i) => {
          const column = sheet.columns[i];
          return cell(v, i, r + 2, column?.text ? STYLE.text : column?.wrap ? STYLE.wrap : STYLE.normal);
        })
        .join("");
      return `<row r="${r + 2}">${cells}</row>`;
    })
    .join("");
  return (
    XML_HEAD +
    `<worksheet xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">` +
    `<sheetViews><sheetView workbookViewId="0"${selected ? ' tabSelected="1"' : ""}>` +
    `<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    (cols ? `<cols>${cols}</cols>` : "") +
    `<sheetData>${header}${body}</sheetData>` +
    `</worksheet>`
  );
}

/* ---------- Zip ---------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

async function zip(files: [string, Uint8Array][]): Promise<Uint8Array> {
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;

  for (const [name, data] of files) {
    const nameBytes = encoder.encode(name);
    const crc = crc32(data);
    const packed = await deflateRaw(data);
    const compressed = packed && packed.length < data.length;
    const body = compressed ? packed : data;
    const method = compressed ? 8 : 0;

    const local = new Uint8Array(30 + nameBytes.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x0800, true); // names are UTF-8
    l.setUint16(8, method, true);
    l.setUint16(10, dosTime, true);
    l.setUint16(12, dosDate, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, body.length, true);
    l.setUint32(22, data.length, true);
    l.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);

    const entry = new Uint8Array(46 + nameBytes.length);
    const c = new DataView(entry.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, method, true);
    c.setUint16(12, dosTime, true);
    c.setUint16(14, dosDate, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, body.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, nameBytes.length, true);
    c.setUint32(42, offset, true);
    entry.set(nameBytes, 46);

    parts.push(local, body);
    directory.push(entry);
    offset += local.length + body.length;
  }

  const directorySize = directory.reduce((sum, d) => sum + d.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, directorySize, true);
  e.setUint32(16, offset, true);

  const all = [...parts, ...directory, end];
  const out = new Uint8Array(all.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/* ---------- Saving a file ---------- */

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Starts a download of a file made in the browser. */
export function downloadFile(bytes: Uint8Array, fileName: string, type = XLSX_TYPE): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
