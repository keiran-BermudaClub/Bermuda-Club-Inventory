import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, KeyRound, LogOut } from "lucide-react";
import { InstallSection } from "../components/InstallHelp";
import { NewPasswordForm } from "../components/NewPasswordForm";
import { Avatar, buttonClasses, Card, PageHeader } from "../components/ui";
import { initials, ROLE_LABELS, useAuth } from "../lib/auth";
import { friendlyError, supabase } from "../lib/supabase";

const NAME_MAX = 120;

function NameForm() {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const [name, setName] = useState(profile?.full_name ?? "");
  const [saved, setSaved] = useState(false);

  useEffect(() => setName(profile?.full_name ?? ""), [profile?.full_name]);

  const save = useMutation({
    mutationFn: async (fullName: string) => {
      const { error } = await supabase!.from("profiles").update({ full_name: fullName }).eq("id", profile!.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      setSaved(true);
    },
  });

  const trimmed = name.trim();
  const unchanged = trimmed === (profile?.full_name ?? "").trim();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trimmed || unchanged) return;
    save.mutate(trimmed);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <label htmlFor="full-name" className="text-sm font-medium text-ink">
        Your name
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="full-name"
          value={name}
          maxLength={NAME_MAX}
          autoComplete="name"
          onChange={(e) => {
            setName(e.target.value);
            setSaved(false);
          }}
          className="h-11 w-full rounded-xl border border-line bg-white px-4 text-base text-ink focus:border-lagoon focus:ring-4 focus:ring-lagoon/10 focus-visible:outline-none sm:max-w-sm"
        />
        <button
          type="submit"
          disabled={!trimmed || unchanged || save.isPending}
          className={buttonClasses("primary", "md", "shrink-0")}
        >
          {save.isPending ? "Saving…" : "Save name"}
        </button>
      </div>
      <p className="text-sm text-ink-muted" role="status">
        {save.isError ? (
          <span className="text-out">{friendlyError(save.error)}</span>
        ) : saved && unchanged ? (
          <span className="inline-flex items-center gap-1 text-ok">
            <Check aria-hidden className="size-4" /> Saved
          </span>
        ) : !trimmed ? (
          "Your name can't be empty."
        ) : (
          "Shown to colleagues next to the changes you make."
        )}
      </p>
    </form>
  );
}

function PasswordCard() {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);

  return (
    <Card>
      <h2 className="font-display text-xl font-semibold text-ink">Password</h2>
      {open ? (
        <div className="mt-4 max-w-sm">
          <NewPasswordForm
            email={session?.user.email}
            submitLabel="Change password"
            autoFocus
            onDone={() => {
              setOpen(false);
              setChanged(true);
            }}
          />
          <button type="button" onClick={() => setOpen(false)} className={buttonClasses("quiet", "md", "mt-2 -ml-2")}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink-muted" role="status">
            {changed ? (
              <span className="inline-flex items-center gap-1 text-ok">
                <Check aria-hidden className="size-4" /> Password changed. Use the new one next time you sign in.
              </span>
            ) : (
              "Forgot it? An admin can give you a temporary one."
            )}
          </p>
          <button
            type="button"
            onClick={() => {
              setOpen(true);
              setChanged(false);
            }}
            className={buttonClasses("secondary", "md", "shrink-0 self-start sm:self-auto")}
          >
            <KeyRound aria-hidden className="size-4" />
            Change password
          </button>
        </div>
      )}
    </Card>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-4 sm:flex-row sm:gap-6">
      <dt className="w-32 shrink-0 text-sm font-medium text-ink">{label}</dt>
      <dd className="flex-1 text-sm text-ink">{children}</dd>
    </div>
  );
}

export function AccountPage() {
  const auth = useAuth();
  const role = auth.role ? ROLE_LABELS[auth.role] : null;

  return (
    <div>
      <PageHeader eyebrow="Settings" title="Your account" />

      <div className="flex max-w-3xl flex-col gap-5">
        <Card>
          <div className="mb-5 flex items-center gap-4">
            <Avatar initials={initials(auth.profile)} className="size-14 text-lg" />
            <div className="min-w-0">
              <p className="truncate font-display text-2xl font-semibold text-ink">
                {auth.profile?.full_name || "Your name"}
              </p>
              <p className="truncate text-sm text-ink-muted">{auth.session?.user.email}</p>
            </div>
          </div>
          <NameForm />
        </Card>

        <Card>
          <h2 className="font-display text-xl font-semibold text-ink">Access</h2>
          <dl className="mt-1 divide-y divide-line">
            <DetailRow label="Role">
              <span className="inline-flex rounded-full bg-lagoon-tint px-2.5 py-0.5 text-xs font-semibold text-lagoon">
                {role?.label}
              </span>
              <p className="mt-1.5 text-ink-muted">{role?.description}</p>
            </DetailRow>
            <DetailRow label="Club">
              {auth.sites.length > 1 ? (
                <>
                  <label htmlFor="site-picker" className="sr-only">
                    Club you're working in
                  </label>
                  <select
                    id="site-picker"
                    value={auth.currentSite?.id ?? ""}
                    onChange={(e) => auth.setCurrentSiteId(e.target.value)}
                    className="h-11 w-full rounded-xl border border-line bg-white px-3 text-base text-ink focus:border-lagoon focus:ring-4 focus:ring-lagoon/10 focus-visible:outline-none sm:max-w-sm"
                  >
                    {auth.sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1.5 text-ink-muted">Search and locations show this club's stock.</p>
                </>
              ) : auth.currentSite ? (
                <>
                  {auth.currentSite.name}
                  {auth.isAdmin && (
                    <p className="mt-1.5 text-ink-muted">When you add more clubs, you can switch between them here.</p>
                  )}
                </>
              ) : (
                <span className="text-ink-muted">
                  You haven't been added to a club yet. Ask an admin to add you.
                </span>
              )}
            </DetailRow>
          </dl>
        </Card>

        <PasswordCard />

        <Card>
          <h2 className="mb-3 font-display text-xl font-semibold text-ink">App on your home screen</h2>
          <InstallSection />
        </Card>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <nav aria-label="More settings" className="flex flex-col gap-1 sm:flex-row sm:gap-2">
            <Link
              to="/status"
              className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-lagoon hover:bg-lagoon-tint"
            >
              System status <ChevronRight aria-hidden className="size-4" />
            </Link>
            <Link
              to="/style"
              className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-lagoon hover:bg-lagoon-tint"
            >
              Style guide <ChevronRight aria-hidden className="size-4" />
            </Link>
          </nav>
          <button type="button" onClick={() => auth.signOut()} className={buttonClasses("secondary", "md")}>
            <LogOut aria-hidden className="size-4" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
