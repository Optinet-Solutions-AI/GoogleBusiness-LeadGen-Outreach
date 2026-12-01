/**
 * api/sites/claim/route.ts — "Yes, I want it" on a sample site (public, called from *.pages.dev).
 *
 * Inputs:  POST text/plain JSON { lead, token, page } (zod: lib/sample-site/visit-rules.ts); Origin
 * Outputs: { success, data: { recorded } } with CORS headers · 403 wrong origin / token · 404 unknown lead · 400 bad body
 * Used by: the "made for you" bar's button on every sample (lib/sample-site/bar.ts)
 *
 * Thin: validate → lib/sample-site/events.ts (outreach_events 'sample_claimed', the lead to Needs reply, the team alert).
 * Nothing is sent to the business.
 */
import { siteCall, sitePreflight } from "@/lib/sample-site/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(req: Request) {
  return sitePreflight(req);
}

export function POST(req: Request) {
  return siteCall("claim", req);
}
