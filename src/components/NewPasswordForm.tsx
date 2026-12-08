import { useState, type FormEvent } from "react";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import { FormError, inputClasses } from "./forms";
import { buttonClasses } from "./ui";
import { cn } from "../lib/cn";
import { PASSWORD_MIN } from "../lib/people";
import { friendlyError, supabase } from "../lib/supabase";

/**
 * "New password" + "Type it again", then saves it to the signed-in account.
 * Used on the first-sign-in screen and on Your account.
 */
export function NewPasswordForm(props: {
  email: string | undefined;
  submitLabel: string;
  size?: "md" | "lg";
  autoFocus?: boolean;
  onDone: () => unknown;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < PASSWORD_MIN) {
      setError(`Use at least ${PASSWORD_MIN} characters. A few words together is easy to remember.`);
      return;
    }
    if (password !== confirm) {
      setError("The two passwords don't match. Type them again.");
      return;
    }
    setBusy(true);
    try {
      const { error: saveError } = await supabase!.auth.updateUser({ password });
      if (saveError) throw saveError;
      setPassword("");
      setConfirm("");
      await props.onDone();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  const fieldClasses = cn(inputClasses, "pr-12");

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {/* Lets password managers save the new password against the right email. */}
      <input type="email" autoComplete="username" value={props.email ?? ""} readOnly hidden />

      <div>
        <label htmlFor="new-password" className="mb-1.5 block text-sm font-medium text-ink">
          New password
        </label>
        <div className="relative">
          <input
            id="new-password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            autoFocus={props.autoFocus}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={fieldClasses}
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide passwords" : "Show passwords"}
            aria-pressed={show}
            className="absolute right-1 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted hover:bg-sand-deep hover:text-ink"
          >
            {show ? <EyeOff aria-hidden className="size-5" strokeWidth={1.75} /> : <Eye aria-hidden className="size-5" strokeWidth={1.75} />}
          </button>
        </div>
        <p className="mt-1.5 text-sm text-ink-muted">At least {PASSWORD_MIN} characters.</p>
      </div>

      <div>
        <label htmlFor="confirm-password" className="mb-1.5 block text-sm font-medium text-ink">
          Type it again
        </label>
        <input
          id="confirm-password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className={fieldClasses}
        />
      </div>

      <FormError message={error} />

      <button
        type="submit"
        disabled={busy || !password || !confirm}
        className={buttonClasses("primary", props.size ?? "md", props.size === "lg" ? "w-full" : "self-start")}
      >
        {busy && <LoaderCircle aria-hidden className="size-5 animate-spin" />}
        {busy ? "Saving…" : props.submitLabel}
      </button>
    </form>
  );
}
