import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { buttonClasses } from "./ui";

export const inputClasses =
  "h-11 w-full rounded-xl border border-line bg-white px-3.5 text-base text-ink placeholder:text-ink-muted/60 focus:border-lagoon focus:ring-4 focus:ring-lagoon/10 focus-visible:outline-none disabled:bg-sand-deep";

export const textareaClasses = cn(inputClasses, "h-auto min-h-24 py-2.5 leading-relaxed");

/** A label, the input itself, and an optional hint underneath. */
export function Field(props: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={props.className}>
      <label htmlFor={props.htmlFor} className="mb-1.5 flex items-baseline gap-2 text-sm font-medium text-ink">
        {props.label}
        {props.optional && <span className="text-xs font-normal text-ink-muted">optional</span>}
      </label>
      {props.children}
      {props.hint && <p className="mt-1.5 text-sm text-ink-muted">{props.hint}</p>}
    </div>
  );
}

/** Red message box for a failed save. */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl bg-out-tint px-4 py-3 text-sm text-out">
      {message}
    </p>
  );
}

/** Cancel + primary button row at the bottom of a dialog form. */
export function FormActions(props: {
  onCancel: () => void;
  submitLabel: string;
  busyLabel?: string;
  busy?: boolean;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <button type="button" onClick={props.onCancel} className={buttonClasses("secondary", "md")}>
        Cancel
      </button>
      <button
        type="submit"
        disabled={props.busy || props.disabled}
        className={buttonClasses(props.danger ? "danger" : "primary", "md")}
      >
        {props.busy ? (props.busyLabel ?? "Saving…") : props.submitLabel}
      </button>
    </div>
  );
}
