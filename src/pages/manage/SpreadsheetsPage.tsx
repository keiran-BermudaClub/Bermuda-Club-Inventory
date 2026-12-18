import { useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Download, ExternalLink, FileSpreadsheet, Upload } from "lucide-react";
import { BackLink } from "./ManageHomePage";
import {
  ChoiceRow,
  ColumnsCard,
  FileCard,
  Heading,
  initialColumns,
  NoteList,
  Notice,
  ProgressCard,
  Step,
  StoppedCard,
  type LoadedFile,
} from "./importParts";
import { LocationImportReview } from "./LocationImport";
import { Dialog } from "../../components/Dialog";
import { useToast } from "../../components/Toast";
import { buttonClasses, Card, PageHeader } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import { buildImportTemplate, buildInventoryExport, buildLocationTemplate, TEMPLATE_SHEET } from "../../lib/exportItems";
import {
  FIELDS,
  findHeaderRow,
  importPayload,
  matchColumns,
  NEW_LOCATION,
  newLocationId,
  newLocationPayload,
  planWithSuggestions,
  withNewLocationIds,
  type Choices,
  type FieldKey,
  type ImportContext,
  type ImportPlan,
} from "../../lib/importItems";
import { ITEM_TYPE_LABELS, qtyWithUnit } from "../../lib/items";
import { useInventory, useVendors } from "../../lib/queries";
import { itemSearcher } from "../../lib/search";
import { downloadFile, readSpreadsheetFile, SpreadsheetError, type Sheet } from "../../lib/spreadsheet";
import { friendlyError, must, supabase } from "../../lib/supabase";

/** Items sent to the database per step. Each step is saved completely or not at all. */
const BATCH_SIZE = 100;

type ImportKind = "items" | "locations";

export function SpreadsheetsPage() {
  // ?import=locations opens the location import (Manage › Locations links here).
  const [params, setParams] = useSearchParams();
  const kind: ImportKind = params.get("import") === "locations" ? "locations" : "items";

  return (
    <div>
      <BackLink />
      <PageHeader
        eyebrow="Manage"
        title="Spreadsheets"
        description="Add many items or locations at once from an Excel file, or download everything to keep a copy or share it."
      />
      <div className="flex flex-col gap-10">
        <Downloads />
        <section aria-labelledby="import-heading">
          <h2 id="import-heading" className="mb-4 scroll-mt-24 font-display text-2xl font-semibold text-ink">
            Import
          </h2>
          <KindSwitch value={kind} onChange={(k) => setParams(k === "locations" ? { import: "locations" } : {}, { replace: true })} />
          {/* A new key starts afresh, so switching never carries a file across. */}
          <Importer key={kind} kind={kind} />
        </section>
      </div>
    </div>
  );
}

