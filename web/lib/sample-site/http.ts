/**
 * sample-site/http.ts — the CORS-enabled answers for the sample-site routes (they are called from *.pages.dev).
 *
 * Inputs:  the request (Origin, User-Agent, text body), env.PUBLIC_BASE_URL
 * Outputs: siteCall(kind, req) → the { success, data | error } response with CORS headers · sitePreflight(req) → 204
 * Used by: app/api/sites/visit/route.ts, app/api/sites/claim/route.ts
 *
 * The body is text/plain JSON so the browser sends it without a pre-flight; OPTIONS is answered anyway.
 */
import "@/lib/server-guard";
import { NextResponse } from "next/server";
import { env } from "@/lib/config";
import { isDbConfigured } from "@/lib/safe-db";
import { handleSiteCall } from "./events";
import { allowedOrigin, parseSiteCall } from "./visit-rules";
import { getLogger } from "@/lib/logger";

const log = getLogger("sample-site");

function withCors(res: NextResponse, origin: string | null): NextResponse {
  if (origin) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Content-Type");
    res.headers.set("Access-Control-Max-Age", "86400");
  }
  res.headers.set("Vary", "Origin");
  res.headers.set("Cache-Control", "no-store");
  return res;
}

const json = (body: unknown, status: number, origin: string | null) => withCors(NextResponse.json(body, { status }), origin);

export function sitePreflight(req: Request): NextResponse {
  const origin = allowedOrigin(req.headers.get("origin"), env.PUBLIC_BASE_URL);
  return withCors(new NextResponse(null, { status: origin ? 204 : 403 }), origin);
}

export async function siteCall(kind: "visit" | "claim", req: Request): Promise<NextResponse> {
  const origin = allowedOrigin(req.headers.get("origin"), env.PUBLIC_BASE_URL);
  if (!origin) return json({ success: false, error: "Not allowed" }, 403, null);
  if (!isDbConfigured()) return json({ success: false, error: "Not available" }, 503, origin);
  const input = parseSiteCall(await req.text().catch(() => ""));
  if (!input) return json({ success: false, error: "Bad request" }, 400, origin);
  try {
    const r = await handleSiteCall(kind, input, req.headers.get("user-agent"));
    if (r.status !== 200) return json({ success: false, error: r.error }, r.status, origin);
    return json({ success: true, data: { recorded: r.recorded } }, 200, origin);
  } catch (err) {
    log.error({ kind, err: String(err).slice(0, 300) }, "sample_site.call_failed");
    return json({ success: false, error: "Something went wrong" }, 500, origin);
  }
}
