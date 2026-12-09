import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, Copy, KeyRound, Pencil, Plus, Power, RefreshCw, Search, Trash2, Users } from "lucide-react";
import { BackLink } from "./ManageHomePage";
import { Dialog } from "../../components/Dialog";
import { Field, FormActions, FormError, inputClasses } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { Avatar, buttonClasses, Card, PageHeader } from "../../components/ui";
import { firstName, initials, ROLE_LABELS, useAuth, type AppRole, type Site } from "../../lib/auth";
import { cn } from "../../lib/cn";
import { timeAgo } from "../../lib/items";
import { callPeople, PASSWORD_MIN, temporaryPassword, type Person } from "../../lib/people";
import { friendlyError, must, supabase } from "../../lib/supabase";

const ROLE_ORDER: AppRole[] = ["staff", "manager", "admin"];
const NAME_MAX = 120;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type OpenDialog = { kind: "add" } | { kind: "edit"; person: Person } | null;

/** A quiet red text button, for switching off and removing. */
const dangerLinkClasses =
  "-ml-2 inline-flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-medium text-out transition-colors hover:bg-out-tint";

export function PeoplePage() {
  const { profile, sites } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [filter, setFilter] = useState("");

  const query = useQuery({
    queryKey: ["people"],
    queryFn: async () => must(await supabase!.rpc("list_people")),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["people"] });

  const siteNames = useMemo(() => new Map(sites.map((s) => [s.id, s.name])), [sites]);
  const everyone = query.data ?? [];
  const q = filter.trim().toLowerCase();
  const matches = (p: Person) => !q || p.full_name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q);
  const active = everyone.filter((p) => p.is_active && matches(p));
  const switchedOff = everyone.filter((p) => !p.is_active && matches(p));

  const switchOn = useMutation({
    mutationFn: async (person: Person) => {
      await callPeople({ action: "set-active", userId: person.id, active: true });
      return person;
    },
    onSuccess: (person) => {
      toast(`${displayName(person)} can sign in again`);
      return refresh();
    },
    onError: (e) => toast(friendlyError(e), "error"),
  });

  const done = (message: string) => {
    setDialog(null);
    toast(message);
    return refresh();
  };

  return (
    <div>
      <BackLink />
      <PageHeader
        eyebrow="Manage"
        title="People"
        description="Who can sign in, what they can do, and which club they work at. Only admins can see this page."
      >
        <button type="button" onClick={() => setDialog({ kind: "add" })} className={buttonClasses("primary", "md", "mt-5")}>
          <Plus aria-hidden className="size-4" />
          Add a person
        </button>
      </PageHeader>

      {everyone.length > 8 && (
        <div className="relative mb-4 max-w-md">
          <label htmlFor="people-filter" className="sr-only">
            Find a person
          </label>
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <input
            id="people-filter"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find by name or email"
            className={cn(inputClasses, "pl-10")}
          />
        </div>
      )}

      {query.isPending ? (
        <p className="text-sm text-ink-muted">Loading people…</p>
      ) : query.isError ? (
        <p className="text-sm text-out">{friendlyError(query.error)}</p>
      ) : (
        <>
          <Card className="max-w-3xl p-0 sm:p-0">
            <ul className="divide-y divide-line">
              {active.map((person) => (
                <PersonRow
                  key={person.id}
                  person={person}
                  isYou={person.id === profile?.id}
                  clubs={clubsLabel(person, siteNames)}
                  onEdit={() => setDialog({ kind: "edit", person })}
                />
              ))}
            </ul>
            {q && active.length === 0 && <p className="px-4 py-4 text-sm text-ink-muted">No one matches “{filter.trim()}”.</p>}
          </Card>

          {everyone.length === 1 && (
            <Card className="mt-4 max-w-3xl">
              <div className="flex items-start gap-4">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
                  <Users aria-hidden className="size-5" strokeWidth={1.75} />
                </span>
                <div>
                  <p className="font-medium text-ink">Add your team</p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-muted">
                    Add each person with their email and a temporary password, then give them the details in person or by
                    text. Nothing is emailed. When they first sign in, they choose their own password.
                  </p>
                </div>
              </div>
            </Card>
          )}

          {switchedOff.length > 0 && (
            <section className="mt-8 max-w-3xl">
              <h2 className="eyebrow mb-1">Switched off</h2>
              <p className="mb-3 text-sm text-ink-muted">These people can't sign in. Everything they recorded stays in the history.</p>
              <Card className="p-0 sm:p-0">
                <ul className="divide-y divide-line">
                  {switchedOff.map((person) => (
                    <li key={person.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-ink">{displayName(person)}</p>
                        <p className="truncate text-sm text-ink-muted">{person.email}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => switchOn.mutate(person)}
                        disabled={switchOn.isPending}
                        className={buttonClasses("quiet", "md")}
                      >
                        <Power aria-hidden className="size-4" />
                        Switch back on
                      </button>
                      <EditButton person={person} onClick={() => setDialog({ kind: "edit", person })} />
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}
        </>
      )}

      {dialog?.kind === "add" && (
        <AddPersonDialog sites={sites} onClose={() => setDialog(null)} onAdded={refresh} />
      )}
      {dialog?.kind === "edit" && (
        <EditPersonDialog person={dialog.person} sites={sites} onClose={() => setDialog(null)} onDone={done} onChanged={refresh} />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------
 * The list
 * ------------------------------------------------------------------- */

function displayName(person: Person): string {
  return person.full_name.trim() || person.email;
}

const NO_CLUB = "No club yet";

function clubsLabel(person: Person, siteNames: Map<string, string>): string {
  if (person.role === "admin") return "Every club";
  const names = person.site_ids.map((id) => siteNames.get(id)).filter(Boolean);
  return names.length ? names.join(", ") : NO_CLUB;
}

function RoleBadge({ role }: { role: AppRole }) {
  return (
    <span className="inline-flex rounded-full bg-lagoon-tint px-2.5 py-0.5 text-xs font-semibold text-lagoon">
      {ROLE_LABELS[role].label}
    </span>
  );
}

function EditButton({ person, onClick }: { person: Person; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Edit ${displayName(person)}`}
      className="flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-sand-deep hover:text-ink"
    >
      <Pencil aria-hidden className="size-4" />
    </button>
  );
}

function PersonRow(props: { person: Person; isYou: boolean; clubs: string; onEdit: () => void }) {
  const { person } = props;
  return (
    <li className="flex items-center gap-3 px-4 py-3.5">
      <Avatar initials={initials(person)} className="size-10 text-sm" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate font-medium text-ink">{displayName(person)}</span>
          {props.isYou && <span className="text-sm text-ink-muted">(you)</span>}
          <RoleBadge role={person.role} />
        </p>
        <p className="truncate text-sm text-ink-muted">{person.email}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
          {props.clubs === NO_CLUB ? (
            // They'd see nothing in the app: open their details and Save to link them.
            <span className="inline-flex items-center rounded-full bg-low-tint px-2 py-0.5 font-semibold text-low">{NO_CLUB}</span>
          ) : (
            <span>{props.clubs}</span>
          )}
          <span aria-hidden>·</span>
          <span>{person.last_sign_in_at ? `Last signed in ${timeAgo(person.last_sign_in_at)}` : "Never signed in"}</span>
          {person.must_change_password && (
            <span className="inline-flex items-center gap-1 rounded-full bg-low-tint px-2 py-0.5 font-semibold text-low">
              <KeyRound aria-hidden className="size-3" strokeWidth={2.25} />
              Temporary password
            </span>
          )}
        </p>
      </div>
      {props.isYou ? (
        <Link
          to="/account"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-2 text-sm font-medium text-lagoon hover:bg-lagoon-tint"
        >
          Your account <ChevronRight aria-hidden className="size-4" />
        </Link>
      ) : (
        <EditButton person={person} onClick={props.onEdit} />
      )}
    </li>
  );
}

/* ---------------------------------------------------------------------
 * Form pieces
 * ------------------------------------------------------------------- */

function RolePicker(props: { value: AppRole; onChange: (role: AppRole) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink">Role</legend>
      <div className="flex flex-col gap-2">
        {ROLE_ORDER.map((role) => (
          <label
            key={role}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors",
              props.value === role ? "border-lagoon bg-lagoon-tint/60" : "border-line hover:bg-sand",
            )}
          >
            <input
              type="radio"
              name="role"
              value={role}
              checked={props.value === role}
              onChange={() => props.onChange(role)}
              className="mt-0.5 size-4 shrink-0 accent-lagoon"
            />
            <span>
              <span className="block text-sm font-medium text-ink">{ROLE_LABELS[role].label}</span>
              <span className="block text-sm leading-snug text-ink-muted">{ROLE_LABELS[role].description}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Club checkboxes. Only shown when there's more than one club; with one, everyone is in it. */
function ClubPicker(props: { sites: Site[]; role: AppRole; value: string[]; onChange: (ids: string[]) => void }) {
  if (props.role === "admin") {
    return <p className="text-sm text-ink-muted">Admins can see and manage every club.</p>;
  }
  if (props.sites.length < 2) return null;
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink">Clubs</legend>
      <div className="flex flex-col gap-1">
        {props.sites.map((site) => (
          <label key={site.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-sm text-ink">
            <input
              type="checkbox"
              checked={props.value.includes(site.id)}
              onChange={(e) =>
                props.onChange(e.target.checked ? [...props.value, site.id] : props.value.filter((id) => id !== site.id))
              }
              className="size-4 accent-lagoon"
            />
            {site.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** With one club, everyone who isn't an admin simply works there. */
function clubsToSave(sites: Site[], role: AppRole, chosen: string[]): string[] {
  if (role === "admin") return [];
  if (sites.length === 1) return [sites[0].id];
  return chosen.filter((id) => sites.some((s) => s.id === id));
}

function TemporaryPasswordField(props: { value: string; onChange: (value: string) => void }) {
  return (
    <Field
      label="Temporary password"
      htmlFor="temp-password"
      hint="They use it once, then choose their own. Nothing is emailed: give it to them in person or by text."
    >
      <div className="flex gap-2">
        <input
          id="temp-password"
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={72}
          className={cn(inputClasses, "font-mono")}
        />
        <button
          type="button"
          onClick={() => props.onChange(temporaryPassword())}
          aria-label="Suggest a different password"
          title="Suggest a different password"
          className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-ink transition-colors hover:bg-sand-deep"
        >
          <RefreshCw aria-hidden className="size-4" />
        </button>
      </div>
    </Field>
  );
}

/** The sign-in details to pass on, shown once after adding someone or resetting their password. */
function HandOver(props: { name: string; email: string; password: string; isNew: boolean; onDone: () => void }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const address = window.location.origin;
  const message = [
    "Your Bermuda Club Inventory sign-in:",
    address,
    `Email: ${props.email}`,
    `Temporary password: ${props.password}`,
    "You'll choose your own password when you sign in.",
  ].join("\n");

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <div>
      <p className="text-sm leading-relaxed text-ink-muted">
        Give {props.name} these details in person or by text. The password is only shown now. If it gets lost, reset it
        again.
      </p>
      <dl className="mt-4 divide-y divide-line rounded-xl border border-line bg-sand px-4 text-sm">
        <HandOverRow label="Web address">{address.replace(/^https?:\/\//, "")}</HandOverRow>
        <HandOverRow label="Email">{props.email}</HandOverRow>
        <HandOverRow label={props.isNew ? "Temporary password" : "New temporary password"}>
          <span className="font-mono text-base font-semibold">{props.password}</span>
        </HandOverRow>
      </dl>
      {copied === "failed" && (
        <p className="mt-3 text-sm text-out">Couldn't copy on this device. Select the details and copy them instead.</p>
      )}
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={copy} className={buttonClasses("secondary", "md")}>
          {copied === "yes" ? <Check aria-hidden className="size-4 text-ok" /> : <Copy aria-hidden className="size-4" />}
          {copied === "yes" ? "Copied" : "Copy details"}
        </button>
        <button type="button" onClick={props.onDone} className={buttonClasses("primary", "md")}>
          Done
        </button>
      </div>
    </div>
  );
}

function HandOverRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-baseline sm:gap-4">
      <dt className="shrink-0 text-ink-muted sm:w-44">{label}</dt>
      <dd className="min-w-0 break-all text-ink">{children}</dd>
    </div>
  );
}

/* ---------------------------------------------------------------------
 * Add a person
 * ------------------------------------------------------------------- */

function AddPersonDialog(props: { sites: Site[]; onClose: () => void; onAdded: () => unknown }) {
  const { currentSite } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AppRole>("staff");
  const [siteIds, setSiteIds] = useState<string[]>(currentSite ? [currentSite.id] : []);
  const [password, setPassword] = useState(temporaryPassword);
  const [problem, setProblem] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: () =>
      callPeople({
        action: "create",
        email: email.trim().toLowerCase(),
        fullName: name.trim(),
        role,
        siteIds: clubsToSave(props.sites, role, siteIds),
        password,
      }),
    onSuccess: () => props.onAdded(),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    if (!name.trim()) return setProblem("Enter their name.");
    if (!EMAIL.test(email.trim())) return setProblem("Enter a valid email address, like jamie@example.com.");
    if (role !== "admin" && clubsToSave(props.sites, role, siteIds).length === 0) {
      return setProblem("Choose at least one club.");
    }
    if (password.length < PASSWORD_MIN) return setProblem(`The temporary password needs at least ${PASSWORD_MIN} characters.`);
    add.mutate();
  }

  const added = add.isSuccess;
  const first = firstName({ full_name: name }) || "they";

  return (
    <Dialog
      open
      onClose={props.onClose}
      title={added ? `${first} can sign in now` : "Add a person"}
      description={added ? undefined : "They'll sign in with their email and the temporary password below."}
    >
      {added ? (
        <HandOver name={first} email={email.trim().toLowerCase()} password={password} isNew onDone={props.onClose} />
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Name" htmlFor="p-name">
            <input
              id="p-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={NAME_MAX}
              autoComplete="off"
              autoFocus
              className={inputClasses}
            />
          </Field>
          <Field label="Email" htmlFor="p-email" hint="What they'll sign in with. Nothing is sent to it.">
            <input
              id="p-email"
              type="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className={inputClasses}
            />
          </Field>
          <RolePicker value={role} onChange={setRole} />
          <ClubPicker sites={props.sites} role={role} value={siteIds} onChange={setSiteIds} />
          <TemporaryPasswordField value={password} onChange={setPassword} />
          <FormError message={problem ?? (add.error ? friendlyError(add.error) : null)} />
          <FormActions onCancel={props.onClose} submitLabel="Add person" busyLabel="Adding…" busy={add.isPending} />
        </form>
      )}
    </Dialog>
  );
}

/* ---------------------------------------------------------------------
 * Edit a person: details, password, switch off, remove
 * ------------------------------------------------------------------- */

type EditView = "details" | "reset" | "switch-off" | "remove";

function EditPersonDialog(props: {
  person: Person;
  sites: Site[];
  onClose: () => void;
  onDone: (message: string) => unknown;
  onChanged: () => unknown;
}) {
  const { person } = props;
  const name = displayName(person);
  const [view, setView] = useState<EditView>("details");

  const titles: Record<EditView, string> = {
    details: name,
    reset: "Reset password",
    "switch-off": `Switch off ${name}?`,
    remove: `Remove ${name}?`,
  };

  return (
    <Dialog open onClose={props.onClose} title={titles[view]} description={view === "details" ? person.email : undefined}>
      {view === "details" && (
        <DetailsForm
          person={person}
          sites={props.sites}
          onCancel={props.onClose}
          onSaved={() => props.onDone("Saved")}
          onView={setView}
          onSwitchedOn={() => props.onDone(`${name} can sign in again`)}
        />
      )}
      {view === "reset" && <ResetPassword person={person} onBack={() => setView("details")} onReset={props.onChanged} onDone={props.onClose} />}
      {view === "switch-off" && (
        <Confirm
          body={
            <>
              They won't be able to sign in or see anything in the app. Everything they've recorded stays in the history.
              You can switch them back on at any time.
            </>
          }
          action="Switch off"
          busyLabel="Switching off…"
          onBack={() => setView("details")}
          run={() => callPeople({ action: "set-active", userId: person.id, active: false })}
          onDone={() => props.onDone(`${name} switched off`)}
        />
      )}
      {view === "remove" && (
        <Confirm
          body={
            <>
              This deletes the account completely. It's meant for accounts added by mistake, like one with a typo in the
              email. This can't be undone.
            </>
          }
          action="Remove"
          busyLabel="Removing…"
          onBack={() => setView("details")}
          run={() => callPeople({ action: "remove", userId: person.id })}
          onDone={() => props.onDone(`${name} removed`)}
        />
      )}
    </Dialog>
  );
}

function DetailsForm(props: {
  person: Person;
  sites: Site[];
  onCancel: () => void;
  onSaved: () => unknown;
  onView: (view: EditView) => void;
  onSwitchedOn: () => unknown;
}) {
  const { person, sites } = props;
  const [name, setName] = useState(person.full_name);
  const [role, setRole] = useState<AppRole>(person.role);
  const [siteIds, setSiteIds] = useState<string[]>(person.site_ids);
  const [problem, setProblem] = useState<string | null>(null);

  const wantedSites = clubsToSave(sites, role, siteIds);
  const known = (id: string) => sites.some((s) => s.id === id);
  const sitesToAdd = role === "admin" ? [] : wantedSites.filter((id) => !person.site_ids.includes(id));
  const sitesToRemove = role === "admin" ? [] : person.site_ids.filter((id) => known(id) && !wantedSites.includes(id));
  const changed = name.trim() !== person.full_name || role !== person.role || sitesToAdd.length > 0 || sitesToRemove.length > 0;

  const save = useMutation({
    mutationFn: async () => {
      const updates: { full_name?: string; role?: AppRole } = {};
      if (name.trim() !== person.full_name) updates.full_name = name.trim();
      if (role !== person.role) updates.role = role;
      if (updates.full_name !== undefined || updates.role) {
        must(await supabase!.from("profiles").update(updates).eq("id", person.id));
      }
      if (sitesToAdd.length) {
        must(await supabase!.from("site_members").insert(sitesToAdd.map((site_id) => ({ site_id, user_id: person.id }))));
      }
      if (sitesToRemove.length) {
        must(await supabase!.from("site_members").delete().eq("user_id", person.id).in("site_id", sitesToRemove));
      }
    },
    onSuccess: () => props.onSaved(),
  });

  const switchOn = useMutation({
    mutationFn: () => callPeople({ action: "set-active", userId: person.id, active: true }),
    onSuccess: () => props.onSwitchedOn(),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    if (!name.trim()) return setProblem("Their name can't be empty.");
    if (role !== "admin" && wantedSites.length === 0) return setProblem("Choose at least one club.");
    save.mutate();
  }

  const error = save.error ?? switchOn.error;

  return (
    <div>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label="Name" htmlFor="p-name">
          <input id="p-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MAX} autoComplete="off" className={inputClasses} />
        </Field>
        <RolePicker value={role} onChange={setRole} />
        <ClubPicker sites={sites} role={role} value={siteIds} onChange={setSiteIds} />
        <FormError message={problem ?? (error ? friendlyError(error) : null)} />
        <FormActions onCancel={props.onCancel} submitLabel="Save" busy={save.isPending} disabled={!changed} />
      </form>

      <div className="mt-6 border-t border-line pt-5">
        <h3 className="eyebrow mb-1">Sign-in</h3>
        <p className="mb-3 text-sm text-ink-muted">
          {!person.is_active
            ? "Switched off: they can't sign in."
            : person.must_change_password
              ? "They still have a temporary password."
              : person.last_sign_in_at
                ? `Last signed in ${timeAgo(person.last_sign_in_at)}.`
                : "They haven't signed in yet."}
        </p>
        <div className="flex flex-col items-start gap-1">
          <button type="button" onClick={() => props.onView("reset")} className={buttonClasses("quiet", "md", "-ml-2")}>
            <KeyRound aria-hidden className="size-4" />
            Reset password
          </button>
          {person.is_active ? (
            <button
              type="button"
              onClick={() => props.onView("switch-off")}
              className={dangerLinkClasses}
            >
              <Power aria-hidden className="size-4" />
              Switch off
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchOn.mutate()}
              disabled={switchOn.isPending}
              className={buttonClasses("quiet", "md", "-ml-2")}
            >
              <Power aria-hidden className="size-4" />
              {switchOn.isPending ? "Switching on…" : "Switch back on"}
            </button>
          )}
          {!person.has_history && (
            <button
              type="button"
              onClick={() => props.onView("remove")}
              className={dangerLinkClasses}
            >
              <Trash2 aria-hidden className="size-4" />
              Remove account
            </button>
          )}
        </div>
        {person.has_history && (
          <p className="mt-2 text-sm text-ink-muted">
            They've recorded stock changes, so their account can be switched off but not removed.
          </p>
        )}
      </div>
    </div>
  );
}

function ResetPassword(props: { person: Person; onBack: () => void; onReset: () => unknown; onDone: () => void }) {
  const { person } = props;
  const [password, setPassword] = useState(temporaryPassword);
  const [problem, setProblem] = useState<string | null>(null);
  const first = firstName(person) || displayName(person);

  const reset = useMutation({
    mutationFn: () => callPeople({ action: "reset-password", userId: person.id, password }),
    onSuccess: () => props.onReset(),
  });

  if (reset.isSuccess) {
    return <HandOver name={first} email={person.email} password={password} isNew={false} onDone={props.onDone} />;
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    if (password.length < PASSWORD_MIN) return setProblem(`The temporary password needs at least ${PASSWORD_MIN} characters.`);
    reset.mutate();
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-sm leading-relaxed text-ink-muted">
        Give {first} a new temporary password. Their current password stops working, and they'll choose a new one when
        they next sign in.
      </p>
      <TemporaryPasswordField value={password} onChange={setPassword} />
      <FormError message={problem ?? (reset.error ? friendlyError(reset.error) : null)} />
      <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={props.onBack} className={buttonClasses("secondary", "md")}>
          Back
        </button>
        <button type="submit" disabled={reset.isPending} className={buttonClasses("primary", "md")}>
          {reset.isPending ? "Saving…" : "Set temporary password"}
        </button>
      </div>
    </form>
  );
}

function Confirm(props: {
  body: ReactNode;
  action: string;
  busyLabel: string;
  onBack: () => void;
  run: () => Promise<unknown>;
  onDone: () => unknown;
}) {
  const mutation = useMutation({ mutationFn: props.run, onSuccess: () => props.onDone() });
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm leading-relaxed text-ink-muted">{props.body}</p>
      <FormError message={mutation.error ? friendlyError(mutation.error) : null} />
      <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={props.onBack} className={buttonClasses("secondary", "md")}>
          Back
        </button>
        <button type="button" onClick={() => mutation.mutate()} disabled={mutation.isPending} className={buttonClasses("danger", "md")}>
          {mutation.isPending ? props.busyLabel : props.action}
        </button>
      </div>
    </div>
  );
}
