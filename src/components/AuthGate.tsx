import type { ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { LogOut, RefreshCw } from "lucide-react";
import { firstName, useAuth } from "../lib/auth";
import { friendlyError, isSupabaseConfigured } from "../lib/supabase";
import { NewPasswordForm } from "./NewPasswordForm";
import { buttonClasses } from "./ui";

/** Full-screen centred layout used by the sign-in page and the "can't continue" screens. */
export function CenteredScreen({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-sand px-5 py-12">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}

function LogoHeading() {
  return (
    <div className="mb-8 flex flex-col items-center text-center">
      <img src="/logo-badge.png" alt="" width={88} height={88} className="size-22" />
      <p className="mt-4 font-display text-3xl font-semibold text-ink">Bermuda Club</p>
      <p className="mt-0.5 text-[0.7rem] font-semibold uppercase tracking-[0.24em] text-ink-muted">Inventory</p>
    </div>
  );
}

export function BrandedScreen({ children }: { children: ReactNode }) {
  return (
    <CenteredScreen>
      <LogoHeading />
      {children}
    </CenteredScreen>
  );
}

/** Shown while we check whether this phone/computer is already signed in. */
function LoadingScreen() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-sand" role="status" aria-live="polite">
      <img src="/logo-badge.png" alt="" width={72} height={72} className="size-18 animate-pulse" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

function MessageCard(props: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <BrandedScreen>
      <div className="rounded-2xl border border-line bg-white p-6 text-center">
        <h1 className="font-display text-2xl font-semibold text-ink">{props.title}</h1>
        <div className="mt-2 text-sm leading-relaxed text-ink-muted">{props.children}</div>
        {props.actions && <div className="mt-6 flex flex-col gap-2">{props.actions}</div>}
      </div>
    </BrandedScreen>
  );
}

/**
 * Wraps every page that needs a signed-in, active person.
 * Signed-out visitors are sent to /sign-in and brought back afterwards.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const location = useLocation();

  if (!isSupabaseConfigured) {
    return (
      <MessageCard title="Not connected yet">
        The app can't find its database settings. Add the Supabase values to <code>.env.local</code> (see
        docs/SETUP_ACCOUNTS.md), then restart.
      </MessageCard>
    );
  }

  if (auth.status === "loading") return <LoadingScreen />;

  if (auth.status === "signed-out") {
    return <Navigate to="/sign-in" replace state={{ from: location }} />;
  }

  if (auth.profileStatus === "loading") return <LoadingScreen />;

  const signOutButton = (
    <button type="button" onClick={() => auth.signOut()} className={buttonClasses("secondary", "md", "w-full")}>
      <LogOut aria-hidden className="size-4" />
      Sign out
    </button>
  );

  if (auth.profileStatus === "inactive") {
    return (
      <MessageCard title="Your account is switched off" actions={signOutButton}>
        You're signed in as <span className="font-medium text-ink">{auth.session?.user.email}</span>, but this
        account doesn't have access right now. Ask an admin to switch it back on.
      </MessageCard>
    );
  }

  if (auth.profileStatus === "error") {
    return (
      <MessageCard
        title="Couldn't load your account"
        actions={
          <>
            <button
              type="button"
              onClick={() => auth.refreshProfile()}
              className={buttonClasses("primary", "md", "w-full")}
            >
              <RefreshCw aria-hidden className="size-4" />
              Try again
            </button>
            {signOutButton}
          </>
        }
      >
        {friendlyError(auth.profileError)}
      </MessageCard>
    );
  }

  if (auth.profile?.must_change_password) return <ChoosePasswordScreen />;

  // Without a club there's nothing to show (every list belongs to a club), so say why
  // rather than waiting forever.
  if (auth.sitesStatus === "ready" && auth.sites.length === 0) {
    return (
      <MessageCard
        title={auth.isAdmin ? "No clubs set up yet" : "You're not linked to a club yet"}
        actions={
          <>
            <button type="button" onClick={() => auth.refreshSites()} className={buttonClasses("primary", "md", "w-full")}>
              <RefreshCw aria-hidden className="size-4" />
              Try again
            </button>
            {signOutButton}
          </>
        }
      >
        {auth.isAdmin ? (
          "There isn't a club in the app yet, so there's nothing to show."
        ) : (
          <>
            You're signed in as <span className="font-medium text-ink">{auth.session?.user.email}</span>, but your
            account isn't linked to a club, so there's nothing to show yet. Ask an admin to add you to your club on the
            People page, then tap Try again.
          </>
        )}
      </MessageCard>
    );
  }

  return <>{children}</>;
}

/**
 * First sign-in with a temporary password from an admin: the person chooses
 * their own before going any further. Saving it clears the step in the
 * database, so this screen then gives way to the app.
 */
function ChoosePasswordScreen() {
  const auth = useAuth();
  const name = firstName(auth.profile);
  return (
    <BrandedScreen>
      <div className="rounded-2xl border border-line bg-white p-6 shadow-[0_1px_2px_rgba(31,42,48,0.04)]">
        <h1 className="font-display text-2xl font-semibold text-ink">Choose your password</h1>
        <p className="mt-1 text-sm leading-relaxed text-ink-muted">
          {name ? `Welcome, ${name}. ` : "Welcome. "}
          You signed in with a temporary password. Choose your own to keep using the app. Only you will know it.
        </p>
        <div className="mt-6">
          <NewPasswordForm
            email={auth.session?.user.email}
            submitLabel="Save and continue"
            size="lg"
            autoFocus
            onDone={() => auth.refreshProfile()}
          />
        </div>
      </div>
      <p className="mt-6 text-center text-sm text-ink-muted">
        Not you?{" "}
        <button type="button" onClick={() => auth.signOut()} className="font-medium text-lagoon hover:underline">
          Sign out
        </button>
      </p>
    </BrandedScreen>
  );
}

function NoAccess({ title, back }: { title: string; back: { to: string; label: string } }) {
  return (
    <div className="max-w-xl rounded-2xl border border-line bg-white p-6">
      <h1 className="font-display text-2xl font-semibold text-ink">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted">
        You can still find items, see what's in each location, and record what you take or add.
      </p>
      <Link to={back.to} className={buttonClasses("primary", "md", "mt-5")}>
        {back.label}
      </Link>
    </div>
  );
}

/** Wraps pages only managers and admins should see. Staff get a polite explanation. */
export function ManagersOnly({ children }: { children: ReactNode }) {
  const { isManager } = useAuth();
  if (isManager) return <>{children}</>;
  return <NoAccess title="This area is for managers" back={{ to: "/", label: "Back to search" }} />;
}

/** Wraps pages only admins should see (the location tree, categories, people). */
export function AdminsOnly({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  if (isAdmin) return <>{children}</>;
  return <NoAccess title="This area is for admins" back={{ to: "/manage", label: "Back to Manage" }} />;
}
