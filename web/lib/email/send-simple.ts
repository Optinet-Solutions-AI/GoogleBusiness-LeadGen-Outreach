/**
 * email/send-simple.ts — send ONE email to a lead, written (or picked from a service template) by the operator,
 * with optional follow-ups.
 *
 * Inputs:  lead id, { subject, body (plain text), senderEmail?, followUps? (max 3, each { subject ("" = "Re:"), body }), used? (which email it
 *          was: lib/email/email-used.ts) }; the lead row,
 *          its suppression + verification state, the active mailboxes
 * Outputs: the email goes out now through Ongage from a connected mailbox; an email_messages row (Inbox thread),
 *          an outreach_events 'email_sent' {manual:true} row (CRM timeline), stage → outreached when earlier.
 *          With follow-ups: the lead's sequence state is set so the sequence tick sends each one 4 days apart as
 *          "Re: <subject>" from the same mailbox, stopping on a reply / bounce / unsubscribe (leads.seq_max_step,
 *          migration 060). Returns { sent:true, via, checked, followUps, note? } or { sent:false, reason, message }.
 * Used by: app/api/leads/[id]/send-email/route.ts (the "Send email" window on the lead page + Leads list)
 *
 * Same safety rules as every other send: the kill switch, unsubscribed / do-not-contact, and verification
 * (a never-checked address is checked first: free built-in checks, plus a paid checker when one has credits; valid /
 * catch-all / likely addresses are emailed).
 * Operator 1:1 email, like an Inbox reply: it counts toward the mailbox's daily total but isn't held by it.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { isSuppressed } from "@/lib/suppression";
import { sendDecision } from "@/lib/verify/gate";
import { verifyLead } from "@/lib/verify/verify-lead";
import { verificationActive } from "@/lib/services/email-validator";
import { getSenderAccount, mailboxStatus, sendFromAccount } from "@/lib/services/email-sender";
import { TEST_MODE_TEXT, getTestMode, testRecipient } from "@/lib/test-mode";
import { isOngageConfigured } from "@/lib/services/ongage";
import { needsCheck } from "@/lib/email/enroll-lead";
import { textToHtml } from "@/lib/email/plain-text";
import { FOLLOW_UP_GAP_DAYS, MAX_FOLLOW_UPS as MAX_FU, followUpSubject } from "@/lib/email/service-templates";
import { isMissingColumn } from "@/lib/db-errors";
import type { VerifyStatus } from "@/lib/services/email-validator/types";
import type { EmailUsed } from "@/lib/email/email-results";

const log = getLogger("send-simple");

export type SimpleSendRefusal =
  | "paused"
  | "not_configured"
  | "no_email"
  | "suppressed"
  | "bad_address"
  | "unconfirmed"
  | "no_mailbox"
  | "mailbox_paused"
  | "mailbox_unknown"
  | "send_failed"
  | "test_mode";

export const SIMPLE_SEND_TEXT: Record<SimpleSendRefusal, string> = {
  paused: "All email sending is paused right now (kill switch). Nothing was sent.",
  not_configured: "Sending isn't switched on for this server (the Ongage settings are missing). Nothing was sent.",
  no_email: "This lead has no email address. Add one first.",
  suppressed: "This lead unsubscribed or is on the do-not-contact list, so it can't be emailed.",
  bad_address:
    "This address failed the email check (a typo, a throwaway or placeholder address, or a company domain that no longer exists). Fix or replace it, then try again.",
  unconfirmed:
    "This address couldn't be checked right now (its domain didn't answer), so nothing was sent. Try again in a minute, or use another address.",
  no_mailbox: "No sending mailbox is connected. Connect one on the Email page first.",
  mailbox_paused: "That mailbox is paused. Pick another one, or resume it on Email accounts.",
  mailbox_unknown: "That mailbox couldn't be checked right now. Nothing was sent; try again in a minute.",
  send_failed: "The email didn't go out.",
  test_mode: TEST_MODE_TEXT,
};

export const EARLY_STAGES = new Set(["scraped", "enriched", "generated", "deployed", "needs_email"]);
/** Up to three follow-ups (Meny, 25 Nov 2026), each with its own subject. */
export const MAX_FOLLOW_UPS = MAX_FU;

export type FollowUp = { subject: string; body: string };

