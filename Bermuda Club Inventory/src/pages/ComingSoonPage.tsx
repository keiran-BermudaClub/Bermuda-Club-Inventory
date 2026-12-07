import { Link } from "react-router";
import { ArrowLeft, Sparkles } from "lucide-react";
import { buttonClasses, Card, PageHeader } from "../components/ui";

export function ComingSoonPage(props: { title: string; phase: number; description: string }) {
  return (
    <div>
      <PageHeader eyebrow={`Coming in Phase ${props.phase}`} title={props.title} />
      <Card className="max-w-2xl">
        <div className="flex gap-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blush text-pink-deep">
            <Sparkles aria-hidden className="size-5" strokeWidth={1.75} />
          </span>
          <div>
            <p className="leading-relaxed text-ink">{props.description}</p>
            <p className="mt-2 text-sm text-ink-muted">
              This screen is part of Phase {props.phase} of the build plan.
            </p>
          </div>
        </div>
      </Card>
      <Link to="/" className={buttonClasses("quiet", "md", "mt-6 -ml-2")}>
        <ArrowLeft aria-hidden className="size-4" />
        Back to search
      </Link>
    </div>
  );
}
