import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CircleCheck, CircleX, Download, FileSpreadsheet, TriangleAlert, Upload } from "lucide-react";
import { BackLink } from "./ManageHomePage";
import { inputClasses } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { buttonClasses, Card, PageHeader } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import { buildImportTemplate, buildInventoryExport, TEMPLATE_SHEET } from "../../lib/exportItems";
import {
  clean,
  FIELDS,
  findHeaderRow,
  importPayload,
  matchColumns,
  planWithSuggestions,
  type Choices,
  type FieldKey,
  type ImportContext,
  type ImportPlan,
  type RowNote,
} from "../../lib/importItems";
import { ITEM_TYPE_LABELS, qtyWithUnit } from "../../lib/items";
import { useInventory, useVendors } from "../../lib/queries";
import { itemSearcher } from "../../lib/search";
import { downloadFile, readSpreadsheetFile, SpreadsheetError, type Sheet } from "../../lib/spreadsheet";
import { friendlyError, must, supabase } from "../../lib/supabase";

/** Items sent to the database per step. Each step is saved completely or not at all. */
const BATCH_SIZE = 100;

export function SpreadsheetsPage() {
  return (
    <div>
      <BackLink />
      <PageHeader
        eyebrow="Manage"
        title="Spreadsheets"
        description="Add many items at once from an Excel file, or download everything to keep a copy or share it."
      />
      <div className="flex flex-col gap-10">
        <Downloads />
        <Importer />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------
 * Downloads
 * ------------------------------------------------------------------- */

function Downloads() {
  const { currentSite } = useAuth();
  const inv = useInventory();
  const toast = useToast();
  const [busy, setBusy] = useState<"everything" | "template" | null>(null);

  async function download(kind: "everything" | "template") {
    if (!currentSite) return;
    setBusy(kind);
    try {
      const file =
        kind === "everything"
          ? await buildInventoryExport(currentSite)
          : await buildImportTemplate(currentSite, inv.locations, inv.categories);
      downloadFile(file.bytes, file.fileName);
    } catch (e) {
      toast(friendlyError(e), "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="downloads-heading">
      <h2 id="downloads-heading" className="mb-4 font-display text-2xl font-semibold text-ink">
        Download
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
        <DownloadCard
          title="Everything"
          text="Every item, where it's kept and how many, plus a sheet of totals. Opens in Excel, Numbers or Google Sheets."
          button="Download everything"
          busy={busy === "everything"}
          disabled={busy !== null || !currentSite}
          onClick={() => download("everything")}
        />
        <DownloadCard
          title="Import template"
          text="A blank sheet with the right columns, how to fill it in, and your location and category names to copy from."
          button="Download the template"
          busy={busy === "template"}
          disabled={busy !== null || !currentSite || inv.isPending}
          onClick={() => download("template")}
        />
      </div>
    </section>
  );
}

function DownloadCard(props: {
  title: string;
  text: string;
  button: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Card className="flex flex-col">
      <span className="flex size-11 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
        <FileSpreadsheet aria-hidden className="size-5" strokeWidth={1.75} />
      </span>
      <p className="mt-4 font-medium text-ink">{props.title}</p>
      <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-muted">{props.text}</p>
      <button
        type="button"
        onClick={props.onClick}
        disabled={props.disabled}
        className={buttonClasses("secondary", "md", "mt-4 self-start")}
      >
        <Download aria-hidden className="size-4" />
        {props.busy ? "Preparing…" : props.button}
      </button>
    </Card>
  );
}

/* ---------------------------------------------------------------------
 * Import: choose a file
 * ------------------------------------------------------------------- */

type LoadedFile = { name: string; sheets: Sheet[]; loadedAt: number };

function Importer() {
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  async function choose(picked: File | undefined) {
    if (!picked) return;
    setReading(true);
    setError(null);
    try {
      const sheets = await readSpreadsheetFile(picked);
      if (!sheets.some((s) => s.rows.length)) throw new SpreadsheetError("That file is empty.");
      setFile({ name: picked.name, sheets, loadedAt: Date.now() });
    } catch (e) {
      setError(e instanceof SpreadsheetError ? e.message : friendlyError(e));
    } finally {
      setReading(false);
      // Lets the same file be chosen again after it's been fixed.
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <section aria-labelledby="import-heading">
      <h2 id="import-heading" className="mb-4 scroll-mt-24 font-display text-2xl font-semibold text-ink">
        Import items
      </h2>
      {error && (
        <p role="alert" className="mb-4 max-w-3xl rounded-xl bg-out-tint px-4 py-3 text-sm text-out">
          {error}
        </p>
      )}
      {file ? (
        <ImportReview
          key={file.loadedAt}
          file={file}
          onChooseAnother={() => inputRef.current?.click()}
          onReset={() => {
            setFile(null);
            setError(null);
          }}
        />
      ) : (
        <Card className="max-w-3xl">
          <ol className="flex flex-col gap-3 text-sm leading-relaxed text-ink">
            <Step n={1}>Download the template above and open it in Excel, Numbers or Google Sheets.</Step>
            <Step n={2}>
              Fill in one row for each item in each place. Only the item name is required; everything else can be added
              later.
            </Step>
            <Step n={3}>Save it as an Excel file (.xlsx) or CSV and choose it here.</Step>
          </ol>
          <p className="mt-4 text-sm leading-relaxed text-ink-muted">
            Nothing is saved until you've checked what will be added. Items already in the app are never changed, and
            importing the same file twice never adds anything twice.
          </p>
          <div className="mt-5">
            <label htmlFor={inputId} className={buttonClasses("primary", "md", "cursor-pointer")}>
              <Upload aria-hidden className="size-4" />
              {reading ? "Reading the file…" : "Choose a file"}
            </label>
          </div>
        </Card>
      )}
      {/* One file input for both "Choose a file" and "Choose a different file". */}
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
        className="sr-only"
        tabIndex={-1}
        disabled={reading}
        onChange={(e) => choose(e.target.files?.[0])}
      />
    </section>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-lagoon-tint text-xs font-semibold text-lagoon">
        {n}
      </span>
      <span>{children}</span>
    </li>
  );
}

/* ---------------------------------------------------------------------
 * Import: check, then save
 * ------------------------------------------------------------------- */

/** The sheet to start on: the template's, else the first with recognisable column names, else the first with anything. */
function defaultSheet(sheets: Sheet[]): number {
  const template = sheets.findIndex((s) => s.name === TEMPLATE_SHEET && s.rows.length > 1);
  if (template >= 0) return template;
  const withHeader = sheets.findIndex((s) => findHeaderRow(s.rows) >= 0 && s.rows.length > 1);
  if (withHeader >= 0) return withHeader;
  return Math.max(0, sheets.findIndex((s) => s.rows.length > 0));
}

/** How many columns the sheet uses. */
const sheetWidth = (sheet: Sheet) => sheet.rows.slice(0, 1000).reduce((w, r) => Math.max(w, r.length), 0);

function initialColumns(sheet: Sheet): (FieldKey | null)[] {
  const header = findHeaderRow(sheet.rows);
  const width = sheetWidth(sheet);
  if (header < 0) return Array<FieldKey | null>(width).fill(null);
  const row = sheet.rows[header];
  return matchColumns(Array.from({ length: width }, (_, i) => row[i] ?? ""));
}

/** 0 → A, 25 → Z, 26 → AA */
function columnLetter(index: number): string {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

type Outcome = { items: number; places: number; vendors: number; error: string | null };
const EMPTY_CHOICES: Choices = { locations: {}, categories: {} };

function ImportReview(props: { file: LoadedFile; onChooseAnother: () => void; onReset: () => void }) {
  const { currentSite } = useAuth();
  const queryClient = useQueryClient();
  const inv = useInventory();
  const vendors = useVendors();
  const { sheets } = props.file;

  const [sheetIndex, setSheetIndex] = useState(() => defaultSheet(sheets));
  const sheet = sheets[sheetIndex];
  const headerRow = useMemo(() => findHeaderRow(sheet.rows), [sheet]);
  const [columns, setColumns] = useState(() => initialColumns(sheet));
  const [picked, setPicked] = useState<Choices>(EMPTY_CHOICES);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  function changeSheet(index: number) {
    setSheetIndex(index);
    setColumns(initialColumns(sheets[index]));
    setPicked(EMPTY_CHOICES);
  }

  /** Each field goes in one column: choosing it here takes it off any other column. */
  function changeColumn(index: number, field: FieldKey | null) {
    setColumns((cols) => cols.map((f, i) => (i === index ? field : f === field ? null : f)));
  }

  const activeCategories = useMemo(() => inv.categories.filter((c) => !c.is_archived), [inv.categories]);
  const ctx = useMemo<ImportContext>(() => {
    const searchCategories = itemSearcher(activeCategories, (c) => ({ name: c.name, aliases: [], codes: [], places: [] }));
    return {
      items: inv.items.map((i) => ({
        id: i.id,
        name: i.name,
        barcode: i.barcode,
        locationIds: i.places.map((p) => p.locationId),
      })),
      locations: inv.locations.map((l) => ({ id: l.id, fullPath: l.full_path, name: l.name })),
      categories: activeCategories.map((c) => ({ id: c.id, name: c.name })),
      vendors: vendors.data ?? [],
      // Only guess when there's exactly one likely match: "Clset 2" → Closet 2, but "Ball storage"
      // (in five places) is left for the person to pick.
      suggestLocation: (text) => {
        const found = inv.searchLocations(text, 2);
        return found.length === 1 ? found[0].id : null;
      },
      suggestCategory: (text) => {
        const found = searchCategories(text, 2);
        return found.length === 1 ? found[0].item.id : null;
      },
    };
  }, [inv.items, inv.locations, inv.searchLocations, activeCategories, vendors.data]);

  const ready = !inv.isPending && !vendors.isPending;
  const hasNames = columns.includes("name");
  const result = useMemo(
    () => (ready && hasNames ? planWithSuggestions(sheet.rows, columns, headerRow, ctx, picked) : null),
    [ready, hasNames, sheet, columns, headerRow, ctx, picked],
  );

  async function runImport(plan: ImportPlan) {
    if (!currentSite) return;
    const total = plan.items.length;
    const done: Outcome = { items: 0, places: 0, vendors: 0, error: null };
    setProgress({ done: 0, total });
    // The page gets much shorter, so bring the progress bar into view.
    document.getElementById("import-heading")?.scrollIntoView({ block: "start" });
    try {
      for (let start = 0; start < total; start += BATCH_SIZE) {
        const batch = plan.items.slice(start, start + BATCH_SIZE);
        const saved = must(
          await supabase!.rpc("import_items", { p_site_id: currentSite.id, p_items: importPayload(batch) }),
        ) as { items: number; places: number; vendors: number };
        done.items += saved.items;
        done.places += saved.places;
        done.vendors += saved.vendors;
        setProgress({ done: Math.min(start + BATCH_SIZE, total), total });
      }
    } catch (e) {
      done.error = importError(e);
    }
    // Refresh everything an import touches, so the review (and the rest of the app) sees what's now saved.
    await Promise.all(
      ["items", "vendors", "site-history", "item-costs"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
    );
    setProgress(null);
    setOutcome(done);
  }

  const fileCard = (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
          <FileSpreadsheet aria-hidden className="size-5" strokeWidth={1.75} />
        </span>
        {/* basis-40: on a phone the button wraps to its own line rather than squeezing the file name. */}
        <span className="min-w-0 flex-1 basis-40">
          <span className="block truncate font-medium text-ink">{props.file.name}</span>
          <span className="block text-sm text-ink-muted">
            {sheets.length === 1 ? "1 sheet" : `${sheets.length} sheets`}
          </span>
        </span>
        {!progress && (
          <button type="button" onClick={props.onChooseAnother} className={buttonClasses("secondary", "md")}>
            Choose a different file
          </button>
        )}
      </div>
      {sheets.length > 1 && !progress && !outcome && (
        <div className="mt-4 max-w-md">
          <label htmlFor="import-sheet" className="mb-1.5 block text-sm font-medium text-ink">
            Sheet to import
          </label>
          <select
            id="import-sheet"
            value={sheetIndex}
            onChange={(e) => changeSheet(Number(e.target.value))}
            className={inputClasses}
          >
            {sheets.map((s, i) => (
              <option key={i} value={i}>
                {s.name} ({s.rows.length === 1 ? "1 row" : `${s.rows.length.toLocaleString()} rows`})
              </option>
            ))}
          </select>
        </div>
      )}
    </Card>
  );

  if (progress) {
    const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        {fileCard}
        <Card>
          <p className="font-medium text-ink">
            Adding items… {progress.done.toLocaleString()} of {progress.total.toLocaleString()}
          </p>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label="Import progress"
            className="mt-3 h-2 overflow-hidden rounded-full bg-sand-deep"
          >
            <div className="h-full rounded-full bg-lagoon transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-3 text-sm text-ink-muted">Keep this page open until it finishes.</p>
        </Card>
      </div>
    );
  }

  if (outcome) {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        {fileCard}
        <ImportOutcome
          outcome={outcome}
          leftOut={result?.plan.problems.length ?? 0}
          onBack={() => setOutcome(null)}
          onReset={props.onReset}
        />
      </div>
    );
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {fileCard}
      <ColumnsCard
        sheet={sheet}
        headerRow={headerRow}
        columns={columns}
        onChange={changeColumn}
        key={sheetIndex}
      />
      {!hasNames ? (
        <Notice tone="warning" title="Which column has the item names?">
          Under Columns, pick “Item name” for the column that has them. It's the one thing every row needs.
        </Notice>
      ) : !result ? (
        <p className="text-sm text-ink-muted">Checking the file…</p>
      ) : (
        <PlanReview
          plan={result.plan}
          choices={result.choices}
          hasLocations={columns.includes("location")}
          locations={inv.locations}
          categories={activeCategories}
          onPick={(kind, key, value) => setPicked((p) => ({ ...p, [kind]: { ...p[kind], [key]: value } }))}
          onImport={() => runImport(result.plan)}
        />
      )}
    </div>
  );
}

/** Messages from import_items that name the item it stopped at: fixable in the file. */
const ITEM_PROBLEM = /^(Couldn't add|There's already an item|Another item already)/;

/** Database messages from import_items are already in plain words; anything else gets the usual translation. */
function importError(e: unknown): string {
  const message = typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "";
  if (ITEM_PROBLEM.test(message) || /^(Only managers|You do not manage|Import at most)/.test(message)) return message;
  return friendlyError(e);
}

/* ---------- Columns ---------- */

function ColumnsCard(props: {
  sheet: Sheet;
  headerRow: number;
  columns: (FieldKey | null)[];
  onChange: (index: number, field: FieldKey | null) => void;
}) {
  const { sheet, headerRow, columns } = props;
  const matched = columns.filter(Boolean).length;
  // Open straight away when something needs a decision; otherwise tucked away.
  const [open] = useState(() => !columns.includes("name") || headerRow < 0);

  const shown = columns
    .map((field, index) => {
      const header = headerRow >= 0 ? clean(sheet.rows[headerRow][index]) : "";
      let sample = "";
      for (let r = headerRow + 1; r < Math.min(sheet.rows.length, headerRow + 200) && !sample; r++) {
        sample = clean(sheet.rows[r]?.[index]);
      }
      return { index, field, header, sample };
    })
    .filter((c) => c.header || c.sample || c.field);

  return (
    <details open={open} className="group rounded-2xl border border-line bg-white">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-5 py-4 hover:bg-sand sm:px-6">
        <span>
          <span className="block font-medium text-ink">Columns</span>
          <span className="block text-sm text-ink-muted">
            {matched === 0
              ? "None recognised yet. Match them below."
              : `${matched} of ${shown.length} matched${headerRow > 0 ? `, headings on row ${headerRow + 1}` : ""}. Check or change.`}
          </span>
        </span>
        <span className="text-sm font-medium text-lagoon group-open:hidden">Show</span>
        <span className="hidden text-sm font-medium text-lagoon group-open:inline">Hide</span>
      </summary>
      <div className="border-t border-line px-5 pb-5 pt-4 sm:px-6">
        <p className="mb-4 text-sm leading-relaxed text-ink-muted">
          {headerRow < 0
            ? "No column headings were recognised, so every row is read as an item. Say what each column holds."
            : "What each column in your file holds. Columns set to “Don't import” are ignored."}
        </p>
        <ul className="flex flex-col gap-3">
          {shown.map((c) => (
            <li key={c.index} className="grid gap-1.5 sm:grid-cols-[1fr_minmax(0,16rem)] sm:items-center sm:gap-4">
              <label htmlFor={`import-col-${c.index}`} className="min-w-0">
                <span className="block truncate text-sm font-medium text-ink">
                  {c.header || `Column ${columnLetter(c.index)}`}
                </span>
                {c.sample && <span className="block truncate text-sm text-ink-muted">e.g. {c.sample}</span>}
              </label>
              <select
                id={`import-col-${c.index}`}
                value={c.field ?? ""}
                onChange={(e) => props.onChange(c.index, (e.target.value || null) as FieldKey | null)}
                className={cn(inputClasses, !c.field && "text-ink-muted")}
              >
                <option value="">Don't import</option>
                {FIELDS.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

/* ---------- What will happen ---------- */

const PREVIEW_LIMIT = 25;
const NOTE_LIMIT = 30;

function PlanReview(props: {
  plan: ImportPlan;
  choices: Choices;
  hasLocations: boolean;
  locations: { id: string; full_path: string }[];
  categories: { id: string; name: string }[];
  onPick: (kind: "locations" | "categories", key: string, value: string) => void;
  onImport: () => void;
}) {
  const { plan, choices } = props;
  const { isAdmin } = useAuth();
  const placedExisting = plan.items.filter((i) => i.existingId).length;
  const pathOf = useMemo(() => new Map(props.locations.map((l) => [l.id, l.full_path])), [props.locations]);
  const categoryName = useMemo(() => new Map(props.categories.map((c) => [c.id, c.name])), [props.categories]);
  const nothing = plan.items.length === 0;

  return (
    <>
      {/* Locations and categories that need a decision */}
      {plan.unmatchedLocations.length > 0 && (
        <Card>
          <Heading icon="warning">Check these locations</Heading>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            They aren't in the app exactly as written. Where there's one clear match we've picked it, so check it's
            right. Where there isn't, pick one, or those rows are skipped. Imports never create locations
            {isAdmin ? " (add new ones under Manage › Locations, then import again)" : ""}.
          </p>
          <ul className="mt-4 flex flex-col gap-4">
            {plan.unmatchedLocations.map((u) => (
              <ChoiceRow
                key={u.key}
                id={`loc-${u.key}`}
                text={u.text}
                rows={u.rows}
                value={choices.locations[u.key] ?? ""}
                emptyLabel="Skip these rows"
                options={props.locations.map((l) => ({ value: l.id, label: l.full_path }))}
                onChange={(v) => props.onPick("locations", u.key, v)}
              />
            ))}
          </ul>
        </Card>
      )}
      {plan.unmatchedCategories.length > 0 && (
        <Card>
          <Heading icon="warning">Check these categories</Heading>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            They aren't in the app. Pick the closest one, or add those items without a category
            {isAdmin ? " (or add the category under Manage › Categories, then import again)" : ""}.
          </p>
          <ul className="mt-4 flex flex-col gap-4">
            {plan.unmatchedCategories.map((u) => (
              <ChoiceRow
                key={u.key}
                id={`cat-${u.key}`}
                text={u.text}
                rows={u.rows}
                value={choices.categories[u.key] ?? ""}
                emptyLabel="No category"
                options={props.categories.map((c) => ({ value: c.id, label: c.name }))}
                onChange={(v) => props.onPick("categories", u.key, v)}
              />
            ))}
          </ul>
        </Card>
      )}

      {plan.problems.length > 0 && (
        <Card>
          <Heading icon="problem">
            {plan.problems.length === 1 ? "1 row can't be imported" : `${plan.problems.length.toLocaleString()} rows can't be imported`}
          </Heading>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            They'll be left out. You can import the rest now, then fix these in your file and import it again: anything
            already added is skipped, so nothing is doubled.
          </p>
          <NoteList notes={plan.problems} />
        </Card>
      )}

      {/* Summary and the button */}
      <Card>
        <Heading icon={nothing ? "info" : "ok"}>{nothing ? "Nothing new to add" : "Ready to import"}</Heading>
        <ul className="mt-2 flex flex-col gap-1 text-sm leading-relaxed text-ink">
          <li>
            Rows read: <span className="tabular">{plan.rowsRead.toLocaleString()}</span>
          </li>
          {plan.newItemCount > 0 && (
            <li>
              New items: <strong className="tabular">{plan.newItemCount.toLocaleString()}</strong>
            </li>
          )}
          {placedExisting > 0 && (
            <li>
              Items already in the app, placed somewhere new: <strong className="tabular">{placedExisting.toLocaleString()}</strong>
            </li>
          )}
          {plan.placeCount > 0 && (
            <li>
              Places to add (an item in a location, with how many):{" "}
              <strong className="tabular">{plan.placeCount.toLocaleString()}</strong>
            </li>
          )}
          {plan.newVendors.length > 0 && (
            <li>
              New vendors: {plan.newVendors.slice(0, 8).join(", ")}
              {plan.newVendors.length > 8 && ` and ${plan.newVendors.length - 8} more`}
            </li>
          )}
          {plan.skipped.length > 0 && (
            <li className="text-ink-muted">
              Rows skipped: <span className="tabular">{plan.skipped.length.toLocaleString()}</span> (already in the app,
              or you chose to skip them)
            </li>
          )}
        </ul>
        {!props.hasLocations && plan.newItemCount > 0 && (
          <p className="mt-3 text-sm leading-relaxed text-ink-muted">
            There's no Location column, so items are added without a place. You can place them later from each item's
            page, or add a Location column and import again.
          </p>
        )}
        {plan.skipped.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-medium text-lagoon">Show skipped rows</summary>
            <NoteList notes={plan.skipped} />
          </details>
        )}
        {!nothing && (
          <button type="button" onClick={props.onImport} className={buttonClasses("primary", "md", "mt-5 w-full sm:w-auto")}>
            <Upload aria-hidden className="size-4" />
            {plan.items.length === 1 ? "Import 1 item" : `Import ${plan.items.length.toLocaleString()} items`}
          </button>
        )}
      </Card>

      {!nothing && (
        <Card>
          <h3 className="font-medium text-ink">What will be added</h3>
          <ul className="mt-3 divide-y divide-line">
            {plan.items.slice(0, PREVIEW_LIMIT).map((item) => {
              const details = [
                item.existingId ? "Already in the app: new places only" : null,
                !item.existingId && item.categoryId ? categoryName.get(item.categoryId) : null,
                !item.existingId ? ITEM_TYPE_LABELS[item.itemType] : null,
                !item.existingId && item.vendorName ? item.vendorName : null,
              ].filter(Boolean);
              return (
                <li key={`${item.row}-${item.name}`} className="py-3">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate font-medium text-ink">{item.name}</span>
                    <span className="shrink-0 text-xs text-ink-muted">Row {item.row}</span>
                  </span>
                  <span className="block text-sm text-ink-muted">{details.join(" · ")}</span>
                  {item.places.length > 0 && (
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {item.places.map((p) => (
                        <li key={p.locationId} className="text-sm text-ink">
                          {pathOf.get(p.locationId)}: <span className="tabular">{qtyWithUnit(p.quantity, item.unit)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          {plan.items.length > PREVIEW_LIMIT && (
            <p className="mt-2 text-sm text-ink-muted">
              and {(plan.items.length - PREVIEW_LIMIT).toLocaleString()} more
            </p>
          )}
        </Card>
      )}
    </>
  );
}

function ChoiceRow(props: {
  id: string;
  text: string;
  rows: number[];
  value: string;
  emptyLabel: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const rows = props.rows.length > 6 ? `${props.rows.slice(0, 6).join(", ")}…` : props.rows.join(", ");
  return (
    <li className="grid gap-1.5">
      <label htmlFor={props.id} className="text-sm">
        <span className="font-medium text-ink">“{props.text}”</span>{" "}
        <span className="text-ink-muted">
          {props.rows.length === 1 ? "row" : "rows"} {rows}
        </span>
      </label>
      <select
        id={props.id}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className={cn(inputClasses, !props.value && "text-ink-muted")}
      >
        <option value="">{props.emptyLabel}</option>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </li>
  );
}

function NoteList({ notes }: { notes: RowNote[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? notes : notes.slice(0, NOTE_LIMIT);
  return (
    <>
      <ul className="mt-3 flex flex-col gap-1.5 text-sm">
        {shown.map((n, i) => (
          <li key={i} className="flex gap-3">
            <span className="tabular w-16 shrink-0 text-ink-muted">Row {n.row}</span>
            <span className="text-ink">{n.message}</span>
          </li>
        ))}
      </ul>
      {notes.length > NOTE_LIMIT && !all && (
        <button type="button" onClick={() => setAll(true)} className="mt-2 text-sm font-medium text-lagoon hover:underline">
          Show all {notes.length.toLocaleString()}
        </button>
      )}
    </>
  );
}

function Heading(props: { icon: "ok" | "warning" | "problem" | "info"; children: ReactNode }) {
  const icon = {
    ok: <CircleCheck aria-hidden className="size-5 text-ok" />,
    warning: <TriangleAlert aria-hidden className="size-5 text-low-icon" />,
    problem: <CircleX aria-hidden className="size-5 text-out" />,
    info: <CircleCheck aria-hidden className="size-5 text-ink-muted" />,
  }[props.icon];
  return (
    <h3 className="flex items-center gap-2 font-medium text-ink">
      {icon}
      {props.children}
    </h3>
  );
}

function Notice(props: { tone: "warning"; title: string; children: ReactNode }) {
  return (
    <div role="status" className="rounded-2xl border border-low/30 bg-low-tint px-5 py-4">
      <p className="flex items-center gap-2 font-medium text-ink">
        <TriangleAlert aria-hidden className="size-5 text-low-icon" />
        {props.title}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-ink">{props.children}</p>
    </div>
  );
}

/* ---------- Finished ---------- */

function ImportOutcome(props: { outcome: Outcome; leftOut: number; onBack: () => void; onReset: () => void }) {
  const { items, places, vendors, error } = props.outcome;
  const savedParts = [
    items ? `${items.toLocaleString()} new ${items === 1 ? "item" : "items"}` : null,
    places ? `${places.toLocaleString()} ${places === 1 ? "place" : "places"} (items in locations, with counts)` : null,
    vendors ? `${vendors.toLocaleString()} new ${vendors === 1 ? "vendor" : "vendors"}` : null,
  ].filter(Boolean);
  const saved = savedParts.length ? savedParts.join(", ") : "nothing";

  if (error) {
    return (
      <Card>
        <Heading icon="problem">The import stopped</Heading>
        <p role="alert" className="mt-3 rounded-xl bg-out-tint px-4 py-3 text-sm text-out">
          {error}
        </p>
        <p className="mt-3 text-sm leading-relaxed text-ink">
          Saved before it stopped: {saved}. Nothing from the step that failed was saved.
        </p>
        <p className="mt-1 text-sm leading-relaxed text-ink-muted">
          {ITEM_PROBLEM.test(error)
            ? "Fix that item in your file and choose it again."
            : "When that's sorted, go back to the check and import again."}{" "}
          Everything already added is skipped, so nothing is doubled.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={props.onBack} className={buttonClasses("secondary", "md")}>
            Back to the check
          </button>
          <button type="button" onClick={props.onReset} className={buttonClasses("secondary", "md")}>
            Start over
          </button>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <Heading icon="ok">Import finished</Heading>
      <p className="mt-2 text-sm leading-relaxed text-ink">Added {saved}.</p>
      {props.leftOut > 0 && (
        <p className="mt-1 text-sm leading-relaxed text-ink-muted">
          {props.leftOut === 1 ? "1 row was" : `${props.leftOut.toLocaleString()} rows were`} left out because of a
          problem. Fix them in your file and import it again; everything already added is skipped.
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <Link to="/manage/items" className={buttonClasses("primary", "md")}>
          See the items
        </Link>
        <button type="button" onClick={props.onReset} className={buttonClasses("secondary", "md")}>
          Import another file
        </button>
      </div>
    </Card>
  );
}
