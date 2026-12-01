/**
 * email-sender.ts — Send an outreach email from a connected mailbox's address, through Ongage.
 *
 * Inputs:  { to, subject, html }
 * Outputs: { sent, noop, messageId } — never throws into the caller
 * Used by: lib/pipeline/stage-5-email.ts, lib/pipeline/sequence-scheduler.ts; sendFromAccount by the
 *          mailbox test, campaign test-send, inbox compose and reply routes
 *
 * Every send goes through Ongage (lib/services/ongage.ts) under the mailbox's own address; the
 * mailbox's SMTP login is never used. Caps, warm-up and rotation still count per mailbox, and
 * replies still land in the mailbox and sync over IMAP.
 *
 * SOFT NO-OP: with no active row in `email_accounts`, this does NOT send — it logs and returns a
 * fake id with sent=true (mirrors mobivate.ts). So the email channel runs end-to-end at $0 before
 * a real mailbox is connected. Picks the first active account; warmup/rotation across multiple
 * senders is a later enhancement.
 */

import { STOP_TEXT, outreachPaused, outreachStopped } from "@/lib/outreach-stop";
import "@/lib/server-guard";
import { getDb } from "../db";
import { env } from "../config";
import { getLogger } from "../logger";
import { isOngageConfigured, sendEmailOngage } from "./ongage";
import { withFooter } from "@/lib/email/footer";
import { TEST_INBOX_FULL_TEXT, TEST_MODE_TEXT, getTestMode, testInbox, testRecipient, testSubject } from "@/lib/test-mode";

const log = getLogger("email-sender");

export interface EmailSendResult {
  sent: boolean;
  noop: boolean;
  messageId: string | null;
  error?: string;
  /** Set when a send was deliberately not attempted. */
  reason?: "paused" | "capped";
  /** Held because the lead's own mailbox is paused (auto-pause): hold this lead only, not the whole run. */
  mailboxPaused?: boolean;
  /** The mailbox that sent it (a real send), recorded as email_messages.from_addr. */
  from?: string;
  /** The address and subject actually sent (Test mode sends to a test address with a "[TEST → real]" subject):
   *  recorded as email_messages.to_addr / subject, so the Inbox matches the test inbox's reply to this lead. */
  to?: string;
  subject?: string;
}

type ActiveAccount = {
  email: string;
  fromName?: string | null;
  daily_cap: number | null;
  warmup_started_at: string | null;
  warmup_target_cap: number | null;
  warmup_ramp_days: number | null;
};

/**
 * Pick the sending mailbox. With `senderEmail`, returns that specific active
 * mailbox (the campaign's chosen sender); otherwise the first active one.
 * Exported so the campaign test-send can resolve the same account.
 */

export async function getSenderAccount(senderEmail?: string | null): Promise<ActiveAccount | null> {
  let q = getDb()
    .from("email_accounts")
    .select("email,from_name,status,daily_cap,warmup_started_at,warmup_target_cap,warmup_ramp_days")
    .eq("status", "active");
  if (senderEmail) q = q.eq("email", senderEmail);
  const { data } = await q.limit(1).maybeSingle();
  if (!data?.email) return null;
  return {
    email: data.email,
    fromName: data.from_name,
    daily_cap: data.daily_cap ?? null,
    warmup_started_at: data.warmup_started_at ?? null,
    warmup_target_cap: data.warmup_target_cap ?? null,
    warmup_ramp_days: data.warmup_ramp_days ?? null,
  };
}

/**
 * The mailbox's status ('active' | 'paused' | 'error'), or null when there is no mailbox with that address.
 * 'unknown' when the database can't be read: the caller then holds the email rather than guessing "no mailbox".
 */
export async function mailboxStatus(email: string): Promise<string | null> {
  const { data, error } = await getDb().from("email_accounts").select("status").eq("email", email).maybeSingle();
  if (error) return "unknown";
  return (data as { status?: string } | null)?.status ?? null;
}

/**
 * Effective daily cap for a sending mailbox, ramped over its warm-up window
 * (email-sending-system.md §6.4). Don't blast a cold mailbox from day one.
 */
