/**
 * auth/public-paths.ts — the addresses that stay open without signing in (3 Dec 2026). Everything else (the dashboard
 * and its API) needs a sign-in. Pure, safe anywhere.
 *
 * Open: the sign-in page and its API; what businesses and providers reach without an account (sample-site visit / "Yes,
 * I want it" calls, the SMS form, the RateUp test contact form, the Ongage / Stripe / Instantly callbacks); the
 * health check; Next.js files and static files.
 *
 * Inputs:  a request path ("/leads/abc")
 * Outputs: true when it needs no sign-in
 * Used by: middleware.ts
 */

const EXACT = new Set(["/login", "/api/health", "/api/test-form", "/test-form", "/api/sites/claim", "/api/sites/visit", "/favicon.ico", "/robots.txt"]);
const PREFIXES = ["/api/auth/", "/api/webhooks/", "/form/", "/api/form/", "/_next/"];

export function isPublicPath(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (EXACT.has(p)) return true;
  if (PREFIXES.some((x) => p.startsWith(x))) return true;
  // Static files from /public (images, fonts…): a dot in the last part, outside the API.
  if (!p.startsWith("/api/") && /\.[a-z0-9]{2,5}$/i.test(p)) return true;
  return false;
}

/** Is the sign-in lock on? Only env AUTH_REQUIRED = "on" / "1" / "true" (anything else: open, as before 3 Dec). */
export function lockOn(v: string | undefined): boolean {
  return ["on", "1", "true", "yes"].includes((v ?? "").trim().toLowerCase());
}

/** Where to send someone after signing in: only an address inside this app (never another site). */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/login")) return "/";
  return next;
}
