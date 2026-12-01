/**
 * api/sites/visit/route.ts — a sample site reports that a real person has it open (public, called from *.pages.dev).
 *
 * Inputs:  POST text/plain JSON { lead, token, seconds, scrolled, page } (zod: lib/sample-site/visit-rules.ts); Origin
 * Outputs: { success, data: { recorded } } with CORS headers · 403 wrong origin / token · 404 unknown lead · 400 bad body
 * Used by: the "made for you" bar's script on every sample (lib/sample-site/bar.ts)
 *
 * Thin: validate → lib/sample-site/events.ts (outreach_events 'sample_viewed' + the team alert; rules in visit-rules.ts).
 */
import { siteCall, sitePreflight } from "@/lib/sample-site/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(req: Request) {
  return sitePreflight(req);
}

export function POST(req: Request) {
  return siteCall("visit", req);
}
