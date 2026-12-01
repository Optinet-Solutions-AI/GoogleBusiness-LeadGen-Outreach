/**
 * sample-site/events.ts — record a real person opening their sample site, or clicking "Yes, I want it", and tell the team.
 *
 * Inputs:  a checked SiteCallInput (lib/sample-site/visit-rules.ts) + the caller's User-Agent; the lead row; the last
 *          sample_viewed / sample_claimed event; Test mode (the alert says [TEST] while it is on)
 * Outputs: outreach_events kind 'sample_viewed' (meta: seconds, scrolled, page, agent) or 'sample_claimed' (meta: page,
 *          agent, opted_out); a claim sets leads.inbox_status='needs_reply' (which also stops a running sequence);
 *          notifyTeam({ reason: 'sample_viewed' | 'sample_claimed' }) — the alert itself is de-duplicated (one a day per
 *          lead for views, one ever per lead for claims). Returns { status, recorded, reason? }.
 * Used by: app/api/sites/visit/route.ts, app/api/sites/claim/route.ts
 *
 * A visit / claim before the business was sent anything is one of us (only we have the link): not recorded.
 * Nothing is ever sent to the business. A wrong token = 403, an unknown lead = 404; every other skip answers 200 so a
 * sample never shows an error for a visit we simply don't record.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { getTestMode } from "@/lib/test-mode";
import { actLink, notifyTeam } from "@/lib/alerts/notify";
import type { TeamAlert } from "@/lib/alerts/rules";
import { beaconSecret } from "./secret";
import { tokenMatches } from "./token";
import { claimSummary, shortAgent, siteCallDecision, visitSummary, type SiteCallInput, type SiteCallSkip } from "./visit-rules";

const log = getLogger("sample-site");

type Kind = "visit" | "claim";
const EVENT: Record<Kind, "sample_viewed" | "sample_claimed"> = { visit: "sample_viewed", claim: "sample_claimed" };
/** What counts as having sent the business something (and with it, the sample's link). */
const SENT_KINDS = ["email_sent", "contact_form_sent", "sms_sent", "dm_sent"];

export interface SiteLead {
  id: string;
  business_name: string;
  lifecycle_stage: string | null;
}

export interface SiteEventDeps {
  secret(): string;
  loadLead(id: string): Promise<SiteLead | null>;
  lastEventAt(leadId: string, kind: string): Promise<string | null>;
  /** Has the business been sent anything (email, contact form, text)? Before that, only we have the link. */
  sentToLead(leadId: string): Promise<boolean>;
  record(leadId: string, kind: string, meta: Record<string, unknown>): Promise<void>;
  markNeedsReply(leadId: string): Promise<void>;
  testMode(): Promise<boolean>;
  alert(a: TeamAlert): Promise<unknown>;
  now(): Date;
}

const realDeps: SiteEventDeps = {
  secret: beaconSecret,
  loadLead: async (id) => {
    const { data, error } = await getDb().from("leads").select("id,business_name,lifecycle_stage").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    return (data as SiteLead | null) ?? null;
  },
  lastEventAt: async (leadId, kind) => {
    const { data } = await getDb()
      .from("outreach_events")
      .select("created_at")
      .eq("lead_id", leadId)
      .eq("kind", kind)
      .order("created_at", { ascending: false })
      .limit(1);
    return ((data ?? []) as { created_at: string }[])[0]?.created_at ?? null;
  },
  sentToLead: async (leadId) => {
    const { data, error } = await getDb()
      .from("outreach_events")
      .select("id")
      .eq("lead_id", leadId)
      .in("kind", SENT_KINDS)
      .limit(1);
    // Unreadable: count it as sent, so a real visitor is never missed.
    if (error) return true;
    return (data ?? []).length > 0;
  },
  record: async (leadId, kind, meta) => {
    const { error } = await getDb().from("outreach_events").insert({ lead_id: leadId, kind, meta });
    if (error) throw new Error(error.message);
  },
  markNeedsReply: async (leadId) => {
    const { error } = await getDb().from("leads").update({ inbox_status: "needs_reply", inbox_read_at: null }).eq("id", leadId);
    if (error) log.warn({ lead_id: leadId, err: error.message }, "sample_claim.inbox_flag_failed");
  },
  // Fail-closed like everywhere else: an unreadable setting counts as Test mode on (the alert is marked [TEST]).
  testMode: async () => (await getTestMode().catch(() => ({ on: true }))).on,
  alert: (a) => notifyTeam(a),
  now: () => new Date(),
};

export type SiteCallResult =
  | { status: 200; recorded: boolean; reason?: SiteCallSkip }
  | { status: 403 | 404; recorded: false; error: string };

/** Handle one visit / claim call from a sample site. */
export async function handleSiteCall(
  kind: Kind,
  input: SiteCallInput,
  userAgent: string | null,
  deps: SiteEventDeps = realDeps,
): Promise<SiteCallResult> {
  if (!tokenMatches(input.lead, input.token, deps.secret())) return { status: 403, recorded: false, error: "Not allowed" };
  const lead = await deps.loadLead(input.lead);
  if (!lead) return { status: 404, recorded: false, error: "Not found" };

  // Test mode on: testers open real samples from redirected test emails. Their visits / claims are kept under their
  // own kinds and never touch the real lead's Inbox or use up its alert (review fix, 1 Dec 2026).
  const test = await deps.testMode();
  const event = test ? (`${EVENT[kind]}_test` as const) : EVENT[kind];
  const now = deps.now();
  const skip = siteCallDecision(kind, {
    lifecycleStage: lead.lifecycle_stage,
    lastAt: await deps.lastEventAt(lead.id, event),
    userAgent,
    now,
    sent: await deps.sentToLead(lead.id),
  });
  if (skip) {
    log.info({ lead_id: lead.id, kind, skip }, "sample_site.skipped");
    return { status: 200, recorded: false, reason: skip };
  }

  const agent = shortAgent(userAgent);
  const optedOut = lead.lifecycle_stage === "unsubscribed" || lead.lifecycle_stage === "dnc";
  const meta: Record<string, unknown> =
    kind === "visit"
      ? { seconds: input.seconds ?? null, scrolled: input.scrolled ?? false, page: input.page ?? "home", agent, test }
      : { page: input.page ?? "home", agent, opted_out: optedOut, test };
  await deps.record(lead.id, event, meta);
  if (kind === "claim" && !test) await deps.markNeedsReply(lead.id);

  await deps.alert({
    reason: EVENT[kind],
    leadId: lead.id,
    business: lead.business_name,
    summary: kind === "visit" ? visitSummary({ seconds: input.seconds, scrolled: input.scrolled, page: input.page, agent }) : claimSummary({ optedOut, agent }),
    draft: null,
    link: actLink(lead.id, "lead"),
    test,
    sourceId: null,
  });
  log.info({ lead_id: lead.id, kind }, "sample_site.recorded");
  return { status: 200, recorded: true };
}
