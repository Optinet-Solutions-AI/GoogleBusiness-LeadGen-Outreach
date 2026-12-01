/**
 * calls/call-brief-run.ts — write and save the call back brief for an interested AI call (1 Dec 2026).
 *
 * Inputs:  a call_attempts row (transcript, meta.voizo_campaign_id, offer_pitched) + its lead; the offer's ready-made
 *          email as OFFER FACTS; OPENAI_CALL_BRIEF_MODEL via lib/services/openai-brain.ts brainJson (~1 cent);
 *          CALL_BRIEF_MAX_PER_RUN; Voizo GET /calls/:id?include=transcript (free) when the transcript wasn't saved
 * Outputs: call_attempts.meta.brief (CallBrief, lib/calls/call-brief.ts) — or meta.brief_error; meta.brief_tried_at
 *          (the 2-minute cooldown). writeCallBrief · briefBeforeAlert (the call worker; never throws, per-run cap) ·
 *          loadLeadCallBrief (lead page, free) · requestCallBrief ("Write the brief" button)
 * Used by: lib/pipeline/call-scheduler.ts (applyRoute, before the team alert), app/api/leads/[id]/call-brief/route.ts,
 *          app/(dashboard)/leads/[id]/page.tsx
 *
 * When: the call worker writes it as soon as an AI call ends interested (the transcript comes with the finished call).
 * No transcript then, a failed try, or the per-run cap reached → the lead page shows "Write the brief" (fetches the
 * transcript from Voizo if we never saved it). A brief never blocks the call result or the alert.
 */
import "@/lib/server-guard";
import { env } from "@/lib/config";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { brainJson, isBrainConfigured } from "@/lib/services/openai-brain";
import { getCall } from "@/lib/services/voizo";
import { fetchSignals } from "@/lib/lead-signal-data";
import { resolveSegment } from "@/lib/segment";
import { defaultService, SERVICES, serviceEmail } from "@/lib/email/service-templates";
import { serviceOffer, templateLeadOf } from "./talking-points";
import { offerOfVoizoCampaign } from "./talking-points-load";
import { BRIEF_SCHEMA, briefInput, briefInstructions, briefWait, parseCallBrief, readBrief, type CallBrief, type LeadCallBrief } from "./call-brief";

const log = getLogger("call-brief");

export interface BriefCall {
  id: string;
  lead_id: string;
  provider_call_id: string | null;
  offer_pitched: string | null;
  transcript: string | null;
  meta: Record<string, unknown> | null;
}

export interface BriefLead {
  business_name: string | null;
  category: string | null;
  contact_owner_name: string | null;
  demo_url: string | null;
  call_segment: string | null;
  has_website: boolean | null;
  website_kind: string | null;
  needs_improvement: boolean | null;
  signal_type: string | null;
  signal_meta: Record<string, unknown> | null;
  city: string | null;
}

export interface BriefDeps {
  loadCall(attemptId: string): Promise<BriefCall | null>;
  loadLead(leadId: string): Promise<BriefLead | null>;
  /** The offer a Voizo agent pitches (its script), or null. */
  offerOf(voizoCampaignId: string | null): Promise<string | null>;
  ask: typeof brainJson;
  /** Merge these keys into the call's meta (read fresh first, so other writers' keys stay). */
  patchMeta(attemptId: string, patch: Record<string, unknown>): Promise<void>;
  /** The transcript from Voizo (free), or null. */
  fetchTranscript(providerCallId: string): Promise<string | null>;
  saveTranscript(attemptId: string, transcript: string): Promise<void>;
  /** The newest interested AI call on a lead. */
  latestInterested(leadId: string): Promise<(BriefCall & { created_at: string }) | null>;
  now(): Date;
}

const CALL_COLS = "id,lead_id,provider_call_id,offer_pitched,transcript,meta";

