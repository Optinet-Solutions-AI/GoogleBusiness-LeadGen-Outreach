/**
 * alerts/notify.ts — tell the team at once that a business said yes: Telegram + a team email, once per event.
 *
 * Inputs:  a TeamAlert (lib/alerts/rules.ts); TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID, TEAM_ALERT_EMAIL; an active
 *          connected mailbox to send the team email from (Ongage)
 * Outputs: outreach_events kind 'team_alert' (meta: reason, key, channels, summary) — also the de-duplication record;
 *          { sent: channels[] }. Never throws: an alert that fails never stops the reply / call / visit it is about.
 * Used by: lib/email/reply-ai-run.ts (Interested / Question replies), lib/pipeline/call-scheduler.ts (interested AI
 *          calls), app/api/sites/* (an owner opening or claiming their sample site)
 *
 * The team email goes straight through Ongage (sendEmailOngage), NOT sendFromAccount: it is addressed to us, so Test
 * mode's redirect does not apply, and it is never recorded as an outreach email. No channel set up = only the event is
 * recorded (the banner and the Needs you today list still show the lead).
 */
import "@/lib/server-guard";
import { env } from "@/lib/config";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { sendTelegram } from "@/lib/services/telegram";
import { isOngageConfigured, sendEmailOngage } from "@/lib/services/ongage";
import { getSenderAccount } from "@/lib/services/email-sender";
import { alertEmail, alertKey, alertTelegram, type TeamAlert } from "./rules";

const log = getLogger("team-alert");

export interface NotifyDeps {
  alreadySent(leadId: string, key: string): Promise<boolean>;
  telegram(html: string): Promise<{ sent: boolean; reason?: string }>;
  email(subject: string, html: string): Promise<{ sent: boolean; reason?: string }>;
  record(leadId: string, meta: Record<string, unknown>): Promise<void>;
  now(): Date;
}

const realDeps: NotifyDeps = {
  alreadySent: async (leadId, key) => {
    const { data } = await getDb().from("outreach_events").select("id").eq("lead_id", leadId).eq("kind", "team_alert").eq("meta->>key", key).limit(1);
    return (data ?? []).length > 0;
  },
  telegram: (html) => sendTelegram(html),
  email: async (subject, html) => {
    const to = env.TEAM_ALERT_EMAIL.trim();
    if (!to) return { sent: false, reason: "not_configured" };
    if (!isOngageConfigured()) return { sent: false, reason: "ongage_not_configured" };
    const from = await getSenderAccount();
    if (!from) return { sent: false, reason: "no_active_mailbox" };
    const r = await sendEmailOngage(to, subject, html, {}, { email: from.email, fromName: "RateUp alerts" });
    return r.success ? { sent: true } : { sent: false, reason: r.error.slice(0, 120) };
  },
  record: async (leadId, meta) => {
    const { error } = await getDb().from("outreach_events").insert({ lead_id: leadId, kind: "team_alert", meta });
    if (error) throw new Error(error.message);
  },
  now: () => new Date(),
};

/** Send the alert on every channel that is set up, once per event. Never throws. */
export async function notifyTeam(a: TeamAlert, deps: NotifyDeps = realDeps): Promise<{ sent: string[]; skipped?: "duplicate" }> {
  try {
    const key = alertKey(a, deps.now());
    if (await deps.alreadySent(a.leadId, key)) return { sent: [], skipped: "duplicate" };
    // Recorded right after sending (also when no channel is set up): later runs see the key and stay quiet.
    const mail = alertEmail(a);
    const [tg, em] = await Promise.all([
      deps.telegram(alertTelegram(a)).catch((e) => ({ sent: false, reason: String(e) })),
      deps.email(mail.subject, mail.html).catch((e) => ({ sent: false, reason: String(e) })),
    ]);
    const sent = [tg.sent ? "telegram" : null, em.sent ? "email" : null].filter((x): x is string => !!x);
    await deps.record(a.leadId, {
      reason: a.reason,
      key,
      channels: sent,
      summary: a.summary.slice(0, 300),
      test: a.test,
      ...(tg.sent ? {} : { telegram_skipped: tg.reason }),
      ...(em.sent ? {} : { email_skipped: em.reason }),
    });
    log.info({ lead_id: a.leadId, reason: a.reason, sent }, "team_alert.sent");
    return { sent };
  } catch (err) {
    log.warn({ lead_id: a.leadId, reason: a.reason, err: String(err) }, "team_alert.failed");
    return { sent: [] };
  }
}

/** The app's link to act on a lead (the Inbox thread when they wrote, else the lead page). */
export function actLink(leadId: string, where: "inbox" | "lead"): string {
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  return where === "inbox" ? `${base}/inbox/${leadId}` : `${base}/leads/${leadId}`;
}
