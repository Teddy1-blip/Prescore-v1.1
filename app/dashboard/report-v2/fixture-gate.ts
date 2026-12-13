/**
 * Production gate for QA/Lab synthetic fixtures on /dashboard/report-v2.
 * In production (NODE_ENV === 'production'), synthetic fixtures (?lab=... and ?sample=...)
 * are strictly blocked so the route only serves real authenticated dossiers/analyses.
 */
export function isReportFixtureAllowed(
  kind: "lab" | "sample",
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.NODE_ENV === "production") return false;
  if (kind === "lab") {
    return env.PRESCORE_BASE_URL?.replace(/\/$/, "") === "https://prescore-staging-dorogovab.amvera.io";
  }
  return env.PRESCORE_INTERNAL_REPORT_PREVIEW === "1";
}
