import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import {
  ChoiceRow,
  ColumnsCard,
  FileCard,
  Heading,
  initialColumns,
  NoteList,
  Notice,
  ProgressCard,
  StoppedCard,
  type LoadedFile,
} from "./importParts";
import { buttonClasses, Card } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { cn } from "../../lib/cn";
import {
  defaultLocationSheet,
  findLocationHeaderRow,
  LOCATION_FIELDS,
  locationImportPayload,
  matchLocationColumns,
  NEW_TOP_LEVEL,
  pathKey,
  planLocationImport,
  type LocationFieldKey,
  type LocationImportContext,
  type LocationImportPlan,
  type PlannedLocation,
  type StartChoices,
} from "../../lib/importLocations";
import { useSiteLocations } from "../../lib/queries";
import type { Sheet } from "../../lib/spreadsheet";
import { friendlyError, must, supabase } from "../../lib/supabase";

/** Locations sent to the database per step. Each step is saved completely or not at all. */
const BATCH_SIZE = 200;
const PREVIEW_LIMIT = 80;

const locationColumns = (sheet: Sheet) =>
  initialColumns<LocationFieldKey>(sheet, findLocationHeaderRow(sheet.rows), matchLocationColumns);

/** A Level column or the Whole path column: something that names locations. */
const namesLocations = (columns: (LocationFieldKey | null)[]) => columns.some((c) => c !== null && c !== "description");

type Outcome = { created: number; error: string | null };

/**
 * Location import: check the file, show exactly what will be added, then add it.
 * Managers (at their own clubs) and admins can do this; the database checks too.
 */
export function LocationImportReview(props: { file: LoadedFile; onChooseAnother: () => void; onReset: () => void }) {
  const { currentSite } = useAuth();
  const queryClient = useQueryClient();
  const siteLocations = useSiteLocations();
  const { sheets } = props.file;

  const [sheetIndex, setSheetIndex] = useState(() => defaultLocationSheet(sheets));
  const sheet = sheets[sheetIndex];
  const headerRow = useMemo(() => findLocationHeaderRow(sheet.rows), [sheet]);
  const [columns, setColumns] = useState(() => locationColumns(sheet));
  const [picked, setPicked] = useState<StartChoices>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  function changeSheet(index: number) {
    setSheetIndex(index);
    setColumns(locationColumns(sheets[index]));
    setPicked({});
  }

  /** Each field goes in one column: choosing it here takes it off any other column. */
  function changeColumn(index: number, field: LocationFieldKey | null) {
    setColumns((cols) => cols.map((f, i) => (i === index ? field : f === field ? null : f)));
  }

  const ctx = useMemo<LocationImportContext>(
    () => ({
      locations: siteLocations.active.map((l) => ({ id: l.id, name: l.name, fullPath: l.full_path, depth: l.depth })),
    }),
    [siteLocations.active],
  );
  const usable = namesLocations(columns);
  const plan = useMemo(
    () => (!siteLocations.isPending && usable ? planLocationImport(sheet.rows, columns, headerRow, ctx, picked) : null),
    [siteLocations.isPending, usable, sheet, columns, headerRow, ctx, picked],
  );

  async function runImport(current: LocationImportPlan) {
    if (!currentSite) return;
    const entries = locationImportPayload(current.locations);
    const total = entries.length;
    const done: Outcome = { created: 0, error: null };
    setProgress({ done: 0, total });
    document.getElementById("import-heading")?.scrollIntoView({ block: "start" });
    try {
      for (let start = 0; start < total; start += BATCH_SIZE) {
        const saved = must(
          await supabase!.rpc("import_locations", {
            p_site_id: currentSite.id,
            p_locations: entries.slice(start, start + BATCH_SIZE),
          }),
        ) as { created: number };
        done.created += saved.created;
        setProgress({ done: Math.min(start + BATCH_SIZE, total), total });
      }
    } catch (e) {
      done.error = importError(e);
    }
    // The location lists everywhere in the app share this data.
    await queryClient.invalidateQueries({ queryKey: ["manage-locations"] });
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
        <ProgressCard label="Adding locations…" done={progress.done} total={progress.total} />
      </div>
    );
  }

  if (outcome) {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        {fileCard}
        <LocationOutcome
          outcome={outcome}
          leftOut={plan?.problems.length ?? 0}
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
        fields={LOCATION_FIELDS}
        rowNoun="a location"
        startOpen={!usable}
        onChange={changeColumn}
      />
      {!usable ? (
        <Notice title="Which columns have the locations?">
          Under Columns, pick Level 1, Level 2… for the columns that hold each level, or “Whole path” for a column written
          like Clubhouse &gt; Closet 1. (If this is a list of items, choose Items above.)
        </Notice>
      ) : !plan ? (
        <p className="text-sm text-ink-muted">Checking the file…</p>
      ) : (
        <LocationPlanReview
          plan={plan}
          picked={picked}
          onPick={(key, value) => setPicked((p) => ({ ...p, [key]: value }))}
          onImport={() => runImport(plan)}
        />
      )}
    </div>
  );
}

/** Messages from import_locations are already in plain words; anything else gets the usual translation. */
const LOCATION_PROBLEM = /^Couldn't add/;
function importError(e: unknown): string {
  const message = typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "";
  if (LOCATION_PROBLEM.test(message) || /^(Only managers|You do not manage|Import at most)/.test(message)) return message;
  return friendlyError(e);
}

/* ---------- What will happen ---------- */

