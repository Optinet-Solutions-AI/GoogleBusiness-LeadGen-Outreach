/**
 * api/leads/[id]/call-brief/route.ts — the call back brief for the lead's newest interested AI call: read it, or write it.
 *
 * Inputs:  GET params.id · POST params.id (no body)
 * Outputs: GET  { brief: LeadCallBrief | null } (free)
 *          POST { brief: CallBrief } — one OpenAI call (about 1 cent); 429 + a plain sentence within 2 minutes of the
 *               last try; 409 when there's no transcript yet; 404 when the lead had no interested AI call; 503 when
 *               OpenAI is missing / refused
 * Used by: components/calls/CallBriefBox.tsx ("Write the brief" / "Write it again")
 *
 * Thin: lib/calls/call-brief-run.ts. Workflow: workflows/review_call_recordings.md.
 */
import { z } from "zod";
import { withApi } from "@/lib/api-wrap";
import { fail, ok } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { BrainError } from "@/lib/services/openai-brain";
import { BriefTooSoonError, loadLeadCallBrief, NoTranscriptError, requestCallBrief } from "@/lib/calls/call-brief-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const id = z.string().uuid();

export const GET = withApi(async (_req, { params }) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  if (!id.safeParse(params.id).success) return fail("Not a lead id", 422);
  return ok({ brief: await loadLeadCallBrief(params.id) });
});

export const POST = withApi(async (_req, { params }) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  if (!id.safeParse(params.id).success) return fail("Not a lead id", 422);
  try {
    return ok({ brief: await requestCallBrief(params.id) });
  } catch (err) {
    if (err instanceof BriefTooSoonError) return fail(err.message, 429);
    if (err instanceof NoTranscriptError) return fail(err.message, 409);
    if (err instanceof BrainError) {
      if (err.code === "not_configured") return fail("The call back brief isn't switched on (no OpenAI key). Ask the admin.", 503);
      if (err.code === "key_invalid" || err.code === "no_credit") return fail("OpenAI refused the request (key or credit). Ask the admin.", 503);
    }
    const msg = String(err instanceof Error ? err.message : err);
    if (msg === "no call") return fail("This lead has no AI call that ended interested.", 404);
    if (msg === "no brief") return fail("The AI's answer couldn't be used. Try again in a few minutes.", 502);
    return fail(`Couldn't write the brief: ${msg.slice(0, 160)}`, 502);
  }
});
