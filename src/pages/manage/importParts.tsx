import { useState, type ReactNode } from "react";
import { CircleCheck, CircleX, FileSpreadsheet, TriangleAlert } from "lucide-react";
import { inputClasses } from "../../components/forms";
import { buttonClasses, Card } from "../../components/ui";
import { cn } from "../../lib/cn";
import { clean, type RowNote } from "../../lib/importItems";
import type { Sheet } from "../../lib/spreadsheet";

/*
 * Pieces shared by the item and location imports on the Spreadsheets page.
 */

export type LoadedFile = { name: string; sheets: Sheet[]; loadedAt: number };

export function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-lagoon-tint text-xs font-semibold text-lagoon">
        {n}
      </span>
      <span>{children}</span>
    </li>
  );
}

/** 0 → A, 25 → Z, 26 → AA */
function columnLetter(index: number): string {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** How many columns the sheet uses. */
const sheetWidth = (sheet: Sheet) => sheet.rows.slice(0, 1000).reduce((w, r) => Math.max(w, r.length), 0);

/** What each column holds, from the headings (or nothing yet when there are none). */
export function initialColumns<K extends string>(
  sheet: Sheet,
  headerRow: number,
  match: (header: string[]) => (K | null)[],
): (K | null)[] {
  const width = sheetWidth(sheet);
  if (headerRow < 0) return Array<K | null>(width).fill(null);
  const row = sheet.rows[headerRow];
  return match(Array.from({ length: width }, (_, i) => row[i] ?? ""));
}

/* ---------- The file ---------- */

export function FileCard(props: {
  file: LoadedFile;
  sheetIndex: number;
  onSheet: (index: number) => void;
  /** Hidden while saving and afterwards. */
  canChange: boolean;
  onChooseAnother: () => void;
}) {
  const { sheets } = props.file;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
          <FileSpreadsheet aria-hidden className="size-5" strokeWidth={1.75} />
        </span>
        {/* basis-40: on a phone the button wraps to its own line rather than squeezing the file name. */}
        <span className="min-w-0 flex-1 basis-40">
          <span className="block truncate font-medium text-ink">{props.file.name}</span>
          <span className="block text-sm text-ink-muted">{sheets.length === 1 ? "1 sheet" : `${sheets.length} sheets`}</span>
        </span>
        {props.canChange && (
          <button type="button" onClick={props.onChooseAnother} className={buttonClasses("secondary", "md")}>
            Choose a different file
          </button>
        )}
      </div>
      {sheets.length > 1 && props.canChange && (
        <div className="mt-4 max-w-md">
          <label htmlFor="import-sheet" className="mb-1.5 block text-sm font-medium text-ink">
            Sheet to import
          </label>
          <select
            id="import-sheet"
            value={props.sheetIndex}
            onChange={(e) => props.onSheet(Number(e.target.value))}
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
}

export function ProgressCard(props: { label: string; done: number; total: number }) {
  const percent = props.total ? Math.round((props.done / props.total) * 100) : 0;
  return (
    <Card>
      <p className="font-medium text-ink">
        {props.label} {props.done.toLocaleString()} of {props.total.toLocaleString()}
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
  );
}

/* ---------- Columns ---------- */

export function ColumnsCard<K extends string>(props: {
  sheet: Sheet;
  headerRow: number;
  columns: (K | null)[];
  fields: { key: K; label: string }[];
  /** "an item" / "a location": what each row is read as. */
  rowNoun: string;
  /** Open straight away when something needs a decision. */
  startOpen: boolean;
  onChange: (index: number, field: K | null) => void;
}) {
  const { sheet, headerRow, columns } = props;
  const matched = columns.filter(Boolean).length;
  const [open] = useState(() => props.startOpen || headerRow < 0);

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
            ? `No column headings were recognised, so every row is read as ${props.rowNoun}. Say what each column holds.`
            : "What each column in your file holds. Columns set to “Don't import” are ignored."}
        </p>
        <ul className="flex flex-col gap-3">
          {shown.map((c) => (
            <li key={c.index} className="grid gap-1.5 sm:grid-cols-[1fr_minmax(0,16rem)] sm:items-center sm:gap-4">
              <label htmlFor={`import-col-${c.index}`} className="min-w-0">
                <span className="block truncate text-sm font-medium text-ink">{c.header || `Column ${columnLetter(c.index)}`}</span>
                {c.sample && <span className="block truncate text-sm text-ink-muted">e.g. {c.sample}</span>}
              </label>
              <select
                id={`import-col-${c.index}`}
                value={c.field ?? ""}
                onChange={(e) => props.onChange(c.index, (e.target.value || null) as K | null)}
                className={cn(inputClasses, !c.field && "text-ink-muted")}
              >
                <option value="">Don't import</option>
                {props.fields.map((f) => (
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

/* ---------- Choices and notes ---------- */

export function ChoiceRow(props: {
  id: string;
  text: string;
  rows: number[];
  value: string;
  /** An option listed before the empty one (like "Add it as a new location"). */
  first?: { value: string; label: string };
  emptyLabel: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  /** A note or button under the list. */
  children?: ReactNode;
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
        {props.first && <option value={props.first.value}>{props.first.label}</option>}
        <option value="">{props.emptyLabel}</option>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {props.children}
    </li>
  );
}

const NOTE_LIMIT = 30;

export function NoteList({ notes }: { notes: RowNote[] }) {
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

export function Heading(props: { icon: "ok" | "warning" | "problem" | "info"; children: ReactNode }) {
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

export function Notice(props: { title: string; children: ReactNode }) {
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

/** "The import stopped" panel: what was saved, the error, and the way back. */
export function StoppedCard(props: { error: string; saved: string; fixHint: string; onBack: () => void; onReset: () => void }) {
  return (
    <Card>
      <Heading icon="problem">The import stopped</Heading>
      <p role="alert" className="mt-3 rounded-xl bg-out-tint px-4 py-3 text-sm text-out">
        {props.error}
      </p>
      <p className="mt-3 text-sm leading-relaxed text-ink">
        Saved before it stopped: {props.saved}. Nothing from the step that failed was saved.
      </p>
      <p className="mt-1 text-sm leading-relaxed text-ink-muted">
        {props.fixHint} Everything already added is skipped, so nothing is doubled.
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
