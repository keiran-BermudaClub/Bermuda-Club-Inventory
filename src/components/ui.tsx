import type { ReactNode } from "react";
import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";
import { cn } from "../lib/cn";
import type { StockStatus } from "../lib/stock";

/* ---------- Buttons ---------- */

type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
type ButtonSize = "md" | "lg";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-lagoon text-white hover:bg-lagoon-dark",
  secondary: "border border-line bg-white text-ink hover:bg-sand-deep",
  quiet: "text-lagoon hover:bg-lagoon-tint",
  danger: "bg-out text-white hover:bg-out-dark",
};

const buttonSizes: Record<ButtonSize, string> = {
  md: "h-11 px-4 text-sm",
  lg: "h-14 px-6 text-base", // staff actions: big, easy tap targets
};

/** Class names for a button or a link styled as a button. */
export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  extra?: string,
): string {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors",
    "disabled:pointer-events-none disabled:opacity-50",
    buttonVariants[variant],
    buttonSizes[size],
    extra,
  );
}

/* ---------- Page header ---------- */

export function PageHeader(props: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="mb-8">
      {props.eyebrow && <p className="eyebrow mb-2">{props.eyebrow}</p>}
      <h1 className="font-display text-4xl font-semibold leading-[1.1] text-ink sm:text-5xl">
        {props.title}
      </h1>
      {props.description && (
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-ink-muted">{props.description}</p>
      )}
      {props.children}
    </header>
  );
}

/* ---------- Card ---------- */

export function Card(props: { className?: string; children: ReactNode }) {
  // List cards pass their own padding ("p-0" so rows reach the edges). cn() only
  // joins class names (it can't tell p-0 should replace p-5), so leave ours out then.
  const ownPadding = /(^|\s)p-\d/.test(props.className ?? "");
  return (
    <div className={cn("rounded-2xl border border-line bg-white", !ownPadding && "p-5 sm:p-6", props.className)}>
      {props.children}
    </div>
  );
}

/* ---------- Avatar (initials in a blush circle) ---------- */

export function Avatar({ initials, className }: { initials: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-blush font-semibold text-pink-deep",
        className ?? "size-9 text-xs",
      )}
    >
      {initials}
    </span>
  );
}

/* ---------- Stock status badge (color + icon + word, never color alone) ---------- */

const stockStatusConfig = {
  ok: { label: "In stock", Icon: CircleCheck, badge: "bg-ok-tint text-ok", icon: "text-ok" },
  low: { label: "Low", Icon: TriangleAlert, badge: "bg-low-tint text-low", icon: "text-low-icon" },
  out: { label: "Out", Icon: CircleX, badge: "bg-out-tint text-out", icon: "text-out" },
} as const;

export function StockStatusBadge({ status }: { status: StockStatus }) {
  const { label, Icon, badge, icon } = stockStatusConfig[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold",
        badge,
      )}
    >
      <Icon aria-hidden className={cn("size-3.5", icon)} strokeWidth={2.25} />
      {label}
    </span>
  );
}

/* ---------- "Coming in Phase N" tag ---------- */

export function PhaseTag({ phase, className }: { phase: number | string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full bg-blush px-2 py-0.5 text-[0.7rem] font-semibold text-pink-deep",
        className,
      )}
    >
      Phase {phase}
    </span>
  );
}

/* ---------- Location path: "Front Area › Front Desk › Top Cabinet" ---------- */

export function LocationPath({ path, className }: { path: string[]; className?: string }) {
  return (
    <span className={cn("text-sm text-ink-muted", className)}>
      {path.map((part, i) => (
        <span key={`${part}-${i}`}>
          {i > 0 && (
            <span aria-hidden className="mx-1.5 text-line">
              ›
            </span>
          )}
          <span className={i === path.length - 1 ? "font-medium text-ink" : undefined}>{part}</span>
        </span>
      ))}
    </span>
  );
}