function KindSwitch(props: { value: ImportKind; onChange: (kind: ImportKind) => void }) {
  const options: { value: ImportKind; label: string }[] = [
    { value: "items", label: "Items" },
    { value: "locations", label: "Locations" },
  ];
  return (
    <div className="mb-4">
      <p id="import-kind" className="mb-1.5 text-sm font-medium text-ink">
        What's in your file?
      </p>
      <div role="group" aria-labelledby="import-kind" className="inline-flex gap-1 rounded-xl border border-line bg-white p-1">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={props.value === o.value}
            onClick={() => props.onChange(o.value)}
            className={cn(
              "min-h-10 rounded-lg px-5 text-sm font-medium transition-colors",
              props.value === o.value ? "bg-lagoon text-white" : "text-ink-muted hover:bg-sand hover:text-ink",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------
 * Downloads
 * ------------------------------------------------------------------- */

type DownloadKind = "everything" | "template" | "locations";

const DOWNLOAD_TITLES: Record<DownloadKind, string> = {
  everything: "Everything",
  template: "Item import template",
  locations: "Locations template",
};

function Downloads() {
  const { currentSite } = useAuth();
  const inv = useInventory();
  const toast = useToast();
  const [busy, setBusy] = useState<DownloadKind | null>(null);
  const [google, setGoogle] = useState<DownloadKind | null>(null);
  const [saved, setSaved] = useState<Partial<Record<DownloadKind, string>>>({});

  async function download(kind: DownloadKind) {
    if (!currentSite) return;
    setBusy(kind);
    try {
      const file =
        kind === "everything"
          ? await buildInventoryExport(currentSite)
          : kind === "template"
            ? await buildImportTemplate(currentSite, inv.locations, inv.categories)
            : await buildLocationTemplate(currentSite, inv.locations);
      downloadFile(file.bytes, file.fileName);
      setSaved((s) => ({ ...s, [kind]: file.fileName }));
    } catch (e) {
      toast(friendlyError(e), "error");
    } finally {
      setBusy(null);
    }
  }

  const cardProps = (kind: DownloadKind) => ({
    busy: busy === kind,
    disabled: busy !== null || !currentSite || (kind !== "everything" && inv.isPending),
    onClick: () => download(kind),
    onGoogle: () => setGoogle(kind),
  });

  return (
    <section aria-labelledby="downloads-heading">
      <h2 id="downloads-heading" className="mb-4 font-display text-2xl font-semibold text-ink">
        Download
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
        <DownloadCard
          title={DOWNLOAD_TITLES.everything}
          text="Every item, where it's kept and how many, plus a sheet of totals. Opens in Excel, Numbers or Google Sheets."
          button="Download everything"
          {...cardProps("everything")}
        />
        <DownloadCard
          title={DOWNLOAD_TITLES.template}
          text="A blank sheet with the right columns, how to fill it in, and your location and category names to copy from."
          button="Download the template"
          {...cardProps("template")}
        />
        <DownloadCard
          title={DOWNLOAD_TITLES.locations}
          text="Your locations now, one level per column. Add rows for new ones, then import the file."
          button="Download the locations"
          {...cardProps("locations")}
        />
      </div>

      <Dialog
        open={google !== null}
        onClose={() => setGoogle(null)}
        title="Open in Google Sheets"
        description={google ? `${DOWNLOAD_TITLES[google]}, with all its tabs.` : undefined}
      >
        {google && (
          <GoogleSheetsSteps
            kind={google}
            fileName={saved[google]}
            busy={busy === google}
            disabled={busy !== null || !currentSite || (google !== "everything" && inv.isPending)}
            onDownload={() => download(google)}
          />
        )}
        <button type="button" onClick={() => setGoogle(null)} className={buttonClasses("secondary", "lg", "mt-6 w-full")}>
          Done
        </button>
      </Dialog>
    </section>
  );
}

/**
 * Google Sheets can't be handed a file by another website, so: download it,
 * open a new Google Sheet, and use its File › Import (which keeps every tab).
 */
function GoogleSheetsSteps(props: {
  kind: DownloadKind;
  fileName?: string;
  busy: boolean;
  disabled: boolean;
  onDownload: () => void;
}) {
  const step = "flex gap-3 text-sm leading-relaxed text-ink";
  const num = "flex size-6 shrink-0 items-center justify-center rounded-full bg-lagoon-tint text-xs font-semibold text-lagoon";
  const steps = (
    <ol className="flex flex-col gap-4">
      <li className={step}>
        <span className={num}>1</span>
        <div className="min-w-0 flex-1 pt-0.5">
          <p>Download the file.</p>
          <button
            type="button"
            onClick={props.onDownload}
            disabled={props.disabled}
            className={buttonClasses("secondary", "md", "mt-2")}
          >
            {props.fileName ? <Check aria-hidden className="size-4 text-ok" /> : <Download aria-hidden className="size-4" />}
            {props.busy ? "Preparing…" : props.fileName ? "Downloaded" : "Download the file"}
          </button>
          {props.fileName && (
            <p className="mt-1.5 break-words text-ink-muted">
              Saved in your Downloads folder as <strong className="font-medium text-ink">{props.fileName}</strong>
            </p>
          )}
        </div>
      </li>
      <li className={step}>
        <span className={num}>2</span>
        <div className="min-w-0 flex-1 pt-0.5">
          <p>Open a new, blank Google Sheet. It opens in a new tab.</p>
          <a
            href="https://sheets.new"
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses("primary", "md", "mt-2")}
          >
            Open Google Sheets
            <ExternalLink aria-hidden className="size-4" />
          </a>
        </div>
      </li>
      <li className={step}>
        <span className={num}>3</span>
        <p className="min-w-0 flex-1 pt-0.5">
          In the new sheet, click <strong>File</strong> › <strong>Import</strong>, then the <strong>Upload</strong> tab. Drag the file in, or
          click <strong>Browse</strong> and pick it from Downloads.
        </p>
      </li>
      <li className={step}>
        <span className={num}>4</span>
        <p className="min-w-0 flex-1 pt-0.5">
          Under <em>Import location</em>, choose <strong>Replace spreadsheet</strong>, then click <strong>Import data</strong>. Every tab
          comes across.
        </p>
      </li>
    </ol>
  );
  return (
    <>
      {steps}
      {props.kind !== "everything" && (
        <p className="mt-5 rounded-xl bg-sand px-4 py-3 text-sm leading-relaxed text-ink-muted">
          <strong className="font-medium text-ink">When it's filled in:</strong> in Google Sheets, click <strong>File</strong> ›{" "}
          <strong>Download</strong> › <strong>Microsoft Excel (.xlsx)</strong>. Then come back here and choose that file under{" "}
          <em>Import</em>.
        </p>
      )}
    </>
  );
}

function DownloadCard(props: {
  title: string;
  text: string;
  button: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  onGoogle: () => void;
}) {
  return (
    <Card className="flex flex-col">
      <span className="flex size-11 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
        <FileSpreadsheet aria-hidden className="size-5" strokeWidth={1.75} />
      </span>
      <p className="mt-4 font-medium text-ink">{props.title}</p>
      <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-muted">{props.text}</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1">
        <button type="button" onClick={props.onClick} disabled={props.disabled} className={buttonClasses("secondary", "md")}>
          <Download aria-hidden className="size-4" />
          {props.busy ? "Preparing…" : props.button}
        </button>
        <button type="button" onClick={props.onGoogle} className={buttonClasses("quiet", "md")}>
          Open in Google Sheets
        </button>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------------
 * Import: choose a file
 * ------------------------------------------------------------------- */

function Importer({ kind }: { kind: ImportKind }) {
  const { isAdmin } = useAuth();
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

  const reviewProps = {
    file: file!,
    onChooseAnother: () => inputRef.current?.click(),
    onReset: () => {
      setFile(null);
      setError(null);
    },
  };

  return (
    <>
      {error && (
        <p role="alert" className="mb-4 max-w-3xl rounded-xl bg-out-tint px-4 py-3 text-sm text-out">
          {error}
        </p>
      )}
      {file ? (
        kind === "items" ? (
          <ImportReview key={file.loadedAt} {...reviewProps} />
        ) : (
          <LocationImportReview key={file.loadedAt} {...reviewProps} />
        )
      ) : (
        <Card className="max-w-3xl">
          {kind === "items" ? (
            <>
              <ol className="flex flex-col gap-3 text-sm leading-relaxed text-ink">
                <Step n={1}>Download the item import template above and open it in Excel, Numbers or Google Sheets.</Step>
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
            </>
          ) : (
            <>
              <ol className="flex flex-col gap-3 text-sm leading-relaxed text-ink">
                <Step n={1}>Download the locations template above. It lists your locations now, one level per column.</Step>
                <Step n={2}>
                  Add a row for each new location, like Clubhouse, Men's locker room, Towel closet. Anything missing along the
                  way is added too, so you can add a whole tree at once.
                </Step>
                <Step n={3}>Save it as an Excel file (.xlsx) or CSV and choose it here.</Step>
              </ol>
              <p className="mt-4 text-sm leading-relaxed text-ink-muted">
                Nothing is saved until you've checked what will be added. Locations already in the app are never renamed,
                moved or removed{isAdmin ? "" : " (ask an admin for that)"}, and importing the same file twice never adds
                anything twice.
              </p>
            </>
          )}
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
    </>
  );
}

/* ---------------------------------------------------------------------
 * Item import: check, then save
 * ------------------------------------------------------------------- */

/** The sheet to start on: the template's, else the first with recognisable column names, else the first with anything. */
function defaultSheet(sheets: Sheet[]): number {
  const template = sheets.findIndex((s) => s.name === TEMPLATE_SHEET && s.rows.length > 1);
  if (template >= 0) return template;
  const withHeader = sheets.findIndex((s) => findHeaderRow(s.rows) >= 0 && s.rows.length > 1);
  if (withHeader >= 0) return withHeader;
  return Math.max(0, sheets.findIndex((s) => s.rows.length > 0));
}

const itemColumns = (sheet: Sheet) => initialColumns<FieldKey>(sheet, findHeaderRow(sheet.rows), matchColumns);

type Outcome = { locations: number; items: number; places: number; vendors: number; error: string | null };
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
  const [columns, setColumns] = useState(() => itemColumns(sheet));
  const [picked, setPicked] = useState<Choices>(EMPTY_CHOICES);
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  function changeSheet(index: number) {
    setSheetIndex(index);
    setColumns(itemColumns(sheets[index]));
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
    const done: Outcome = { locations: 0, items: 0, places: 0, vendors: 0, error: null };
    // The page gets much shorter, so bring the progress bar into view.
    document.getElementById("import-heading")?.scrollIntoView({ block: "start" });
    try {
      // 1. Add the new locations, then swap their stand-in ids for the real ones.
      let items = plan.items;
      const added = plan.newLocations;
      if (added.length) {
        setProgress({ label: "Adding new locations…", done: 0, total: added.length });
        for (let start = 0; start < added.length; start += BATCH_SIZE) {
          const saved = must(
            await supabase!.rpc("import_locations", {
              p_site_id: currentSite.id,
              p_locations: newLocationPayload(added.slice(start, start + BATCH_SIZE)),
            }),
          ) as { created: number };
          done.locations += saved.created;
          setProgress({ label: "Adding new locations…", done: Math.min(start + BATCH_SIZE, added.length), total: added.length });
        }
        const fresh = must(
          await supabase!
            .from("locations")
            .select("id, parent_id, name, created_at")
            .eq("site_id", currentSite.id)
            .eq("is_archived", false),
        );
        items = withNewLocationIds(items, added, fresh);
      }

      // 2. The items, in batches.
      const total = items.length;
      setProgress({ label: "Adding items…", done: 0, total });
      for (let start = 0; start < total; start += BATCH_SIZE) {
        const batch = items.slice(start, start + BATCH_SIZE);
        const saved = must(
          await supabase!.rpc("import_items", { p_site_id: currentSite.id, p_items: importPayload(batch) }),
        ) as { items: number; places: number; vendors: number };
        done.items += saved.items;
        done.places += saved.places;
        done.vendors += saved.vendors;
        setProgress({ label: "Adding items…", done: Math.min(start + BATCH_SIZE, total), total });
      }
    } catch (e) {
      done.error = importError(e);
    }
    // Refresh everything an import touches, so the review (and the rest of the app) sees what's now saved.
    await Promise.all(
      ["items", "vendors", "site-history", "item-costs", "manage-locations"].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
    setProgress(null);
    setOutcome(done);
  }

  const fileCard = (
    <FileCard
      file={props.file}
      sheetIndex={sheetIndex}
      onSheet={changeSheet}
      canChange={!progress && !outcome}
      onChooseAnother={props.onChooseAnother}
    />
  );

  if (progress) {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        {fileCard}
        <ProgressCard label={progress.label} done={progress.done} total={progress.total} />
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
        key={sheetIndex}
        sheet={sheet}
        headerRow={headerRow}
        columns={columns}
        fields={FIELDS}
        rowNoun="an item"
        startOpen={!columns.includes("name")}
        onChange={changeColumn}
      />
      {!hasNames ? (
        <Notice title="Which column has the item names?">
          Under Columns, pick “Item name” for the column that has them. It's the one thing every row needs. (If this is a
          list of locations, choose Locations above.)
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

/** Messages from import_items / import_locations that name what it stopped at: fixable in the file. */
const ITEM_PROBLEM = /^(Couldn't add|Couldn't find the new location|There's already an item|Another item already)/;

/** Database messages from import_items are already in plain words; anything else gets the usual translation. */
function importError(e: unknown): string {
  const message = typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "";
  if (ITEM_PROBLEM.test(message) || /^(Only managers|You do not manage|Import at most)/.test(message)) return message;
  return friendlyError(e);
}

/* ---------- What will happen ---------- */

const PREVIEW_LIMIT = 25;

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
  const locationOptions = useMemo(() => props.locations.map((l) => ({ value: l.id, label: l.full_path })), [props.locations]);
  /** Where each planned place is, including locations this import adds. */
  const placeName = useMemo(
    () => new Map([...pathOf, ...plan.newLocations.map((l) => [newLocationId(l), `${l.path} (new)`] as const)]),
    [pathOf, plan.newLocations],
  );
  const categoryName = useMemo(() => new Map(props.categories.map((c) => [c.id, c.name])), [props.categories]);
  const newPlaces = plan.unmatchedLocations.filter((u) => u.kind === "new");
  const severalPlaces = plan.unmatchedLocations.filter((u) => u.kind === "several");
  const nothing = plan.items.length === 0;

  return (
    <>
      {/* Locations and categories that need a decision */}
      {newPlaces.length > 0 && (
        <Card>
          <Heading icon="info">New locations</Heading>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            These aren't in the app yet, so they'll be added when you import, inside the location shown. If one is meant
            to be a location you already have (a typo, say), pick that one instead.
          </p>
          <ul className="mt-4 flex flex-col gap-4">
            {newPlaces.map((u) => {
              const value = choices.locations[u.key] ?? "";
              return (
                <ChoiceRow
                  key={u.key}
                  id={`loc-${u.key}`}
                  text={u.text}
                  rows={u.rows}
                  value={value}
                  first={u.create ? { value: NEW_LOCATION, label: `Add it: ${u.create.path}` } : undefined}
                  emptyLabel="Skip these rows"
                  options={locationOptions}
                  onChange={(v) => props.onPick("locations", u.key, v)}
                >
                  {u.cantCreate && <p className="text-sm text-out">{u.cantCreate} Pick a location, or those rows are skipped.</p>}
                  {u.suggestion && value !== u.suggestion && pathOf.has(u.suggestion) && (
                    <button
                      type="button"
                      onClick={() => props.onPick("locations", u.key, u.suggestion!)}
                      className="self-start text-left text-sm font-medium text-lagoon hover:underline"
                    >
                      Did you mean {pathOf.get(u.suggestion)}?
                    </button>
                  )}
                </ChoiceRow>
              );
            })}
          </ul>
        </Card>
      )}
      {severalPlaces.length > 0 && (
        <Card>
          <Heading icon="warning">Which one?</Heading>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            These names are used in more than one place. Pick which one, or those rows are skipped. Next time, write the
            whole path, like Closet 1 &gt; Back shelf.
          </p>
          <ul className="mt-4 flex flex-col gap-4">
            {severalPlaces.map((u) => (
              <ChoiceRow
                key={u.key}
                id={`loc-${u.key}`}
                text={u.text}
                rows={u.rows}
                value={choices.locations[u.key] ?? ""}
                emptyLabel="Skip these rows"
                options={[
                  ...u.candidates.filter((id) => pathOf.has(id)).map((id) => ({ value: id, label: pathOf.get(id)! })),
                  ...locationOptions.filter((o) => !u.candidates.includes(o.value)),
                ]}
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
          {plan.newLocations.length > 0 && (
            <li>
              New locations: {plan.newLocations.slice(0, 5).map((l) => l.path).join(", ")}
              {plan.newLocations.length > 5 && ` and ${plan.newLocations.length - 5} more`}
            </li>
          )}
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
                          {placeName.get(p.locationId)}: <span className="tabular">{qtyWithUnit(p.quantity, item.unit)}</span>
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

/* ---------- Finished ---------- */

function ImportOutcome(props: { outcome: Outcome; leftOut: number; onBack: () => void; onReset: () => void }) {
  const { locations, items, places, vendors, error } = props.outcome;
  const savedParts = [
    locations ? `${locations.toLocaleString()} new ${locations === 1 ? "location" : "locations"}` : null,
    items ?`${items.toLocaleString()} new ${items === 1 ? "item" : "items"}` : null,
    places ? `${places.toLocaleString()} ${places === 1 ? "place" : "places"} (items in locations, with counts)` : null,
    vendors ? `${vendors.toLocaleString()} new ${vendors === 1 ? "vendor" : "vendors"}` : null,
  ].filter(Boolean);
  const saved = savedParts.length ? savedParts.join(", ") : "nothing";

  if (error) {
    return (
      <StoppedCard
        error={error}
        saved={saved}
        fixHint={ITEM_PROBLEM.test(error) ? "Fix that item in your file and choose it again." : "When that's sorted, go back to the check and import again."}
        onBack={props.onBack}
        onReset={props.onReset}
      />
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
