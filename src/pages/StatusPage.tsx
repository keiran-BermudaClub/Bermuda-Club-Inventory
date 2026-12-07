import type { ReactNode } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { buttonClasses, Card, PageHeader } from "../components/ui";
import { appEnv, cn } from "../lib/cn";
import { checkSupabaseHealth, isSupabaseConfigured, supabaseUrl } from "../lib/supabase";
import { ROLE_LABELS, useAuth } from "../lib/auth";

type Tone = "ok" | "error" | "neutral" | "pending";

const toneDot: Record<Tone, string> = {
  ok: "bg-ok",
  error: "bg-out",
  neutral: "bg-ink-muted/40",
  pending: "bg-low-icon animate-pulse",
};

function StatusRow(props: { label: string; tone: Tone; value: string; detail?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-start sm:gap-6">
      <dt className="w-44 shrink-0 font-medium text-ink">{props.label}</dt>
      <dd className="flex-1">
        <span className="inline-flex items-center gap-2 text-ink">
          <span aria-hidden className={cn("size-2 rounded-full", toneDot[props.tone])} />
          {props.value}
        </span>
        {props.detail && <div className="mt-1 text-sm text-ink-muted">{props.detail}</div>}
      </dd>
    </div>
  );
}

export function StatusPage() {
  const auth = useAuth();
  const health = useQuery({
    queryKey: ["supabase-health"],
    queryFn: checkSupabaseHealth,
    enabled: isSupabaseConfigured,
    retry: false,
  });

  let dbTone: Tone = "neutral";
  let dbValue = "Not connected yet";
  let dbDetail: ReactNode = "Add the Supabase values to .env.local (see docs/SETUP_ACCOUNTS.md).";
  if (isSupabaseConfigured) {
    if (health.isPending || health.isFetching) {
      dbTone = "pending";
      dbValue = "Checking…";
      dbDetail = undefined;
    } else if (health.isError) {
      dbTone = "error";
      dbValue = "Can't reach the database";
      dbDetail = health.error.message;
    } else {
      dbTone = "ok";
      dbValue = "Connected";
      dbDetail = supabaseUrl ? new URL(supabaseUrl).host : undefined;
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Settings"
        title="System status"
        description="A quick health check of the pieces that make the inventory app work."
      />

      <Card className="max-w-3xl">
        <dl className="divide-y divide-line">
          <StatusRow
            label="App"
            tone="ok"
            value="Running"
            detail={`Environment: ${appEnv} · Build: ${import.meta.env.MODE}`}
          />
          <StatusRow label="Database" tone={dbTone} value={dbValue} detail={dbDetail} />
          <StatusRow
            label="Sign-in"
            tone={auth.status === "signed-in" ? "ok" : "neutral"}
            value={auth.status === "signed-in" ? "Signed in" : "Signed out"}
            detail={
              auth.status === "signed-in"
                ? `${auth.session?.user.email} · ${auth.role ? ROLE_LABELS[auth.role].label : ""} · ${
                    auth.sites.length === 1 ? "1 club" : `${auth.sites.length} clubs`
                  }`
                : undefined
            }
          />
          <StatusRow label="Email alerts" tone="neutral" value="Arrives in Phase 3" />
        </dl>
        {isSupabaseConfigured && (
          <button
            type="button"
            onClick={() => health.refetch()}
            className={buttonClasses("secondary", "md", "mt-4")}
          >
            <RefreshCw aria-hidden className={cn("size-4", health.isFetching && "animate-spin")} />
            Check again
          </button>
        )}
      </Card>

      <p className="mt-6 text-sm text-ink-muted">
        Looking for colors, type and components?{" "}
        <Link to="/style" className="font-medium text-lagoon underline-offset-4 hover:underline">
          Open the style guide
        </Link>
        .
      </p>
    </div>
  );
}
