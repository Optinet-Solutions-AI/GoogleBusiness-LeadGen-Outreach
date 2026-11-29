/**
 * api/campaigns/[id]/send-now/route.ts — "Send now" on a running batch email campaign (29 Nov 2026).
 *
 * Inputs:  POST params.id
 * Outputs: { emails } released now (they skip the Mon–Fri 9–17 window; every other send rule applies); 409 + plain
 *          reason when nothing is waiting or the campaign isn't a running email campaign
 * Used by: components/EmailCampaignControls.tsx
 *
 * Thin: lib/campaigns/send-now.ts.
 */
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { sendNowCampaign } from "@/lib/campaigns/send-now";

export const POST = withApi(async (req, { params }) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  const oidcToken = req.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN || null;
  const r = await sendNowCampaign(params.id, { oidcToken });
  return r.ok ? ok({ emails: r.emails }) : fail(r.message, 409);
});