/** The new locations in tree order, with the existing ones they sit inside (for context). */
function previewLines(locations: PlannedLocation[]): PlannedLocation[] {
  const children = new Map<string, PlannedLocation[]>();
  const roots: PlannedLocation[] = [];
  for (const l of locations) {
    if (l.names.length === 1) roots.push(l);
    else {
      const parent = pathKey(l.names.slice(0, -1));
      children.set(parent, [...(children.get(parent) ?? []), l]);
    }
  }
  const leadsToNew = new Map<string, boolean>();
  const mark = (l: PlannedLocation): boolean => {
    const below = (children.get(l.key) ?? []).map(mark);
    const value = !l.existingId || below.some(Boolean);
    leadsToNew.set(l.key, value);
    return value;
  };
  roots.forEach(mark);
  const lines: PlannedLocation[] = [];
  const walk = (l: PlannedLocation) => {
    if (!leadsToNew.get(l.key)) return;
    lines.push(l);
    (children.get(l.key) ?? []).forEach(walk);
  };
  roots.forEach(walk);
  return lines;
}

function LocationPlanReview(props: {
  plan: LocationImportPlan;
  picked: StartChoices;
  onPick: (key: string, value: string) => void;
  onImport: () => void;
}) {
  const { plan } = props;
  const nothing = plan.newCount === 0;
  const lines = useMemo(() => previewLines(plan.locations), [plan.locations]);
  const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

  return (
    <>
      {plan.starts.length > 0 && (
        <Card>
          <Heading icon="warning">Check where these go</Heading>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            There's no top-level location with these names, but there is one further down. Where there's only one, we've
            picked it, so the new locations go inside it. Check that's right, or add a new top-level location instead.
          </p>
          <ul className="mt-4 flex flex-col gap-4">
            {plan.starts.map((q) => (
              <ChoiceRow
                key={q.key}
                id={`start-${q.key}`}
                text={q.text}
                rows={q.rows}
                value={props.picked[q.key] ?? q.suggestion}
                emptyLabel="Skip these rows"
                options={[
                  ...q.options.map((o) => ({ value: o.id, label: o.fullPath })),
                  { value: NEW_TOP_LEVEL, label: `Add “${q.text}” as a new top-level location` },
                ]}
                onChange={(v) => props.onPick(q.key, v)}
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
          {plan.newCount > 0 && (
            <li>
              New locations: <strong className="tabular">{plan.newCount.toLocaleString()}</strong>
            </li>
          )}
          {plan.existingCount > 0 && (
            <li className="text-ink-muted">
              Already in the app, left as they are: <span className="tabular">{plan.existingCount.toLocaleString()}</span>
            </li>
          )}
          {plan.skipped.length > 0 && (
            <li className="text-ink-muted">
              Rows skipped: <span className="tabular">{plan.skipped.length.toLocaleString()}</span>
            </li>
          )}
        </ul>
        {plan.skipped.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-medium text-lagoon">Show skipped rows</summary>
            <NoteList notes={plan.skipped} />
          </details>
        )}
        {!nothing && (
          <button type="button" onClick={props.onImport} className={buttonClasses("primary", "md", "mt-5 w-full sm:w-auto")}>
            <Upload aria-hidden className="size-4" />
            Add {plural(plan.newCount, "location")}
          </button>
        )}
      </Card>

      {!nothing && (
        <Card>
          <h3 className="font-medium text-ink">What will be added</h3>
          <p className="mt-1 text-sm text-ink-muted">New locations, shown inside the ones already in the app.</p>
          <ul className="mt-3 flex flex-col">
            {lines.slice(0, PREVIEW_LIMIT).map((l) => (
              <li
                key={l.key}
                className="flex min-w-0 items-baseline gap-2 border-l border-line py-1 pr-1"
                style={{ paddingLeft: `${0.75 + (l.names.length - 1) * 1.25}rem` }}
              >
                <span className={cn("min-w-0", l.existingId ? "text-ink-muted" : "font-medium text-ink")}>
                  <span className="break-words">{l.names[l.names.length - 1]}</span>
                  {l.description && <span className="ml-2 text-sm font-normal text-ink-muted">{l.description}</span>}
                </span>
                {!l.existingId && (
                  <span className="shrink-0 rounded-full bg-ok-tint px-2 py-0.5 text-xs font-semibold text-ok">New</span>
                )}
              </li>
            ))}
          </ul>
          {lines.length > PREVIEW_LIMIT && (
            <p className="mt-2 text-sm text-ink-muted">and {(lines.length - PREVIEW_LIMIT).toLocaleString()} more</p>
          )}
        </Card>
      )}
    </>
  );
}

/* ---------- Finished ---------- */

function LocationOutcome(props: { outcome: Outcome; leftOut: number; onBack: () => void; onReset: () => void }) {
  const { isAdmin } = useAuth();
  const { created, error } = props.outcome;
  const saved = created ? `${created.toLocaleString()} new ${created === 1 ? "location" : "locations"}` : "nothing";

  if (error) {
    return (
      <StoppedCard
        error={error}
        saved={saved}
        fixHint={
          LOCATION_PROBLEM.test(error)
            ? "Fix that location in your file and choose it again."
            : "When that's sorted, go back to the check and import again."
        }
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
        <Link to={isAdmin ? "/manage/locations" : "/locations"} className={buttonClasses("primary", "md")}>
          See the locations
        </Link>
        <button type="button" onClick={props.onReset} className={buttonClasses("secondary", "md")}>
          Import another file
        </button>
      </div>
    </Card>
  );
}
