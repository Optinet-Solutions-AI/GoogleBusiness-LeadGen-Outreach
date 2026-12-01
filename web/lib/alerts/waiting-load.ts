/**
 * alerts/waiting-load.ts — how many businesses said yes and still wait for an answer, and since when (1 Dec 2026).
 *
 * Inputs:  outreach_events kind 'team_alert' (last 30 days), those leads' inbox_status / lifecycle_stage and our
 *          latest outbound email to each (an answer after the alert = no longer waiting; rules in lib/alerts/rules.ts)
 * Outputs: { count, oldestAt } — leads the team was alerted about whose Inbox thread still needs an answer
 * Used by: components/YesWaitingBanner.tsx (every dashboard page), lib/today/today-load.ts
 *
 * Read-only, no paid calls. A lead counts until someone answers or closes it in the Inbox (inbox_status leaves
 * 'needs_reply'); an opted-out lead never counts. Sample-site views alert but don't reopen the Inbox, so they only
 * count when the lead also waits for an answer.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { pickWaiting } from "./rules";

const WINDOW_DAYS = 30;

export interface Waiting {
  count: number;
  oldestAt: string | null;
  leadIds: string[];
  /** When each waiting lead was last alerted about (lead id → ISO time). */
  since: Record<string, string>;
  /** Why and what they said, from that latest alert (lead id → reason / summary). */
  why: Record<string, { reason: string; summary: string | null }>;
}

export async function loadWaiting(now: Date = new Date()): Promise<Waiting> {
  const db = getDb();
  const from = new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString();
  const { data: ev, error } = await db
    .from("outreach_events")
    .select("lead_id,created_at,meta")
    .eq("kind", "team_alert")
    .gte("created_at", from)
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) throw new Error(error.message);
  const alerts = ((ev ?? []) as { lead_id: string | null; created_at: string; meta: { reason?: string; summary?: string } | null }[])
    .filter((e) => !!e.lead_id)
    .map((e) => ({ leadId: e.lead_id as string, at: e.created_at, reason: e.meta?.reason ?? "", summary: e.meta?.summary ?? null }));
  const candidates = [...new Set(alerts.filter((a) => a.reason !== "sample_viewed").map((a) => a.leadId))].slice(0, 500);
  if (!candidates.length) return { count: 0, oldestAt: null, leadIds: [], since: {}, why: {} };
  const [{ data: leads, error: e2 }, { data: out, error: e3 }] = await Promise.all([
    db.from("leads").select("id,lifecycle_stage").in("id", candidates).eq("inbox_status", "needs_reply"),
    // Our latest email to each: an answer sent after the alert means it no longer waits.
    db.from("email_messages").select("lead_id,created_at").in("lead_id", candidates).eq("direction", "outbound").gte("created_at", from).order("created_at", { ascending: false }).limit(5000),
  ]);
  if (e2) throw new Error(e2.message);
  if (e3) throw new Error(e3.message);
  const needsReply = new Set(
    ((leads ?? []) as { id: string; lifecycle_stage: string | null }[]).filter((l) => l.lifecycle_stage !== "unsubscribed" && l.lifecycle_stage !== "dnc").map((l) => l.id),
  );
  const lastOutbound: Record<string, string> = {};
  for (const m of (out ?? []) as { lead_id: string; created_at: string }[]) if (!lastOutbound[m.lead_id]) lastOutbound[m.lead_id] = m.created_at;
  const waiting = pickWaiting(alerts, needsReply, lastOutbound);
  const since: Record<string, string> = {};
  const why: Record<string, { reason: string; summary: string | null }> = {};
  for (const w of waiting) {
    since[w.leadId] = w.since;
    why[w.leadId] = { reason: w.reason, summary: w.summary };
  }
  return { count: waiting.length, oldestAt: waiting[0]?.since ?? null, leadIds: waiting.map((w) => w.leadId), since, why };
}
