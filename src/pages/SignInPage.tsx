import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate, type Location } from "react-router";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import { BrandedScreen } from "../components/AuthGate";
import { buttonClasses } from "../components/ui";
import { useAuth } from "../lib/auth";
import { friendlyError } from "../lib/supabase";
import { cn } from "../lib/cn";

const inputClasses =
  "h-12 w-full rounded-xl border border-line bg-white px-4 text-base text-ink placeholder:text-ink-muted/60 focus:border-lagoon focus:ring-4 focus:ring-lagoon/10 focus-visible:outline-none";

export function SignInPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: Location } | null)?.from;
  const destination = from ? `${from.pathname}${from.search}${from.hash}` : "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Already signed in (e.g. opened /sign-in from a bookmark): go straight in.
  if (auth.status === "signed-in" && !busy) return <Navigate to={destination} replace />;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    try {
      await auth.signIn(email, password);
      navigate(destination, { replace: true });
    } catch (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  }

  return (
    <BrandedScreen>
      <div className="rounded-2xl border border-line bg-white p-6 shadow-[0_1px_2px_rgba(31,42,48,0.04)]">
        <h1 className="font-display text-2xl font-semibold text-ink">Sign in</h1>
        <p className="mt-1 text-sm text-ink-muted">Use the email and password your manager set up for you.</p>

        <form onSubmit={handleSubmit} noValidate className="mt-6 flex flex-col gap-4">
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-ink">
              Email
            </label>
            <input
              id="email"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClasses}
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-ink">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={cn(inputClasses, "pr-12")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute right-1 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted hover:bg-sand-deep hover:text-ink"
              >
                {showPassword ? (
                  <EyeOff aria-hidden className="size-5" strokeWidth={1.75} />
                ) : (
                  <Eye aria-hidden className="size-5" strokeWidth={1.75} />
                )}
              </button>
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-out-tint px-4 py-3 text-sm text-out">
              {error}
            </p>
          )}

          <button type="submit" disabled={busy} className={buttonClasses("primary", "lg", "mt-1 w-full")}>
            {busy && <LoaderCircle aria-hidden className="size-5 animate-spin" />}
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>

      <p className="mt-6 text-center text-sm leading-relaxed text-ink-muted">
        Forgot your password or need an account?
        <br />
        Ask a manager or admin.
      </p>
    </BrandedScreen>
  );
}