export interface SimpleLead {
  id: string;
  email: string | null;
  stage: string | null;
  inbox_status: string | null;
  verification_status: string | null;
  phone: string | null;
  lifecycle_stage: string | null;
  address: string | null;
  country_code: string | null;
}

type Account = NonNullable<Awaited<ReturnType<typeof getSenderAccount>>>;

export interface FollowUpPlan {
  via: string;
  subject: string;
  /** Each with its final subject (its own, or "Re: <first subject>"). */
  followUps: FollowUp[];
}

export interface SimpleSendDeps {
  paused: () => boolean;
  configured: () => boolean;
  load: (id: string) => Promise<SimpleLead | null>;
  suppressed: (lead: SimpleLead) => Promise<boolean>;
  verificationOn: () => boolean;
  verify: (lead: { id: string; email: string }) => Promise<{
    status: string;
    audit?: { hunter_result?: string | null; zerobounce_result?: string | null; millionverifier_result?: string | null };
  } | null>;
  account: (senderEmail?: string | null) => Promise<Account | null>;
  /** The picked mailbox's status (auto-pause, 077): a paused one gets its own message. */
  senderStatus?: (email: string) => Promise<string | null>;
  send: (account: Account, to: string, subject: string, html: string) => Promise<{ success: true; messageId: string; to: string; subject: string } | { success: false; error: string }>;
  /** `to` / `subject` = what was actually sent (Test mode: the test address and the "[TEST → real]" subject). */
  record: (lead: SimpleLead, sent: { via: string; messageId: string; subject: string; body: string; to: string; used?: EmailUsed }) => Promise<void>;
  scheduleFollowUps: (lead: SimpleLead, plan: FollowUpPlan) => Promise<{ scheduled: boolean; note?: string }>;
  /** Test mode (075, redirect since 28 Nov 2026): who it really goes to; null = no test address, nothing is sent. */
  recipient: (email: string) => Promise<{ to: string; redirected: boolean } | null>;
}

export type SimpleSendResult =
  | { sent: true; via: string; checked: boolean; followUps: number; note?: string }
  | { sent: false; reason: SimpleSendRefusal; message: string; checked: boolean };

function refuse(reason: SimpleSendRefusal, checked = false, detail?: string): SimpleSendResult {
  return { sent: false, reason, message: detail ? `${SIMPLE_SEND_TEXT[reason]} ${detail}` : SIMPLE_SEND_TEXT[reason], checked };
}

export async function sendSimpleEmail(
  leadId: string,
  input: { subject: string; body: string; senderEmail?: string | null; followUps?: FollowUp[]; used?: EmailUsed | null },
  deps: SimpleSendDeps = defaultDeps,
): Promise<SimpleSendResult> {
  if (deps.paused()) return refuse("paused");
  if (!deps.configured()) return refuse("not_configured");
  const lead = await deps.load(leadId);
  if (!lead) throw new Error(`lead not found: ${leadId}`);
  if (!lead.email) return refuse("no_email");
  // Test mode first: with no test address on the list nothing happens at all (no check, no paid verification).
  if (!(await deps.recipient(lead.email))) return refuse("test_mode");
  if (await deps.suppressed(lead)) return refuse("suppressed");

  let status = lead.verification_status;
  let checked = false;
  if (deps.verificationOn() && needsCheck(status)) {
    const r = await deps.verify({ id: lead.id, email: lead.email });
    if (r) {
      status = r.status;
      checked = true;
    }
  }
  const decision = sendDecision(status as VerifyStatus | null, deps.verificationOn());
  if (decision === "skip") return refuse("bad_address", checked);
  if (decision === "hold") return refuse("unconfirmed", checked);

  const account = await deps.account(input.senderEmail);
  if (!account && input.senderEmail && deps.senderStatus) {
    const status = await deps.senderStatus(input.senderEmail).catch(() => "unknown");
    if (status === "paused") return refuse("mailbox_paused", checked);
    if (status === "unknown") return refuse("mailbox_unknown", checked);
  }
  if (!account) return refuse("no_mailbox", checked);

  const subject = input.subject.trim();
  const res = await deps.send(account, lead.email, subject, textToHtml(input.body));
  if (!res.success) {
    log.warn({ lead_id: leadId, err: res.error }, "send_simple.failed");
    return refuse("send_failed", checked, res.error);
  }
  await deps.record(lead, { via: account.email, messageId: res.messageId, subject: res.subject, to: res.to, body: input.body.trim(), ...(input.used ? { used: input.used } : {}) });
  log.info({ lead_id: leadId, via: account.email }, "send_simple.sent");

  const followUps = (input.followUps ?? [])
    .map((f) => ({ subject: followUpSubject(f.subject, subject), body: f.body.trim() }))
    .filter((f) => f.body)
    .slice(0, MAX_FOLLOW_UPS);
  if (!followUps.length) return { sent: true, via: account.email, checked, followUps: 0 };
  const plan = await deps.scheduleFollowUps(lead, { via: account.email, subject, followUps });
  return plan.scheduled
    ? { sent: true, via: account.email, checked, followUps: followUps.length }
    : { sent: true, via: account.email, checked, followUps: 0, note: plan.note };
}

