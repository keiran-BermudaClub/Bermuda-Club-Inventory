import { Link, NavLink, Outlet } from "react-router";
import {
  LayoutDashboard,
  MapPin,
  Search,
  Settings2,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import { appEnv, cn } from "../lib/cn";

type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean };

const NAV: NavItem[] = [
  { to: "/", label: "Find", icon: Search, end: true },
  { to: "/locations", label: "Locations", icon: MapPin },
  { to: "/low-stock", label: "Running low", icon: TriangleAlert },
  { to: "/manage", label: "Manage", icon: LayoutDashboard },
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
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_1fr]">
      {/* Desktop / tablet-landscape sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-white/60 px-5 py-7 lg:flex">
        <BrandMark />

        <nav aria-label="Main" className="mt-10 flex flex-col gap-1">
          {NAV.map((item) => (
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

        <div className="mt-auto flex flex-col items-start gap-1 border-t border-line pt-5 text-sm">
          <Link to="/style" className="rounded-lg px-3 py-1.5 text-ink-muted hover:bg-sand-deep hover:text-ink">
            Style guide
          </Link>
          <Link to="/status" className="rounded-lg px-3 py-1.5 text-ink-muted hover:bg-sand-deep hover:text-ink">
            System status
          </Link>
          <div className="mt-3 px-3">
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
            <Link
              to="/status"
              aria-label="System status and settings"
              className="flex size-10 items-center justify-center rounded-xl text-ink-muted hover:bg-sand-deep"
            >
              <Settings2 aria-hidden className="size-5" strokeWidth={1.75} />
            </Link>
          </div>
        </header>

        <main className="flex-1 px-4 pb-28 pt-7 sm:px-6 lg:px-12 lg:pb-14 lg:pt-12">
          <div className="mx-auto max-w-5xl">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Phone / tablet bottom tab bar */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <ul className="mx-auto grid max-w-lg grid-cols-4">
          {NAV.map((item) => (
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
