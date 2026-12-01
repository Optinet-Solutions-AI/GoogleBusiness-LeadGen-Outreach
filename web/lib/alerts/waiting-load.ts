/**
 * alerts/waiting-load.ts — how many businesses said yes and still wait for an answer, and since when (1 Dec 2026).
 *
 * Inputs:  outreach_events kind 'team_alert' (last 30 days) and those leads' inbox_status / lifecycle_stage
 * Outputs: { count, oldestAt } — leads the team was alerted about whose Inbox thread still needs an answer
 * Used by: components/YesWaitingBanner.tsx (every dashboard page), lib/today/today-load.ts
 *
 * Read-only, no paid calls. A lead counts until someone answers or closes it in the Inbox (inbox_status leaves
 * 'needs_reply'); an opted-out lead never counts. Sample-site views alert but don't reopen the Inbox, so they only
 * count when the lead also waits for an answer.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";

const WINDOW_DAYS = 30;

export interface Waiting {
  count: number;
  oldestAt: string | null;
  leadIds: string[];
  /** When each waiting lead was first alerted about (lead id → ISO time). */
  since: Record<string, string>;
  /** Why and what they said, from that first alert (lead id → reason / summary). */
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
    .order("created_at", { ascending: true })
    .limit(2000);
  if (error) throw new Error(error.message);
  const first = new Map<string, string>();
  const firstWhy = new Map<string, { reason: string; summary: string | null }>();
  for (const e of (ev ?? []) as { lead_id: string | null; created_at: string; meta: { reason?: string; summary?: string } | null }[]) {
    if (!e.lead_id || e.meta?.reason === "sample_viewed") continue;
    if (!first.has(e.lead_id)) {
      first.set(e.lead_id, e.created_at);
      firstWhy.set(e.lead_id, { reason: e.meta?.reason ?? "", summary: e.meta?.summary ?? null });
    }
  }
  if (!first.size) return { count: 0, oldestAt: null, leadIds: [], since: {}, why: {} };
  const { data: leads, error: e2 } = await db
    .from("leads")
    .select("id,inbox_status,lifecycle_stage")
    .in("id", [...first.keys()].slice(0, 500))
    .eq("inbox_status", "needs_reply");
  if (e2) throw new Error(e2.message);
  const ids = ((leads ?? []) as { id: string; lifecycle_stage: string | null }[])
    .filter((l) => l.lifecycle_stage !== "unsubscribed" && l.lifecycle_stage !== "dnc")
    .map((l) => l.id);
  const since: Record<string, string> = {};
  const why: Record<string, { reason: string; summary: string | null }> = {};
  for (const id of ids) {
    since[id] = first.get(id)!;
    why[id] = firstWhy.get(id)!;
  }
  const oldestAt = ids.length ? ids.map((id) => since[id]).sort()[0] : null;
  return { count: ids.length, oldestAt, leadIds: ids, since, why };
}