const realDeps: BriefDeps = {
  loadCall: async (id) => {
    const { data, error } = await getDb().from("call_attempts").select(CALL_COLS).eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    return (data as BriefCall | null) ?? null;
  },
  loadLead: async (leadId) => {
    const db = getDb();
    const { data, error } = await db
      .from("leads")
      .select("business_name,category,contact_owner_name,demo_url,call_segment,has_website,website_kind,needs_improvement,batch_id")
      .eq("id", leadId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    const l = data as Omit<BriefLead, "signal_type" | "signal_meta" | "city"> & { batch_id: string | null };
    const [signal, batch] = await Promise.all([
      fetchSignals({ ids: [leadId] }).then((m) => m.get(leadId) ?? null).catch(() => null),
      l.batch_id ? db.from("batches").select("city").eq("id", l.batch_id).maybeSingle().then((r) => (r.data as { city: string | null } | null) ?? null) : Promise.resolve(null),
    ]);
    return { ...l, signal_type: signal?.signal_type ?? null, signal_meta: signal?.signal_meta ?? null, city: batch?.city ?? null };
  },
  offerOf: (id) => offerOfVoizoCampaign(id).catch(() => null),
  ask: brainJson,
  patchMeta: async (id, patch) => {
    const db = getDb();
    const { data } = await db.from("call_attempts").select("meta").eq("id", id).maybeSingle();
    const meta = ((data as { meta: Record<string, unknown> | null } | null)?.meta ?? {}) as Record<string, unknown>;
    const { error } = await db.from("call_attempts").update({ meta: { ...meta, ...patch } }).eq("id", id);
    if (error) throw new Error(error.message);
  },
  fetchTranscript: async (callId) => {
    const r = await getCall(callId, { transcript: true });
    return r.ok && r.data.transcript?.trim() ? r.data.transcript : null;
  },
  saveTranscript: async (id, transcript) => {
    const { error } = await getDb().from("call_attempts").update({ transcript }).eq("id", id);
    if (error) throw new Error(error.message);
  },
  latestInterested: async (leadId) => {
    const { data, error } = await getDb()
      .from("call_attempts")
      .select(`${CALL_COLS},created_at`)
      .eq("lead_id", leadId)
      .eq("provider", "voizo")
      .eq("outcome", "interested")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as (BriefCall & { created_at: string }) | null) ?? null;
  },
  now: () => new Date(),
};

/** Write the brief for one call and save it on the call. null = the AI's answer couldn't be used (saved as an error). */
export async function writeCallBrief(
  attemptId: string,
  opts: { source: CallBrief["source"]; transcript?: string | null },
  deps: BriefDeps = realDeps,
): Promise<CallBrief | null> {
  const call = await deps.loadCall(attemptId);
  if (!call) throw new Error("no call");
  const transcript = (opts.transcript ?? call.transcript ?? "").trim();
  if (!transcript) throw new Error("no transcript");
  const lead = await deps.loadLead(call.lead_id);
  if (!lead) throw new Error("no lead");

  // The offer this call pitched: the picked agent's script, else the offer saved on the call, else the lead's segment.
  const agentOffer = await deps.offerOf(typeof call.meta?.voizo_campaign_id === "string" ? call.meta.voizo_campaign_id : null);
  const key = serviceOffer(agentOffer) ?? serviceOffer(call.offer_pitched) ?? defaultService(resolveSegment(lead));
  const offerLabel = SERVICES.find((s) => s.key === key)?.label ?? "Our services";
  const offerFacts = key === "custom" ? "" : serviceEmail(key, templateLeadOf(lead, lead.city)).body;

  const at = deps.now().toISOString();
  const { data, usd } = await deps.ask<unknown>({
    name: "call_brief",
    model: env.OPENAI_CALL_BRIEF_MODEL,
    instructions: briefInstructions(),
    input: briefInput({ transcript, business: lead.business_name ?? "", category: lead.category, offerLabel, offerFacts }),
    schema: BRIEF_SCHEMA,
    maxOutputTokens: 700,
  });
  const brief = parseCallBrief(data, transcript, { model: env.OPENAI_CALL_BRIEF_MODEL, usd, at, source: opts.source });
  await deps.patchMeta(attemptId, brief ? { brief, brief_error: null, brief_tried_at: at } : { brief_error: "The AI's answer couldn't be used.", brief_tried_at: at, brief_usd: usd });
  log.info({ attempt_id: attemptId, ok: !!brief, quote: !!brief?.quote, usd, source: opts.source }, "call_brief.done");
  return brief;
}

