import { Link } from "react-router";
import { cn } from "../lib/cn";

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-3" aria-label="Bermuda Club Inventory, home">
      <img
        src="/logo-badge.png"
        alt=""
        width={56}
        height={56}
        className={cn("shrink-0", compact ? "size-10" : "size-14")}
      />
      <span className="leading-tight">
        <span
          className={cn(
            "block font-display font-semibold text-ink",
            compact ? "text-xl" : "text-[1.6rem]",
          )}
        >
          Bermuda Club
        </span>
        <span className="block text-[0.65rem] font-semibold uppercase tracking-[0.22em] text-ink-muted">
          Inventory
        </span>
      </span>
    </Link>
  );
}
