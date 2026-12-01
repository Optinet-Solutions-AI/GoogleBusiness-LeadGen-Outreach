/**
 * notifications/notifications-load.ts — reads what the bell lists from records the app already keeps.
 *
 * Inputs:  outreach_events kind 'team_alert' (last 14 days) with the lead's name, the emergency stop's history, the
 *          watchdog's findings, email_accounts paused_*, MAIL_POSTAL_ADDRESS
 * Outputs: loadNotices() → Notice[] (lib/notifications/notifications.ts)
 * Used by: app/api/notifications/route.ts
 *
 * Read only. A source that can't be read is left out (the bell never errors because one table is missing).
 */
import "@/lib/server-guard";
import { env } from "@/lib/config";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { getOutreachStop } from "@/lib/outreach-stop";
import { readWatchdogFindings } from "@/lib/watchdog/run";
import { buildNotices, type Notice, type NoticeSources } from "./notifications";

const log = getLogger("notifications");
const DAYS = 14;

async function alerts(): Promise<NoticeSources["alerts"]> {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const { data, error } = await getDb()
    .from("outreach_events")
    .select("id,lead_id,meta,created_at,leads(business_name)")
    .eq("kind", "team_alert")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(40);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as { id: string; lead_id: string; meta: { reason?: string; summary?: string; test?: boolean } | null; created_at: string; leads: { business_name: string | null } | null }[]).map((r) => ({
    id: r.id,
    leadId: r.lead_id,
    business: r.leads?.business_name ?? "",
    reason: r.meta?.reason ?? "",
    summary: r.meta?.summary ?? "",
    at: r.created_at,
    test: r.meta?.test === true,
  }));
}

async function mailboxes(): Promise<NoticeSources["mailboxes"]> {
  const { data, error } = await getDb().from("email_accounts").select("email,status,paused_at,paused_reason,paused_by").eq("status", "paused");
  if (error) throw new Error(error.message);
  return ((data ?? []) as { email: string; paused_at: string | null; paused_reason: string | null; paused_by: string | null }[]).map((m) => ({ email: m.email, pausedAt: m.paused_at, reason: m.paused_reason, by: m.paused_by }));
}

async function part<T>(name: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    log.warn({ part: name, err: String(err).slice(0, 160) }, "notifications.part_failed");
    return fallback;
  }
}

export async function loadNotices(): Promise<Notice[]> {
  const [a, stop, findings, boxes] = await Promise.all([
    part("alerts", alerts, []),
    part("stop", getOutreachStop, null),
    part("findings", readWatchdogFindings, []),
    part("mailboxes", mailboxes, []),
  ]);
  return buildNotices({
    alerts: a,
    stops: stop?.history ?? [],
    findings,
    mailboxes: boxes,
    setup: { postalAddressMissing: !env.MAIL_POSTAL_ADDRESS.trim() },
  });
}