/** The leads-row patch that hands the follow-ups to the sequence tick (first email = step 1, already sent). */
export function followUpPatch(plan: FollowUpPlan, now = Date.now()): Record<string, unknown> {
  const copy: Record<string, { subject: string; body: string }> = {};
  plan.followUps.forEach((f, i) => {
    copy[String(i + 2)] = { subject: f.subject, body: f.body };
  });
  return {
    seq_status: "active",
    seq_step: 1,
    seq_next_step_at: new Date(now + FOLLOW_UP_GAP_DAYS * 86_400_000).toISOString(),
    seq_sender_email: plan.via,
    seq_copy_overrides: copy,
    seq_max_step: plan.followUps.length + 1,
  };
}

const defaultDeps: SimpleSendDeps = {
  recipient: async (email) => testRecipient(await getTestMode(), "email", email),
  paused: () => {
    const until = process.env.EMAIL_SENDING_PAUSED_UNTIL;
    return Boolean(until && Date.parse(until) > Date.now());
  },
  configured: isOngageConfigured,
  load: async (id) => {
    const { data } = await getDb()
      .from("leads")
      .select("id,email,stage,inbox_status,verification_status,phone,lifecycle_stage,address,country_code")
      .eq("id", id)
      .maybeSingle();
    return (data as SimpleLead | null) ?? null;
  },
  suppressed: (lead) => isSuppressed(lead, "email"),
  verificationOn: verificationActive,
  verify: verifyLead,
  account: (senderEmail) => getSenderAccount(senderEmail).catch(() => null),
  senderStatus: (email) => mailboxStatus(email),
  send: (account, to, subject, html) => sendFromAccount(account, to, subject, html, {}),
  record: async (lead, s) => {
    const db = getDb();
    await db.from("email_messages").insert({
      lead_id: lead.id,
      direction: "outbound",
      message_id: s.messageId,
      from_addr: s.via,
      to_addr: s.to,
      subject: s.subject,
      body_text: s.body,
      body_snippet: s.body.slice(0, 200),
      status: "sent",
    });
    await db.from("outreach_events").insert({
      lead_id: lead.id,
      kind: "email_sent",
      // email_used: which ready-made email / saved template this was (scoreboard + wording tests, 24 Nov 2026).
      meta: { manual: true, message_id: s.messageId, to: s.to, via: s.via, subject: s.subject, ...(s.used ? { email_used: s.used } : {}) },
    });
    const patch: Record<string, unknown> = {};
    if (lead.stage && EARLY_STAGES.has(lead.stage)) patch.stage = "outreached";
    // Show the thread in the Inbox, without overriding a needs_reply / snoozed / closed flag.
    if (!lead.inbox_status || lead.inbox_status === "none") patch.inbox_status = "open";
    if (Object.keys(patch).length) await db.from("leads").update(patch).eq("id", lead.id);
  },
  scheduleFollowUps: async (lead, plan) => {
    const { error } = await getDb().from("leads").update(followUpPatch(plan)).eq("id", lead.id);
    if (!error) {
      log.info({ lead_id: lead.id, follow_ups: plan.followUps.length }, "send_simple.follow_ups_scheduled");
      return { scheduled: true };
    }
    if (isMissingColumn(error, "seq_max_step") || isMissingColumn(error, "seq_copy_overrides")) {
      return { scheduled: false, note: "The follow-ups weren't scheduled: database update 060 isn't applied yet." };
    }
    log.warn({ lead_id: lead.id, err: error.message }, "send_simple.follow_ups_failed");
    return { scheduled: false, note: "The follow-ups couldn't be scheduled. Try again from the lead page." };
  },
};