let autoThisRun = 0;
/** Start of a call tick: the per-run cap counts from zero again. */
export function resetBriefRun(): void {
  autoThisRun = 0;
}

/**
 * The call worker's brief, right before the team alert. Never throws and never waits on a missing key: no transcript,
 * no OpenAI key, the cap reached, or any failure → null (the lead page offers "Write the brief" instead).
 */
export async function briefBeforeAlert(attemptId: string | null, transcript: string | null | undefined, deps: BriefDeps = realDeps): Promise<CallBrief | null> {
  if (!attemptId || !transcript?.trim()) return null;
  if (!isBrainConfigured()) return null;
  if (autoThisRun >= env.CALL_BRIEF_MAX_PER_RUN) {
    log.info({ attempt_id: attemptId, cap: env.CALL_BRIEF_MAX_PER_RUN }, "call_brief.cap_reached");
    return null;
  }
  autoThisRun += 1;
  try {
    return await writeCallBrief(attemptId, { source: "auto", transcript }, deps);
  } catch (err) {
    log.warn({ attempt_id: attemptId, err: String(err).slice(0, 200) }, "call_brief.failed");
    await deps.patchMeta(attemptId, { brief_error: "Couldn't write the brief this time.", brief_tried_at: deps.now().toISOString() }).catch(() => undefined);
    return null;
  }
}

/** The newest interested AI call on the lead and its brief; null when the lead has none. Free. */
export async function loadLeadCallBrief(leadId: string, deps: BriefDeps = realDeps): Promise<LeadCallBrief | null> {
  const call = await deps.latestInterested(leadId);
  if (!call) return null;
  const meta = call.meta ?? {};
  return {
    attemptId: call.id,
    callAt: call.created_at,
    brief: readBrief(meta),
    waitSeconds: briefWait(typeof meta.brief_tried_at === "string" ? meta.brief_tried_at : null, deps.now()),
    error: typeof meta.brief_error === "string" ? meta.brief_error : null,
  };
}

export class BriefTooSoonError extends Error {
  constructor(readonly waitSeconds: number) {
    super(`The brief was just written. So you don't pay twice, it can be written again in ${waitSeconds} seconds.`);
    this.name = "BriefTooSoonError";
  }
}

export class NoTranscriptError extends Error {
  constructor() {
    super("There's no transcript for this call yet, so there's nothing to write the brief from. Try again in a few minutes.");
    this.name = "NoTranscriptError";
  }
}

/** "Write the brief" on the lead page: the newest interested call, refused within 2 minutes of the last try. */
export async function requestCallBrief(leadId: string, deps: BriefDeps = realDeps): Promise<CallBrief> {
  const call = await deps.latestInterested(leadId);
  if (!call) throw new Error("no call");
  const wait = briefWait(typeof call.meta?.brief_tried_at === "string" ? call.meta.brief_tried_at : null, deps.now());
  if (wait) throw new BriefTooSoonError(wait);
  let transcript = call.transcript?.trim() || null;
  if (!transcript && call.provider_call_id) {
    // Free: Voizo keeps the transcript; we save it so Call logs shows it too.
    transcript = await deps.fetchTranscript(call.provider_call_id).catch(() => null);
    if (transcript) await deps.saveTranscript(call.id, transcript);
  }
  if (!transcript) throw new NoTranscriptError();
  // Claimed before the paid call: a second press (another tab) waits the 2 minutes; a failed try does too.
  await deps.patchMeta(call.id, { brief_tried_at: deps.now().toISOString() });
  const brief = await writeCallBrief(call.id, { source: "button", transcript }, deps);
  if (!brief) throw new Error("no brief");
  return brief;
}
