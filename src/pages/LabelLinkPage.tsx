import { Link, Navigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { QrCode } from "lucide-react";
import { buttonClasses, Card } from "../components/ui";
import { friendlyError, must, supabase } from "../lib/supabase";

/**
 * Where a location's QR label points: /l/K7Q2MX.
 * Short codes keep the QR pattern simple (easier to scan from a distance)
 * and never change, even if the location is renamed or moved.
 */
export function LabelLinkPage() {
  const code = (useParams().code ?? "").trim().toUpperCase();
  const valid = /^[A-Z0-9]{4,12}$/.test(code);

  const lookup = useQuery({
    queryKey: ["label", code],
    enabled: valid,
    queryFn: async () =>
      must(await supabase!.from("locations").select("id, is_archived").eq("qr_code", code).maybeSingle()),
  });

  if (valid && lookup.isPending) return <p className="text-sm text-ink-muted">Opening…</p>;
  if (lookup.isError) return <p className="text-sm text-out">{friendlyError(lookup.error)}</p>;
  if (lookup.data && !lookup.data.is_archived) return <Navigate to={`/locations/${lookup.data.id}`} replace />;

  return (
    <Card className="max-w-xl text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-sand-deep text-ink-muted">
        <QrCode aria-hidden className="size-6" strokeWidth={1.75} />
      </span>
      <p className="mt-4 font-medium text-ink">
        {lookup.data?.is_archived ? "This label's location has been archived" : "This label doesn't match a location"}
      </p>
      <p className="mt-1 text-sm text-ink-muted">
        {lookup.data?.is_archived
          ? "It's no longer in use. Let a manager know so the label can be replaced."
          : "The location may have been removed, or it's at a club you don't have access to. Let a manager know."}
      </p>
      <Link to="/locations" className={buttonClasses("secondary", "md", "mt-5")}>
        Browse locations
      </Link>
    </Card>
  );
}
