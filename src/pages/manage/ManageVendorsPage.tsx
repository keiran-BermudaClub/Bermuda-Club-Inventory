import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore, ExternalLink, Mail, Pencil, Phone, Plus, Search, Truck } from "lucide-react";
import { BackLink } from "./ManageHomePage";
import { Dialog } from "../../components/Dialog";
import { Field, FormActions, FormError, inputClasses, textareaClasses } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { buttonClasses, Card, PageHeader } from "../../components/ui";
import type { Tables } from "../../lib/database.types";
import { cn } from "../../lib/cn";
import { friendlyError, must, supabase } from "../../lib/supabase";

type Vendor = Tables<"vendors">;

/** "amazon.com" → "https://amazon.com"; returns null for blank, throws for nonsense. */
function normaliseWebsite(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (!url.hostname.includes(".")) throw new Error();
    return url.toString();
  } catch {
    throw new Error("That website address doesn't look right. Try something like amazon.com.");
  }
}

function displayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function ManageVendorsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Vendor | "new" | null>(null);
  const [filter, setFilter] = useState("");

  const query = useQuery({
    queryKey: ["vendors"],
    queryFn: async () => must(await supabase!.from("vendors").select("*").order("name")),
  });

  const q = filter.trim().toLowerCase();
  const matchesFilter = (v: Vendor) =>
    !q || [v.name, v.contact_name, v.email, v.website].some((s) => s?.toLowerCase().includes(q));
  const active = (query.data ?? []).filter((v) => !v.is_archived && matchesFilter(v));
  const archived = (query.data ?? []).filter((v) => v.is_archived && matchesFilter(v));
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["vendors"] });

  const restore = useMutation({
    mutationFn: async (vendor: Vendor) => {
      must(await supabase!.from("vendors").update({ is_archived: false }).eq("id", vendor.id));
      return vendor;
    },
    onSuccess: (vendor) => {
      toast(`${vendor.name} restored`);
      return refresh();
    },
    onError: (e) => toast(friendlyError(e), "error"),
  });

  const total = (query.data ?? []).filter((v) => !v.is_archived).length;

  return (
    <div>
      <BackLink />
      <PageHeader
        eyebrow="Manage"
        title="Vendors"
        description="Where you buy things from. Only managers and admins can see this page, including account numbers."
      >
        <button type="button" onClick={() => setEditing("new")} className={buttonClasses("primary", "md", "mt-5")}>
          <Plus aria-hidden className="size-4" />
          Add a vendor
        </button>
      </PageHeader>

      {total > 6 && (
        <div className="relative mb-4 max-w-md">
          <label htmlFor="vendor-filter" className="sr-only">
            Find a vendor
          </label>
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <input
            id="vendor-filter"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find a vendor"
            className={cn(inputClasses, "pl-10")}
          />
        </div>
      )}

      {query.isPending ? (
        <p className="text-sm text-ink-muted">Loading vendors…</p>
      ) : query.isError ? (
        <p className="text-sm text-out">{friendlyError(query.error)}</p>
      ) : total === 0 ? (
        <Card className="max-w-xl text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
            <Truck aria-hidden className="size-6" strokeWidth={1.75} />
          </span>
          <p className="mt-4 font-medium text-ink">No vendors yet</p>
          <p className="mt-1 text-sm text-ink-muted">
            Add the places you order from, like Amazon, Costco or your linen service. Items can then link to them for quick reordering.
          </p>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {active.map((vendor) => (
            <Card key={vendor.id} className="flex items-start gap-3 p-4 sm:p-5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ink">{vendor.name}</p>
                {vendor.contact_name && <p className="truncate text-sm text-ink-muted">{vendor.contact_name}</p>}
                <div className="mt-2 flex flex-col gap-1 text-sm">
                  {vendor.website && (
                    <a
                      href={vendor.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 truncate text-lagoon hover:underline"
                    >
                      <ExternalLink aria-hidden className="size-3.5 shrink-0" />
                      {displayHost(vendor.website)}
                    </a>
                  )}
                  {vendor.email && (
                    <a href={`mailto:${vendor.email}`} className="inline-flex items-center gap-1.5 truncate text-lagoon hover:underline">
                      <Mail aria-hidden className="size-3.5 shrink-0" />
                      {vendor.email}
                    </a>
                  )}
                  {vendor.phone && (
                    <a href={`tel:${vendor.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 text-lagoon hover:underline">
                      <Phone aria-hidden className="size-3.5 shrink-0" />
                      {vendor.phone}
                    </a>
                  )}
                  {vendor.account_number && <p className="text-ink-muted">Account no. on file</p>}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditing(vendor)}
                aria-label={`Edit ${vendor.name}`}
                className="flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-sand-deep hover:text-ink"
              >
                <Pencil aria-hidden className="size-4" />
              </button>
            </Card>
          ))}
          {q && active.length === 0 && <p className="text-sm text-ink-muted">No vendors match “{filter.trim()}”.</p>}
        </div>
      )}

      {archived.length > 0 && (
        <section className="mt-8">
          <h2 className="eyebrow mb-3">Archived</h2>
          <Card className="p-2 sm:p-3">
            <ul className="divide-y divide-line">
              {archived.map((vendor) => (
                <li key={vendor.id} className="flex items-center gap-3 px-2 py-2.5">
                  <p className="min-w-0 flex-1 truncate text-ink-muted">{vendor.name}</p>
                  <button type="button" onClick={() => restore.mutate(vendor)} disabled={restore.isPending} className={buttonClasses("quiet", "md")}>
                    <ArchiveRestore aria-hidden className="size-4" />
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add a vendor" : "Edit vendor"}>
        {editing !== null && (
          <VendorForm
            vendor={editing === "new" ? null : editing}
            onCancel={() => setEditing(null)}
            onDone={(message) => {
              setEditing(null);
              toast(message);
              return refresh();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function VendorForm(props: { vendor: Vendor | null; onCancel: () => void; onDone: (message: string) => Promise<unknown> }) {
  const { vendor } = props;
  const [form, setForm] = useState({
    name: vendor?.name ?? "",
    website: vendor?.website ?? "",
    contact_name: vendor?.contact_name ?? "",
    email: vendor?.email ?? "",
    phone: vendor?.phone ?? "",
    account_number: vendor?.account_number ?? "",
    notes: vendor?.notes ?? "",
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const blankToNull = (s: string) => s.trim() || null;

  const save = useMutation({
    mutationFn: async () => {
      const values = {
        name: form.name.trim(),
        website: normaliseWebsite(form.website),
        contact_name: blankToNull(form.contact_name),
        email: blankToNull(form.email),
        phone: blankToNull(form.phone),
        account_number: blankToNull(form.account_number),
        notes: blankToNull(form.notes),
      };
      if (vendor) must(await supabase!.from("vendors").update(values).eq("id", vendor.id));
      else must(await supabase!.from("vendors").insert(values));
    },
    onSuccess: () => props.onDone(vendor ? "Saved" : `${form.name.trim()} added`),
  });

  const archive = useMutation({
    mutationFn: async () => must(await supabase!.from("vendors").update({ is_archived: true }).eq("id", vendor!.id)),
    onSuccess: () => props.onDone(`${vendor!.name} archived`),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (form.name.trim()) save.mutate();
  }

  const error = save.error ?? archive.error;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Name" htmlFor="v-name">
        <input id="v-name" value={form.name} onChange={set("name")} maxLength={120} autoFocus={!vendor} className={inputClasses} />
      </Field>
      <Field label="Website" htmlFor="v-web" optional>
        <input id="v-web" value={form.website} onChange={set("website")} inputMode="url" autoCapitalize="none" placeholder="amazon.com" className={inputClasses} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Contact name" htmlFor="v-contact" optional>
          <input id="v-contact" value={form.contact_name} onChange={set("contact_name")} className={inputClasses} />
        </Field>
        <Field label="Phone" htmlFor="v-phone" optional>
          <input id="v-phone" type="tel" value={form.phone} onChange={set("phone")} className={inputClasses} />
        </Field>
      </div>
      <Field label="Email" htmlFor="v-email" optional>
        <input id="v-email" type="email" value={form.email} onChange={set("email")} autoCapitalize="none" className={inputClasses} />
      </Field>
      <Field label="Account number" htmlFor="v-account" optional hint="Your customer number with this vendor, not a bank or card number.">
        <input id="v-account" value={form.account_number} onChange={set("account_number")} autoComplete="off" className={inputClasses} />
      </Field>
      <Field label="Notes" htmlFor="v-notes" optional>
        <textarea id="v-notes" value={form.notes} onChange={set("notes")} rows={2} placeholder="Delivery days, minimum order, rep's name…" className={textareaClasses} />
      </Field>
      <FormError message={error ? friendlyError(error) : null} />
      <FormActions onCancel={props.onCancel} submitLabel={vendor ? "Save" : "Add vendor"} busy={save.isPending} disabled={!form.name.trim()} />
      {vendor && (
        <button
          type="button"
          onClick={() => archive.mutate()}
          disabled={archive.isPending}
          className="mt-1 self-start rounded-lg px-2 py-1 text-sm font-medium text-out hover:bg-out-tint"
        >
          {archive.isPending ? "Archiving…" : "Archive this vendor"}
        </button>
      )}
    </form>
  );
}
