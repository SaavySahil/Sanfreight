import { redirect } from "next/navigation";

// Canonical jobs listing is /career and canonical job detail is
// /career/<slug>. next.config.ts permanently redirects /job-offers and
// /en/job-offers to /career before this route is reached; this stays as a
// belt-and-braces redirect for direct internal hits.
export default function JobsPageRedirect() {
  redirect("/career");
}