export function getRampedDailyCap(acc: ActiveAccount): number {
  const target = acc.warmup_target_cap ?? acc.daily_cap ?? 50;
  if (!acc.warmup_started_at) return acc.daily_cap ?? target;
  const start = Date.parse(acc.warmup_started_at);
  if (Number.isNaN(start)) return acc.daily_cap ?? target;
  const dayN = Math.floor((Date.now() - start) / 86_400_000) + 1;
  const rampDays = acc.warmup_ramp_days ?? 21;
  if (dayN >= Math.max(2, rampDays)) return target;
  const floor = 10;
  return Math.round(floor + (target - floor) * (dayN / rampDays));
}

/**
 * Real outbound sends in the last 24h FOR ONE MAILBOX (excludes $0 soft-no-ops).
 * Per-sender so rotation works: counting all mailboxes would let one cap throttle
 * the whole pool. Matches the scheduler's remainingFor (also counts by from_addr).
 */
async function countSentLast24h(fromAddr: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await getDb()
    .from("email_messages")
    .select("id", { count: "exact", head: true })
    .eq("direction", "outbound")
    .eq("from_addr", fromAddr)
    .gte("created_at", since)
    .not("message_id", "like", "noop:%");
  return count ?? 0;
}

/** Emails sent to each test address in the last 24 hours (the test inbox cap, 29 Nov 2026). An error counts as none. */
async function countTestSends(addrs: string[]): Promise<Record<string, number>> {
  if (!addrs.length) return {};
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { data, error } = await getDb()
    .from("email_messages")
    .select("to_addr")
    .eq("direction", "outbound")
    .eq("status", "sent")
    .in("to_addr", addrs)
    .gte("created_at", since);
  if (error) return {};
  const out: Record<string, number> = {};
  for (const r of (data ?? []) as { to_addr: string | null }[]) {
    const k = (r.to_addr ?? "").trim().toLowerCase();
    if (k) out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/**
 * Send one email from a mailbox's address through Ongage. Ongage links the
 * screenshot by URL (no attachments) and doesn't send the threading headers.
 *
 * Test mode (migration 075, lib/test-mode.ts): every email of the app passes here, so the swap happens here, before
 * Ongage, whatever called it (28 Nov 2026): a real address goes to a test address with a "[TEST → real] subject";
 * no test address on the list → refused, nothing sent. The result says the address and subject actually used.
 */
export async function sendFromAccount(
  account: ActiveAccount,
  to: string,
  subject: string,
  html: string,
  options: { screenshotPath?: string; inReplyTo?: string; references?: string[] },
): Promise<{ success: true; messageId: string; to: string; subject: string } | { success: false; error: string }> {
  // Emergency stop (1 Dec 2026): the last gate every email passes, whoever asked for it.
  if (await outreachStopped()) {
    log.warn({ to }, "email_sender.emergency_stop");
    return { success: false, error: STOP_TEXT };
  }
  const tm = await getTestMode();
  const first = testRecipient(tm, "email", to);
  if (!first) {
    log.warn({ to }, "email_sender.test_mode_no_test_address");
    return { success: false, error: TEST_MODE_TEXT };
  }
  // The daily cap per test inbox (29 Nov 2026): another test inbox under the cap, or refused when every one is full.
  const r = first.redirected ? testInbox(tm, to, await countTestSends(tm.emails), env.TEST_INBOX_DAILY_CAP) : first;
  if (r === "full" || !r) {
    log.warn({ to, test_to: first.to }, "email_sender.test_inbox_full");
    return { success: false, error: TEST_INBOX_FULL_TEXT(first.to, env.TEST_INBOX_DAILY_CAP) };
  }
  const sendSubject = r.redirected ? testSubject(subject, to) : subject;
  if (r.redirected) log.info({ to, test_to: r.to }, "email_sender.test_mode_redirected");
  // Our postal address + how to opt out, once, on every cold email (CAN-SPAM; 1 Dec 2026). Not on answers to a reply.
  const body = withFooter(html, { address: env.MAIL_POSTAL_ADDRESS, reply: !!options.inReplyTo });
  const res = await sendEmailOngage(r.to, sendSubject, body, { screenshotUrl: options.screenshotPath }, account);
  return res.success ? { success: true, messageId: res.messageId, to: r.to, subject: sendSubject } : res;
}

export async function sendOutreachEmail(input: {
  to: string;
  subject: string;
  html: string;
  senderEmail?: string | null;
  /** URL of a screenshot, shown as an image linked by that URL. Placed at the body's
   *  <!--SCREENSHOT--> marker if present, else appended. Used by the email sequence (step 2). */
  screenshotPath?: string | null;
  /** Threading headers so follow-ups land in the same conversation. */
  inReplyTo?: string | null;
  references?: string[];
}): Promise<EmailSendResult> {
  // The emergency stop (app) or the env kill switch: the email WAITS (held, never failed), so its sequence or
  // campaign carries on after Resume.
  if (await outreachPaused()) {
    log.warn({ to: input.to }, "email_sender.paused");
    return { sent: false, noop: false, messageId: null, reason: "paused" };
  }

  // Test mode with no test address on the list (or the setting unreadable): the email WAITS, held like the kill
  // switch, so its sequence / campaign is never stopped as "failed" (review fix, 28 Nov 2026).
  const tm = await getTestMode();
  const testTo = testRecipient(tm, "email", input.to);
  if (!testTo) {
    log.warn({ to: input.to }, "email_sender.test_mode_held_no_test_address");
    return { sent: false, noop: false, messageId: null, reason: "paused" };
  }
  // Every test inbox at its daily cap: the email waits for tomorrow (held, never failed / stopped).
  if (testTo.redirected && testInbox(tm, input.to, await countTestSends(tm.emails), env.TEST_INBOX_DAILY_CAP) === "full") {
    log.warn({ to: input.to }, "email_sender.test_inbox_full_held");
    return { sent: false, noop: false, messageId: null, reason: "paused" };
  }

  const account = await getSenderAccount(input.senderEmail).catch(() => null);
  // The lead's mailbox exists but is paused (auto-pause, 27 Nov 2026): the step waits until Resume. Without this it
  // looked like "no mailbox connected" (noop), and the sequence skipped the step and recorded a fake send.
  if (!account && input.senderEmail && (await mailboxStatus(input.senderEmail).catch(() => "unknown"))) {
    log.warn({ sender: input.senderEmail, to: input.to }, "email_sender.mailbox_paused_held");
    return { sent: false, noop: false, messageId: null, reason: "paused", mailboxPaused: true };
  }
  if (!account) {
    log.info({ to: input.to, noop: true }, "email_sender.noop (no active mailbox connected)");
    return { sent: true, noop: true, messageId: `noop:${input.to}` };
  }

  // A runtime without the Ongage settings is a config gap, not a bad address:
  // hold like the kill switch so no sequence gets stopped.
  if (!isOngageConfigured()) {
    log.warn({ email: account.email }, "email_sender.ongage_not_configured");
    return { sent: false, noop: false, messageId: null, reason: "paused" };
  }

  // Per-account daily cap (warmup-ramped), enforced from real 24h send history.
  const cap = getRampedDailyCap(account);
  const sent24h = await countSentLast24h(account.email);
  if (sent24h >= cap) {
    log.warn({ email: account.email, sent24h, cap }, "email_sender.capped");
    return { sent: false, noop: false, messageId: null, reason: "capped" };
  }

  const res = await sendFromAccount(account, input.to, input.subject, input.html, {
    ...(input.screenshotPath ? { screenshotPath: input.screenshotPath } : {}),
    ...(input.inReplyTo ? { inReplyTo: input.inReplyTo, references: input.references } : {}),
  });
  if (res.success) {
    log.info({ to: input.to, messageId: res.messageId }, "email_sender.sent");
    return { sent: true, noop: false, messageId: res.messageId, from: account.email, to: res.to, subject: res.subject };
  }
  log.warn({ to: input.to, err: res.error }, "email_sender.failed");
  return { sent: false, noop: false, messageId: null, error: res.error };
}
