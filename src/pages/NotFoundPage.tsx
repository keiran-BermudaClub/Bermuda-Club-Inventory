import { Link } from "react-router";
import { buttonClasses, PageHeader } from "../components/ui";

export function NotFoundPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Page not found"
        title="We couldn't find that page."
        description="The link may be old, or the page may have moved. Head back to search to find what you need."
      />
      <Link to="/" className={buttonClasses("primary", "lg")}>
        Back to search
      </Link>
    </div>
  );
}
