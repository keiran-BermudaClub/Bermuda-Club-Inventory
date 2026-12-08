import { NavLink, Outlet, ScrollRestoration } from "react-router";
import { LayoutDashboard, MapPin, Search, TriangleAlert, type LucideIcon } from "lucide-react";
import { BrandMark } from "./BrandMark";
import { Avatar } from "./ui";
import { appEnv, cn } from "../lib/cn";
import { initials, ROLE_LABELS, useAuth } from "../lib/auth";

type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean; managersOnly?: boolean };

const NAV: NavItem[] = [
  { to: "/", label: "Find", icon: Search, end: true },
  { to: "/locations", label: "Locations", icon: MapPin },
  { to: "/low-stock", label: "Running low", icon: TriangleAlert },
  { to: "/manage", label: "Manage", icon: LayoutDashboard, managersOnly: true },
];

const ENV_LABELS: Record<string, string> = {
  local: "Local preview",
  staging: "Staging",
  production: "",
};

function EnvBadge() {
  const label = ENV_LABELS[appEnv] ?? appEnv;
  if (!label) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-sand-deep px-2.5 py-1 text-[0.7rem] font-semibold text-ink-muted">
      <span aria-hidden className="size-1.5 rounded-full bg-bermuda-pink" />
      {label}
    </span>
  );
}

export function AppShell() {
  const auth = useAuth();
  const nav = NAV.filter((item) => !item.managersOnly || auth.isManager);
  const myInitials = initials(auth.profile);
  // Only worth showing once there is more than one club to choose from.
  const siteLabel = auth.sites.length > 1 ? auth.currentSite?.name : undefined;

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_1fr]">
      {/* Desktop / tablet-landscape sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-white/60 px-5 py-7 lg:flex">
        <BrandMark />
        {siteLabel && (
          <p className="mt-4 rounded-lg bg-lagoon-tint px-3 py-1.5 text-sm font-medium text-lagoon">{siteLabel}</p>
        )}

        <nav aria-label="Main" className="mt-10 flex flex-col gap-1">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-[0.95rem] font-medium transition-colors",
                  isActive ? "bg-blush text-ink" : "text-ink-muted hover:bg-sand-deep hover:text-ink",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon
                    aria-hidden
                    className={cn("size-5", isActive && "text-pink-deep")}
                    strokeWidth={1.75}
                  />
                  {item.label}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto border-t border-line pt-5">
          <NavLink
            to="/account"
            className={({ isActive }) =>
              cn(
                "flex items-center gap-3 rounded-xl px-2 py-2 transition-colors",
                isActive ? "bg-blush" : "hover:bg-sand-deep",
              )
            }
          >
            <Avatar initials={myInitials} />
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-medium text-ink">
                {auth.profile?.full_name || "Your account"}
              </span>
              <span className="block text-xs text-ink-muted">{auth.role ? ROLE_LABELS[auth.role].label : ""}</span>
            </span>
          </NavLink>
          <div className="mt-4 px-2">
            <EnvBadge />
          </div>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col">
        {/* Phone / tablet header */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-sand/90 px-4 py-3 backdrop-blur lg:hidden">
          <BrandMark compact />
          <div className="flex items-center gap-2">
            <EnvBadge />
            <NavLink
              to="/account"
              aria-label="Your account and settings"
              className="flex size-10 items-center justify-center rounded-full hover:bg-sand-deep"
            >
              <Avatar initials={myInitials} />
            </NavLink>
          </div>
        </header>
        {siteLabel && (
          <p className="border-b border-line bg-lagoon-tint px-4 py-1.5 text-center text-xs font-medium text-lagoon lg:hidden">
            {siteLabel}
          </p>
        )}

        <main className="flex-1 px-4 pb-28 pt-7 sm:px-6 lg:px-12 lg:pb-14 lg:pt-12">
          <div className="mx-auto max-w-5xl">
            <Outlet />
          </div>
        </main>
        {/*
          New pages open at the top; Back returns to where you were.
          The first page opened in a tab is remembered by its address, so typing
          a different address doesn't open it scrolled to where the last one was.
        */}
        <ScrollRestoration getKey={(l) => (l.key === "default" ? `${l.pathname}${l.search}` : l.key)} />
      </div>

      {/* Phone / tablet bottom tab bar */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <ul className={cn("mx-auto grid max-w-lg", nav.length === 4 ? "grid-cols-4" : "grid-cols-3")}>
          {nav.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "relative flex h-16 flex-col items-center justify-center gap-1 text-[0.7rem] font-medium",
                    isActive ? "text-ink" : "text-ink-muted",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span aria-hidden className="absolute inset-x-7 top-0 h-0.5 rounded-full bg-bermuda-pink" />
                    )}
                    <item.icon
                      aria-hidden
                      className={cn("size-6", isActive && "text-pink-deep")}
                      strokeWidth={1.75}
                    />
                    {item.label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
