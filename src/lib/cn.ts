/** Joins class names, skipping empty/false values. */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

export const appEnv = import.meta.env.VITE_APP_ENV?.trim() || "local";
