/**
 * api/leads/[id]/dm/route.ts — the Facebook / Instagram hand-off: what to paste and where (GET), and "Mark DM sent" (POST).
 *
 * Inputs:  GET params.id · POST params.id + body { message?: string, pageUrl?: string }
 * Outputs: GET  { handoff: SocialHandoffView } (free; 404 + a plain sentence when the lead has no page to message)
 *          POST { logged: true, stage } | fail(reason)
 * Used by: components/AssistedDmPanel.tsx "Mark DM sent", components/leads/SocialDmModal.tsx (Leads list)
 *
 * DMs are sent by hand (Meta blocks automated cold DMs), so POST just records the action: an outreach_events row
 * (kind 'dm_sent') and, if the lead is still pre-outreach, stage → 'outreached' (+ the CRM stage event). No paid call.
 * Rules: lib/leads/social-handoff.ts. Workflow: workflows/message_on_social.md.
 */

import { z } from "zod";
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { getDb } from "@/lib/db";
import { recordStageEvent } from "@/lib/lead-stage";
import { loadSocialHandoff } from "@/lib/leads/social-handoff-load";

export const dynamic = "force-dynamic";

const Body = z.object({
  message: z.string().max(4000).optional(),
  pageUrl: z.string().url().max(500).optional(),
});

// Stages before outreach — advancing from any of these to 'outreached' is safe.
const PRE_OUTREACH = ["scraped", "enriched", "generated", "deployed", "needs_email"];

export const GET = withApi(async (_req, { params }) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  if (!z.string().uuid().safeParse(params.id).success) return fail("Not a lead id", 422);
  const handoff = await loadSocialHandoff(params.id);
  if (!handoff) return fail("No Facebook or Instagram page to message for this lead.", 404);
  return ok({ handoff });
});

export const POST = withApi(async (req, { params }) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return fail("Invalid body", 400);

  const db = getDb();
  const { data: lead } = await db.from("leads").select("id,stage").eq("id", params.id).maybeSingle();
  if (!lead) return fail("Lead not found", 404);

  await db.from("outreach_events").insert({
    lead_id: lead.id,
    kind: "dm_sent",
    meta: { via: "manual", message: parsed.data.message ?? null, page_url: parsed.data.pageUrl ?? null },
  });

  let stage = lead.stage as string;
  if (PRE_OUTREACH.includes(stage)) {
    const from = stage;
    stage = "outreached";
    await db.from("leads").update({ stage }).eq("id", lead.id);
    await recordStageEvent(lead.id, stage, from);
  }

  return ok({ logged: true, stage });
});
