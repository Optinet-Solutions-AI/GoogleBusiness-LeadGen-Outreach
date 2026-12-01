/**
 * api/batches/[id]/autopilot/route.ts — "Let Autopilot work this batch" (merged Batches + Autopilot, 1 Dec 2026).
 *
 * Inputs:  POST params.id + { settings } (budget, EU / UK; the rest is chosen on the plan)
 * Outputs: { job } 202 (a work-the-batch mission, planning) · 409 + the plain reason it can't (not finished, Autopilot
 *          already on it, an email running, budget too low) · 503 without the worker / migration 074
 * Used by: components/batches/HandOverButton.tsx
 */
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { isCloudRunConfigured } from "@/lib/services/cloud-run";
import { MISSING_074, createBatchJob, forBrowser } from "@/lib/brain/jobs";
import { handOverBody } from "@/lib/brain/request";

export const maxDuration = 60;

export const POST = withApi(async (req, { params }) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  const parsed = handOverBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid body", 400);
  if (!isCloudRunConfigured()) return fail("Autopilot needs the Cloud Run worker (not available locally).", 503);
  const oidcToken = req.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN || null;
  try {
    const r = await createBatchJob(params.id, { settings: parsed.data.settings, oidcToken });
    return r.ok ? ok({ job: forBrowser(r.job) }, { status: 202 }) : fail(r.message, 409);
  } catch (err) {
    if (err instanceof Error && err.message === MISSING_074) return fail(MISSING_074, 503);
    throw err;
  }
});
