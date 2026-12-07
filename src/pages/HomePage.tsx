import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  MapPin,
  MessageSquareWarning,
  ScanLine,
  Search,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { PhaseTag } from "../components/ui";
import { cn } from "../lib/cn";
import { firstName, useAuth } from "../lib/auth";

function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

type QuickAction = { label: string; hint: string; icon: LucideIcon; to?: string; phase?: number };

const QUICK_ACTIONS: QuickAction[] = [
  { label: "Browse locations", hint: "Rooms, closets and shelves", icon: MapPin, to: "/locations" },
  { label: "Running low", hint: "What needs restocking", icon: TriangleAlert, to: "/low-stock" },
  { label: "Report a problem", hint: "Missing, damaged or misplaced", icon: MessageSquareWarning, phase: 2 },
  { label: "Scan a shelf", hint: "Point your camera at a QR label", icon: ScanLine, phase: 4 },
];

function QuickActionTile({ action }: { action: QuickAction }) {
  const Icon = action.icon;
  const content: ReactNode = (
    <>
      <span className="flex size-11 items-center justify-center rounded-xl bg-lagoon-tint text-lagoon">
        <Icon aria-hidden className="size-5" strokeWidth={1.75} />
      </span>
      <span className="mt-4 block font-medium text-ink">{action.label}</span>
      <span className="mt-0.5 block text-sm leading-snug text-ink-muted">{action.hint}</span>
      {action.phase && <PhaseTag phase={action.phase} className="absolute right-3 top-3" />}
    </>
  );
  const base = "relative block rounded-2xl border border-line bg-white p-4 transition sm:p-5";

  return action.to ? (
    <Link to={action.to} className={cn(base, "hover:border-lagoon/40 hover:shadow-sm")}>
      {content}
    </Link>
  ) : (
    <div aria-disabled="true" className={cn(base, "opacity-75")}>
      {content}
    </div>
  );
}

export function HomePage() {
  const { profile, isManager } = useAuth();
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const name = firstName(profile);

  return (
    <div>
      <p className="eyebrow mb-3">
        {greeting()}
        {name && `, ${name}`}
      </p>
      <h1 className="font-display text-4xl font-semibold leading-[1.1] text-ink sm:text-5xl">
        What are you looking for?
      </h1>

      <form
        role="search"
        className="mt-6 max-w-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(query.trim());
        }}
      >
        <label htmlFor="inventory-search" className="sr-only">
          Search inventory
        </label>
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-muted"
          />
          <input
            id="inventory-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            enterKeyHint="search"
            autoComplete="off"
            placeholder="Try “towels”, “shampoo” or “Sim 2”"
            className="h-14 w-full rounded-2xl border border-line bg-white pl-12 pr-4 text-lg text-ink shadow-[0_1px_2px_rgba(31,42,48,0.05)] placeholder:text-ink-muted/70 focus:border-lagoon focus:ring-4 focus:ring-lagoon/10 focus-visible:outline-none"
          />
        </div>
      </form>

      {submitted && (
        <p
          role="status"
          className="mt-4 max-w-2xl rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink-muted"
        >
          Search arrives in the next step (1D). You searched for{" "}
          <span className="font-medium text-ink">“{submitted}”</span>.
          {isManager && (
            <>
              {" "}For now, find items in{" "}
              <Link to="/manage/items" className="font-medium text-lagoon hover:underline">
                Manage › Items
              </Link>
              .
            </>
          )}
        </p>
      )}

      <section aria-label="Quick actions" className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {QUICK_ACTIONS.map((action) => (
          <QuickActionTile key={action.label} action={action} />
        ))}
      </section>
    </div>
  );
}
