import { useState } from "react";
import { categoryIcon } from "../lib/categoryIcons";
import { cn } from "../lib/cn";
import { photoUrl } from "../lib/photos";

/**
 * An item's photo, or its category icon when there's no photo yet
 * (or the photo can't be loaded, e.g. offline).
 */
export function ItemPhoto(props: {
  path: string | null | undefined;
  icon?: string | null;
  size?: "thumb" | "full";
  className?: string;
  alt?: string;
}) {
  const { path, size = "thumb" } = props;
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const url = path && failedPath !== path ? photoUrl(path, size) : null;
  const Icon = categoryIcon(props.icon);

  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden bg-lagoon-tint text-lagoon",
        props.className ?? "size-12 rounded-xl",
      )}
    >
      {url ? (
        <img
          src={url}
          alt={props.alt ?? ""}
          loading="lazy"
          decoding="async"
          onError={() => setFailedPath(path ?? null)}
          className="size-full object-cover"
        />
      ) : (
        <Icon aria-hidden className={size === "full" ? "size-12" : "size-[45%]"} strokeWidth={1.5} />
      )}
    </span>
  );
}
