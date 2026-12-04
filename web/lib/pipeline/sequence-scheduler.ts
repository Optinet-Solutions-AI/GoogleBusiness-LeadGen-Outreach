/**
 * sequence-scheduler.ts — Drive the 4-step progressive-trust email sequence.
 *
 * Inputs:  leads with seq_status='active' and seq_next_step_at <= now
 * Outputs: sends the due step, writes outreach_events + email_messages, advances
 *          seq_step / seq_next_step_at (or completes / stops). Never throws per lead.
 * Used by: scripts/cloud-run-job.ts (MODE=sequence), app/api/leads/[id]/sequence/route.ts
 *
 * Cadence: every step 4 days apart (Day 0/4/8/12). Reuses leads + outreach_events
 * (no separate campaign subsystem). Honors the same kill switch, warmup caps and
 * verification gate as stage-5-email. Idempotent: an atomic claim stops two ticks
 * double-sending, and a per-step outreach_event guards against resends.
 *
 * Also sends the follow-ups written in the Send email window (lib/email/send-simple.ts): those leads carry
 * seq_max_step (migration 060) + their wording in seq_copy_overrides, start at step 1 (already sent), and get
 * exactly that text as "Re: <subject>": no screenshot, no translation, any lead type.
 */

import { outreachPaused } from "@/lib/outreach-stop";
import { getDb } from "../db";
import { getLogger } from "../logger";
import { isMissingColumn } from "../db-errors";
import { isSuppressed } from "../suppression";
import { sendOutreachEmail, getSenderAccount, getRampedDailyCap, mailboxStatus } from "../services/email-sender";
import { sendDecision } from "../verify/gate";
import { verificationActive } from "../services/email-validator";
import type { VerifyStatus } from "../services/email-validator/types";
import { renderSequenceEmail, variantFor, maxStepForVariant, usesNoDemoCopy, asSeqStyle, type SeqStep, type SeqStyle } from "../email/sequence-templates";
import { resolveSegment } from "../segment";
import { spamCheck } from "../email/spam-check";
import { sentBodyText } from "../email/plain-text";
import { resolveLanguageCode, languageName, translateOutreachEmail } from "../services/gemini";
import { pickSender } from "../campaigns/sender-rotation";
import { buildCampaignConfig } from "../campaigns/lead-campaign-config";
import { nextSlot, isWithinWindow, type SendWindow } from "../campaigns/send-window";
import { skipWindowActive } from "../brain/send-now";
import { campaignTimezone } from "../call-hours";
import { verifyLead } from "../verify/verify-lead";
import type { EmailUsed } from "../email/email-results";

const log = getLogger("sequence-scheduler");

/** Default send window for leads with no campaign (mirrors the wizard defaults). */
export const DEFAULT_WINDOW = { days: [1, 2, 3, 4, 5], startHour: 9, endHour: 20 };

/** Per-campaign copy overrides: step number (as string) → edited subject/body. */
export type CopyOverrides = Record<string, { subject?: string | null; body?: string | null }> | null;

export interface ResolveSendDeps {
  /** Most-recent active campaign row for this lead, or null. */
  loadCampaign: (leadId: string) => Promise<{
    sender_emails: string[] | null; sender_email: string | null;
    call_days: number[] | null; call_start_hour: number | null;
    call_end_hour: number | null; country_code: string | null;
    timezone: string | null;
    copy_overrides: CopyOverrides; copy_style: string | null;
  } | null>;
  /** Remaining daily capacity for a mailbox (cap minus last-24h sends). */
  remainingFor: (email: string) => Promise<number>;
  /** All active mailbox emails (fallback pool). */
  allMailboxes: () => Promise<string[]>;
  /** A mailbox that exists but isn't active (paused, auto-pause 27 Nov 2026): its leads wait until Resume. */
  senderHeld?: (email: string) => Promise<boolean>;
  /** Epoch ms of a mailbox's most recent outbound send, or null if never. */
  lastSentFor: (email: string) => Promise<number | null>;
  /** In-run record of sends made THIS tick (mailbox → epoch ms). Lets the gap
   *  apply to back-to-back sends within one run, not just persisted history. */
  recentSends: Map<string, number>;
  /** A randomized minimum gap (ms) to enforce between two sends from the SAME
   *  mailbox. Called per check so the spacing isn't a fixed rhythm. */
  gapMs: () => number;
}

type SlotResult =
  | { senderEmail: string; window: SendWindow; copyOverrides: CopyOverrides; copyStyle: SeqStyle }
  | { defer: true; retryMinutes: number };

export async function resolveSendSlot(
  lead: { id: string; seq_sender_email: string | null; country_code: string | null },
  deps: ResolveSendDeps,
): Promise<SlotResult> {
  const campaign = await deps.loadCampaign(lead.id);
  const all = await deps.allMailboxes();
  const cfg = buildCampaignConfig({
    campaign,
    leadCountryCode: lead.country_code,
    tzFor: campaignTimezone,
    allMailboxes: all,
    defaultWindow: DEFAULT_WINDOW,
  });
  const copyOverrides = campaign?.copy_overrides ?? null;
  const copyStyle = asSeqStyle(campaign?.copy_style);
  const now = Date.now();

  // Most recent send for a mailbox = max(persisted, this-run). A mailbox that
  // sent within the randomized gap is "resting" and not eligible right now.
  const lastFor = (email: string, dbLast: number | null): number =>
    Math.max(dbLast ?? 0, deps.recentSends.get(email) ?? 0);

  // Follow-up: a sender is already pinned — reuse it, never re-rotate. Still
  // honor the per-mailbox gap so a pinned mailbox doesn't fire back-to-back.
  if (lead.seq_sender_email) {
    // Its mailbox is paused: this lead waits an hour (only this lead; the tick goes on). Resume brings it back.
    if (!all.includes(lead.seq_sender_email) && deps.senderHeld && (await deps.senderHeld(lead.seq_sender_email))) {
      return { defer: true, retryMinutes: 60 };
    }
    const last = lastFor(lead.seq_sender_email, await deps.lastSentFor(lead.seq_sender_email));
    if (last && now - last < deps.gapMs()) {
      return { defer: true, retryMinutes: gapRetryMinutes() };
    }
    return { senderEmail: lead.seq_sender_email, window: cfg.window, copyOverrides, copyStyle };
  }

  // First send: rotate over the pool, skipping mailboxes at/over their cap AND
  // any that sent too recently (the per-mailbox gap).
  const slots = await Promise.all(
    cfg.senderPool.map(async (email) => {
      const [remaining, dbLast] = await Promise.all([
        deps.remainingFor(email),
        deps.lastSentFor(email),
      ]);
      return { email, remaining, last: lastFor(email, dbLast) };
    }),
  );

  const withCapacity = slots.filter((s) => s.remaining > 0);
  if (withCapacity.length === 0) {
    // Every mailbox is at its daily cap — wait it out (cap is a 24h window).
    return { defer: true, retryMinutes: HOLD_HOURS * 60 };
  }

  const gap = deps.gapMs();
  const eligible = withCapacity.filter((s) => !s.last || now - s.last >= gap);
  if (eligible.length === 0) {
    // Mailboxes have capacity but all sent too recently — retry shortly so the
    // batch keeps dripping instead of bursting.
    return { defer: true, retryMinutes: gapRetryMinutes() };
  }

  const chosen = pickSender(
    eligible.map((s) => ({ email: s.email, remaining: s.remaining })),
    lead.id,
  );
  if (!chosen) return { defer: true, retryMinutes: gapRetryMinutes() };
  return { senderEmail: chosen, window: cfg.window, copyOverrides, copyStyle };
}

/** The lead's most recent ACTIVE campaign (sender pool, send window, copy) — null = defaults. */
export interface LeadEmailCampaign {
  name?: string | null;
  sender_emails: string[] | null; sender_email: string | null;
  call_days: number[] | null; call_start_hour: number | null;
  call_end_hour: number | null; country_code: string | null;
  timezone: string | null;
  status: string | null; copy_overrides: CopyOverrides; copy_style: string | null;
}

export async function loadLeadEmailCampaign(leadId: string, db = getDb()): Promise<LeadEmailCampaign | null> {
  // campaign_leads has `added_at` (not created_at); a bare .order targets the
  // base table, so order membership by added_at desc and pick the most-recent
  // ACTIVE campaign in JS (call_campaigns.status enum = draft/building/active/
  // paused/done — there is no "archived").
  const { data, error } = await db
    .from("campaign_leads")
    .select(
      "added_at,call_campaigns(name,sender_emails,sender_email,call_days,call_start_hour,call_end_hour,country_code,timezone,status,copy_overrides,copy_style)",
    )
    .eq("lead_id", leadId)
    .order("added_at", { ascending: false })
    .limit(5);
  if (error) {
    log.error({ lead_id: leadId, err: error.message }, "loadCampaign query failed");
    return null;
  }
  const rows = (data ?? []) as unknown as { added_at: string | null; call_campaigns: LeadEmailCampaign | null }[];
  for (const r of rows) {
    const c = r.call_campaigns;
    if (c && c.status === "active") return c;
  }
  return null;
}

/** Build the DB-backed deps object for resolveSendSlot. */
async function sendDeps(db = getDb()): Promise<ResolveSendDeps> {
  return {
    loadCampaign: (leadId) => loadLeadEmailCampaign(leadId, db),
    remainingFor: async (email) => {
      const acc = await getSenderAccount(email).catch(() => null);
      if (!acc) return 0;
      const cap = getRampedDailyCap(acc);
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count } = await db
        .from("email_messages")
        .select("id", { count: "exact", head: true })
        .eq("direction", "outbound")
        .eq("from_addr", email)
        .gte("created_at", since)
        .not("message_id", "like", "noop:%");
      return Math.max(0, cap - (count ?? 0));
    },
    allMailboxes: async () => {
      const { data } = await db.from("email_accounts").select("email").eq("status", "active");
      return (data ?? []).map((r: { email: string }) => r.email);
    },
    senderHeld: async (email) => {
      const status = await mailboxStatus(email).catch(() => null);
      return !!status && status !== "active";
    },
    lastSentFor: async (email) => {
      const { data } = await db
        .from("email_messages")
        .select("created_at")
        .eq("direction", "outbound")
        .eq("from_addr", email)
        .not("message_id", "like", "noop:%")
        .order("created_at", { ascending: false })
        .limit(1);
      const ts = data?.[0]?.created_at;
      return ts ? Date.parse(ts) : null;
    },
    recentSends: new Map<string, number>(),
    gapMs: randomMailboxGapMs,
  };
}

// Per-mailbox spacing: never fire two sends from the SAME mailbox within a
// randomized 90s-6min gap, so a mailbox's outbound looks human, not botted.
const MAILBOX_GAP_MIN_SEC = 90;
const MAILBOX_GAP_MAX_SEC = 360;
function randomMailboxGapMs(): number {
  const span = MAILBOX_GAP_MAX_SEC - MAILBOX_GAP_MIN_SEC;
  return (MAILBOX_GAP_MIN_SEC + Math.floor(Math.random() * (span + 1))) * 1000;
}
/** Short, randomized retry (minutes) when a send is deferred by the mailbox gap. */
function gapRetryMinutes(): number {
  return 4 + Math.floor(Math.random() * 9); // 4-12 min
}
/** Probability a tick no-ops, so the effective cadence isn't a fixed rhythm.
 *  Override with SEQUENCE_TICK_SKIP_PROB (0 disables). */
function tickSkipProbability(): number {
  const raw = Number(process.env.SEQUENCE_TICK_SKIP_PROB);
  if (Number.isFinite(raw) && raw >= 0 && raw <= 0.9) return raw;
  return 0.35;
}

const DELAY_DAYS = 4; // gap between every step
const CLAIM_MINUTES = 10; // claim window — also auto-retries a crashed mid-send
const HOLD_HOURS = 24; // re-check an unverified lead tomorrow
const DEFAULT_LIMIT = 20;
const MAX_STEP = 4;

export interface SeqLeadRow {
  id: string;
  business_name: string;
  email: string | null;
  demo_url: string | null;
  screenshot_url: string | null;
  call_segment: string | null;
  website_kind: string | null;
  needs_improvement: boolean | null;
  phone: string | null;
  lifecycle_stage: string | null;
  inbox_status: string | null;
  stage: string | null;
  verification_status: string | null;
  seq_status: string | null;
  seq_step: number | null;
  seq_next_step_at: string | null;
  seq_sender_email: string | null;
  language_code: string | null;
  country_code: string | null;
  /** Closure / exhibitor leads: never in this (website / AI-services) sequence. */
  signal_type?: string | null;
}

/** Closure (liquidation) and exhibitor leads have their own offer email (stage 5), never the sequence. */
export function isSignalLead(lead: SeqLeadRow): boolean {
  const seg = resolveSegment(lead);
  return Boolean(lead.signal_type) || seg === "liquidation" || seg === "exhibitor";
}

export interface TickSummary {
  due: number;
  sent: number;
  held: number;
  stopped: number;
  completed: number;
  skipped: number;
  paused?: boolean;
}

export const SEQ_COLS =
  "id,business_name,email,demo_url,screenshot_url,call_segment,website_kind,needs_improvement,phone," +
  "lifecycle_stage,inbox_status,stage,verification_status,seq_status,seq_step,seq_next_step_at," +
  "seq_sender_email,language_code,country_code,address,signal_type";

function plusDaysIso(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}
function plusHoursIso(hours: number): string {
  return new Date(Date.now() + hours * 3_600_000).toISOString();
}
function plusMinutesIso(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

/** State patch after a step is sent (or found already sent). */
export function advanceState(targetStep: SeqStep, maxStep: number = MAX_STEP): Record<string, unknown> {
  if (targetStep >= maxStep) {
    return { seq_step: maxStep, seq_status: "completed", seq_next_step_at: null };
  }
  return { seq_step: targetStep, seq_next_step_at: plusDaysIso(DELAY_DAYS) };
}

/**
 * What to do after attempting a send. THE reputation rule: only advance the
 * ladder when the email actually went out. A held send (kill switch / cap)
 * defers; a real failure (SMTP reject at send time, e.g. recipient refused)
 * must NOT trigger a follow-up — we stop instead. `noop` (no mailbox connected,
 * $0 test mode) counts as "advance" so the state machine still moves in dev.
 */
export type SendOutcome = "advance" | "defer" | "fail";
export function classifySendOutcome(result: {
  sent: boolean;
  noop?: boolean;
  reason?: "paused" | "capped" | string;
}): SendOutcome {
  if (result.reason === "paused" || result.reason === "capped") return "defer";
  if (result.sent || result.noop) return "advance";
  return "fail";
}

/**
 * Stop a lead's sequence (reply / unsubscribe / suppression / no email).
 * Exported so the reply hooks (email sync + Instantly webhook) can call it.
 */
export async function stopSequence(leadId: string, reason: string): Promise<void> {
  await getDb()
    .from("leads")
    .update({ seq_status: "stopped", seq_next_step_at: null })
    .eq("id", leadId);
  log.info({ lead_id: leadId, reason }, "sequence.stopped");
}

export type EnrollRefusal =
  | "no_email"
  | "suppressed"
  | "no_demo"
  | "signal_offer"
  | "unverified"
  | "already_active"
  | "copy_unsaved";

export interface EnrollResult {
  enrolled: boolean;
  reason?: EnrollRefusal;
  /** False only when approved wording was passed but the column (migration 059) isn't there yet. */
  copy_saved?: boolean;
}

/**
 * Operator-approved wording for this lead, by step ("1" = first email). Sent as-is, never translated.
 * A batch email ("Email this batch", lib/campaigns/batch-email.ts, 24 Nov 2026) adds to each step its campaign_id,
 * and to step 1 the campaign's daily_limit and which email it is (used, for the Templates page Results).
 */
export type LeadCopy = Record<string, { subject: string; body: string; campaign_id?: string; daily_limit?: number; used?: EmailUsed; ignore_window?: boolean; released_at?: string }>;
type PlanCopyStep = LeadCopy[string];

/** What a send from a written plan adds to its email_sent event (scoreboard + campaign). Pure. */
export function planStepMeta(approved: PlanCopyStep | null, step: number, planMax: number | null): Record<string, unknown> {
  return {
    ...(approved?.used && step === 1 ? { email_used: approved.used } : {}),
    // A follow-up from Send email or a batch email (the first email of a batch email is not one).
    ...(planMax && step > 1 ? { follow_up: true } : {}),
    ...(approved?.campaign_id ? { campaign_id: approved.campaign_id } : {}),
  };
}

/** Stages past first contact: a batch email's first email never goes to these (CRM board moves, replies). */
const PAST_FIRST_CONTACT = new Set(["replied", "meeting_booked", "meeting_done", "improved", "handed_over", "closed_won", "closed_lost", "dead"]);
const EARLY_STAGES = new Set(["scraped", "enriched", "generated", "deployed", "needs_email"]);

/** The stage after a first email: outreached from an early stage, never backwards (null = leave it). Pure. */
export function stageAfterFirstEmail(stage: string | null | undefined): "outreached" | null {
  return !stage || EARLY_STAGES.has(stage) ? "outreached" : null;
}

/**
 * Extra checks for a batch email's step (review, 24 Nov 2026). Its mailbox is pinned at start, so it skips the
 * rotation's cap check: a mailbox at today's limit holds THIS lead only (the tick goes on), and a mailbox removed
 * since then stops the plan (otherwise the send would be a silent no-op recorded as sent). A first email is dropped
 * for a lead that was emailed some other way since (Send email) or moved past first contact. Pure.
 */
export function batchPlanGuard(o: {
  step: number;
  stage: string | null;
  emailedBefore: boolean;
  senderActive: boolean;
  /** The mailbox exists but is paused: hold the lead until Resume instead of stopping it. */
  senderPaused?: boolean;
  senderRoom: number;
}): { stop: "already_emailed" | "reply_or_suppressed" | "sender_removed" } | { hold: true } | null {
  if (o.step === 1 && o.stage && PAST_FIRST_CONTACT.has(o.stage)) return { stop: "reply_or_suppressed" };
  if (o.step === 1 && o.emailedBefore) return { stop: "already_emailed" };
  if (!o.senderActive) return o.senderPaused ? { hold: true } : { stop: "sender_removed" };
  if (o.senderRoom <= 0) return { hold: true };
  return null;
}

/** A batch email's first email counts toward its campaign's daily limit. Pure. */
export function campaignDailyLimit(approved: PlanCopyStep | null, step: number): { campaignId: string; limit: number } | null {
  if (step !== 1 || !approved?.campaign_id || !approved.daily_limit || approved.daily_limit < 1) return null;
  return { campaignId: approved.campaign_id, limit: approved.daily_limit };
}

/**
 * Why this lead can't start the sequence right now, or null. Shared by enroll and the Send email preview
 * so the preview never promises a send that enroll would refuse. No paid calls.
 */
export async function enrollRefusal(
  lead: SeqLeadRow,
  opts: { allowNoDemo?: boolean } = {},
): Promise<Exclude<EnrollRefusal, "copy_unsaved"> | null> {
  if (lead.seq_status === "active") return "already_active";
  // Closure / exhibitor leads would otherwise get website copy: they use their own offer email.
  if (isSignalLead(lead)) return "signal_offer";
  if (!lead.email) return "no_email";
  // The services variant (has_website → AI services) pitches no website, so it
  // needs no demo_url. build/improve still require a built demo to link to.
  // Use the canonical segment (shared with the UI) so an unset call_segment on a
  // healthy-site lead resolves the same way the dashboard shows it.
  // allowNoDemo (the Send email preview, where the operator saw the no-demo wording): build/improve leads
  // without a demo get the 2-step "want a free sample?" version. Campaign launches still require the demo.
  if (!opts.allowNoDemo && variantFor(resolveSegment(lead)) !== "services" && !lead.demo_url) return "no_demo";
  if (await isSuppressed(lead, "email")) return "suppressed";
  if (sendDecision((lead.verification_status as VerifyStatus | null), verificationActive()) === "skip") return "unverified";
  return null;
}


/**
 * Enroll a lead at step 0 so the next tick sends step 1. Operator-initiated
 * (the dashboard "Enroll" button). Does NOT pin a sender — the first tick
 * (resolveSendSlot) owns cap-aware rotation + pinning, so leaving
 * seq_sender_email null is what lets rotation run on the first send.
 *
 * `firstSendAt` (optional) staggers the first send instead of firing "now" — the
 * launch route spreads a batch across the send window so sends drip out rather
 * than bursting (a deliverability red flag). Defaults to now (immediate).
 */
export async function enrollLeadInSequence(
  leadId: string,
  firstSendAt?: string,
  opts: { copy?: LeadCopy | null; requireCopy?: boolean; allowNoDemo?: boolean } = {},
): Promise<EnrollResult> {
  const db = getDb();
  const { data: lead } = await db.from("leads").select(SEQ_COLS).eq("id", leadId).single<SeqLeadRow>();
  if (!lead) throw new Error(`lead not found: ${leadId}`);

  const refusal = await enrollRefusal(lead, { allowNoDemo: opts.allowNoDemo });
  if (refusal) return { enrolled: false, reason: refusal };

  // Do NOT pin seq_sender_email here — the first tick's resolveSendSlot rotates
  // over the mailbox pool (cap-aware) and pins the chosen sender. Pinning at
  // enroll time would make the first send look like a follow-up and skip rotation.
  // The approved wording is written in the SAME update (no window where the tick could send the default);
  // an enroll without a preview clears any older approval.
  const base = {
    seq_status: "active",
    seq_step: 0,
    seq_next_step_at: firstSendAt ?? new Date().toISOString(),
  };
  const copy = opts.copy && Object.keys(opts.copy).length ? opts.copy : null;
  let copySaved = true;
  const { error } = await db.from("leads").update({ ...base, seq_copy_overrides: copy }).eq("id", leadId);
  if (error) {
    if (!isMissingColumn(error, "seq_copy_overrides")) throw new Error(`enroll failed: ${error.message}`);
    // Migration 059 not applied yet: edited wording can't be honoured, so refuse rather than send something else.
    if (copy && opts.requireCopy) return { enrolled: false, reason: "copy_unsaved", copy_saved: false };
    const { error: e2 } = await db.from("leads").update(base).eq("id", leadId);
    if (e2) throw new Error(`enroll failed: ${e2.message}`);
    copySaved = !copy;
  }
  // A follow-up plan from the Send email window (seq_max_step, migration 060) must not cap this ladder.
  await clearFollowUpPlan(db, leadId);
  log.info({ lead_id: leadId, approved_copy: Boolean(copy), copy_saved: copySaved }, "sequence.enrolled");
  return { enrolled: true, copy_saved: copySaved };
}

async function clearFollowUpPlan(db: ReturnType<typeof getDb>, leadId: string): Promise<void> {
  const { error } = await db.from("leads").update({ seq_max_step: null }).eq("id", leadId);
  if (error && !isMissingColumn(error, "seq_max_step")) log.warn({ lead_id: leadId, err: error.message }, "sequence.plan_clear_failed");
}

/**
 * Follow-up plans written in the Send email window: lead id → total emails (first + follow-ups).
 * Tolerates migration 060 not being applied (empty map → every lead runs the classic ladder).
 */
async function loadFollowUpPlans(db: ReturnType<typeof getDb>, ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const { data, error } = await db.from("leads").select("id,seq_max_step").in("id", ids);
  if (error) {
    if (!isMissingColumn(error, "seq_max_step")) log.warn({ err: error.message }, "sequence.plan_load_failed");
    return out;
  }
  for (const r of (data ?? []) as { id: string; seq_max_step: number | null }[]) {
    if (r.seq_max_step && r.seq_max_step > 0) out.set(r.id, r.seq_max_step);
  }
  return out;
}

/** Approved wording for the due leads. Tolerates migration 059 not being applied (returns an empty map). */
async function loadLeadCopies(db: ReturnType<typeof getDb>, ids: string[]): Promise<Map<string, LeadCopy>> {
  const out = new Map<string, LeadCopy>();
  if (!ids.length) return out;
  const { data, error } = await db.from("leads").select("id,seq_copy_overrides").in("id", ids);
  if (error) {
    if (!isMissingColumn(error, "seq_copy_overrides")) log.warn({ err: error.message }, "sequence.lead_copy_load_failed");
    return out;
  }
  for (const r of (data ?? []) as { id: string; seq_copy_overrides: LeadCopy | null }[]) {
    if (r.seq_copy_overrides) out.set(r.id, r.seq_copy_overrides);
  }
  return out;
}

export async function runSequenceTick(opts?: { limit?: number }): Promise<TickSummary> {
  const summary: TickSummary = { due: 0, sent: 0, held: 0, stopped: 0, completed: 0, skipped: 0 };

  // The emergency stop (app) or the env kill switch — same as sendOutreachEmail: nothing is touched, steps wait.
  if (await outreachPaused()) {
    log.warn("sequence.paused (emergency stop / kill switch)");
    return { ...summary, paused: true };
  }

  // Non-deterministic cadence: the cron fires often (every ~2-3 min), but each
  // run randomly no-ops so the effective send rhythm isn't a fixed interval (a
  // fixed every-N-min pattern is a deliverability tell). Caps + the staggered
  // seq_next_step_at mean a skipped tick just defers a lead a couple minutes.
  if (Math.random() < tickSkipProbability()) {
    log.info("sequence.tick_skipped (cadence jitter)");
    return summary;
  }

  const db = getDb();
  const limit = Math.max(1, opts?.limit ?? DEFAULT_LIMIT);
  const { data: due } = await db
    .from("leads")
    .select(SEQ_COLS)
    .eq("seq_status", "active")
    .lte("seq_next_step_at", new Date().toISOString())
    .order("seq_next_step_at", { ascending: true })
    .limit(limit);

  const rows = (due ?? []) as unknown as SeqLeadRow[];
  summary.due = rows.length;

  const deps = await sendDeps(db);
  const leadCopies = await loadLeadCopies(db, rows.map((r) => r.id));
  const followUpPlans = await loadFollowUpPlans(db, rows.map((r) => r.id));

  for (const lead of rows) {
    // Atomic claim — push seq_next_step_at forward; only the tick that flips it
    // off the original timestamp proceeds. Zero rows = another tick won.
    const { data: claimed } = await db
      .from("leads")
      .update({ seq_next_step_at: plusHoursIso(CLAIM_MINUTES / 60) })
      .eq("id", lead.id)
      .eq("seq_status", "active")
      .eq("seq_next_step_at", lead.seq_next_step_at as string)
      .select("id");
    if (!claimed || claimed.length === 0) {
      summary.skipped++;
      continue;
    }

    // Reply / suppression recheck (covers a reply landing between sync and tick).
    const suppressed =
      lead.lifecycle_stage === "unsubscribed" ||
      lead.lifecycle_stage === "dnc" ||
      lead.inbox_status === "needs_reply" ||
      lead.stage === "replied" ||
      (await isSuppressed(lead, "email"));
    if (suppressed) {
      await stopSequence(lead.id, "reply_or_suppressed");
      summary.stopped++;
      continue;
    }

    // Bounce gate — NEVER follow up on an address that already bounced. A prior
    // step that hard-bounced (recorded as an email_bounced event by the inbox
    // sync or the webhook) means the mailbox is bad; another send would hurt
    // sender reputation. Stop the ladder.
    const { data: bouncedEvents } = await db
      .from("outreach_events")
      .select("id")
      .eq("lead_id", lead.id)
      .eq("kind", "email_bounced")
      .limit(1);
    if (bouncedEvents && bouncedEvents.length > 0) {
      await stopSequence(lead.id, "bounced");
      summary.stopped++;
      continue;
    }

    if (!lead.email) {
      await stopSequence(lead.id, "no_email");
      summary.stopped++;
      continue;
    }

    // Follow-ups the operator wrote in Send email: their own length and wording, any lead type.
    const planMax = followUpPlans.get(lead.id) ?? null;

    // Backstop: a closure / exhibitor lead must never get website / AI-services copy. Follow-ups the operator
    // wrote themselves (planMax) are exempt: that wording is theirs, e.g. the inventory or stand offer.
    if (!planMax && isSignalLead(lead)) {
      await stopSequence(lead.id, "signal_offer");
      summary.stopped++;
      continue;
    }

    const targetStep = ((lead.seq_step ?? 0) + 1) as SeqStep;
    // Canonical segment (shared with the UI) → correct variant even when
    // call_segment is unset on a healthy-site lead.
    const segment = resolveSegment(lead);
    // Per-variant cap: services, and build/improve with no demo built yet, stop after 1 follow-up
    // (step 2); build/improve with a demo at 4. A demo built mid-sequence switches to the 4-step version.
    // A Send-email plan is plain text: no screenshot, no automatic demo link (noDemo), its own length.
    const noDemo = Boolean(planMax) || usesNoDemoCopy(variantFor(segment), !lead.demo_url);
    const vmax = planMax ?? maxStepForVariant(variantFor(segment), noDemo);
    if (targetStep > vmax) {
      await db
        .from("leads")
        .update({ seq_status: "completed", seq_next_step_at: null })
        .eq("id", lead.id);
      summary.completed++;
      continue;
    }

    // Per-step idempotency — already sent this step? Advance without resending.
    const { data: prior } = await db
      .from("outreach_events")
      .select("id")
      .eq("lead_id", lead.id)
      .eq("kind", "email_sent")
      .contains("meta", { step: targetStep })
      .limit(1);
    if (prior && prior.length > 0) {
      await db.from("leads").update(advanceState(targetStep, vmax)).eq("id", lead.id);
      summary.skipped++;
      continue;
    }

    // A batch email's first send to a never-checked address checks it first (free built-in check; a paid checker
    // only when one has credits), like Send email does. Its result then goes through the gate below.
    const planned = leadCopies.get(lead.id)?.[String(targetStep)] ?? null;
    if (targetStep === 1 && planned?.campaign_id && (!lead.verification_status || lead.verification_status === "unknown") && verificationActive()) {
      const checked = await verifyLead({ id: lead.id, email: lead.email }).catch((err) => {
        log.warn({ lead_id: lead.id, err: String(err) }, "sequence.batch_verify_failed");
        return null;
      });
      if (checked) lead.verification_status = checked.status;
      if (!checked || lead.verification_status === "unknown" || !lead.verification_status) {
        await stopSequence(lead.id, "unverified");
        summary.stopped++;
        log.info({ lead_id: lead.id }, "sequence.batch_unconfirmed (address couldn't be checked)");
        continue;
      }
    }

    // Verification gate (same as stage-5-email).
    const decision = sendDecision((lead.verification_status as VerifyStatus | null), verificationActive());
    if (decision === "skip") {
      await stopSequence(lead.id, "unverified");
      summary.stopped++;
      continue;
    }
    if (decision === "hold") {
      // Re-check tomorrow; stay active.
      await db.from("leads").update({ seq_next_step_at: plusHoursIso(HOLD_HOURS) }).eq("id", lead.id);
      summary.held++;
      continue;
    }

    // Resolve the sending mailbox via campaign-aware rotation. Handles:
    // pinned-sender reuse, cap-aware first-send rotation, and campaign windows.
    const slot = await resolveSendSlot(
      { id: lead.id, seq_sender_email: lead.seq_sender_email, country_code: lead.country_code },
      deps,
    );
    if ("defer" in slot) {
      // No eligible mailbox right now — capped (retry in ~24h) or resting on the
      // per-mailbox gap (retry in a few minutes). retryMinutes says which.
      await db
        .from("leads")
        .update({ seq_next_step_at: plusMinutesIso(slot.retryMinutes) })
        .eq("id", lead.id);
      summary.held++;
      log.info({ lead_id: lead.id, retry_minutes: slot.retryMinutes }, "sequence.deferred");
      continue;
    }
    const senderEmail = slot.senderEmail;

    // Window gate: hold if we're outside the campaign's allowed day/hour window.
    // Applies to step 1 (first send) and corrects any drift on later steps.
    // "Send now" (29 Nov 2026) marks a first email to go regardless of the window for an hour after the press (held
    // longer by a cap → back to the window): everything else below still applies.
    const released = !!planned?.ignore_window && skipWindowActive(planned.released_at, new Date());
    if (!released && !isWithinWindow(new Date(), slot.window)) {
      const nextAt = nextSlot({
        after: new Date(),
        window: slot.window,
        seed: `${lead.id}:${targetStep}`,
      }).toISOString();
      await db.from("leads").update({ seq_next_step_at: nextAt }).eq("id", lead.id);
      summary.held++;
      log.info({ lead_id: lead.id, step: targetStep }, "sequence.held (outside send window)");
      continue;
    }

    // Pin on first send so every follow-up reuses this mailbox.
    if (!lead.seq_sender_email) {
      await db.from("leads").update({ seq_sender_email: senderEmail }).eq("id", lead.id);
    }

    // Render with the canonical segment so the copy (build vs improve vs AI
    // services) matches what the dashboard shows — not the raw call_segment.
    // Wording the operator approved in the Send email preview wins, and goes out exactly as approved.
    const approved = leadCopies.get(lead.id)?.[String(targetStep)] ?? null;
    if (planMax && !approved) {
      // The plan's wording for this step is missing: never fall back to a pitch the operator didn't write.
      await db.from("leads").update({ seq_status: "completed", seq_next_step_at: null }).eq("id", lead.id);
      summary.completed++;
      log.warn({ lead_id: lead.id, step: targetStep }, "sequence.plan_copy_missing");
      continue;
    }
    // A batch email sends at most its daily limit of first emails in any 24 hours (operator decision: 10 a day).
    // The launch already spreads them that way; this holds the rest when sends bunch up (caps, holds, a pause).
    const dailyLimit = campaignDailyLimit(approved, targetStep);
    if (dailyLimit) {
      const since = new Date(Date.now() - 86_400_000).toISOString();
      const { count, error: countErr } = await db
        .from("outreach_events")
        .select("id", { count: "exact", head: true })
        .eq("kind", "email_sent")
        .contains("meta", { campaign_id: dailyLimit.campaignId, step: 1 })
        .gte("created_at", since);
      if (countErr || (count ?? 0) >= dailyLimit.limit) {
        await db.from("leads").update({ seq_next_step_at: plusHoursIso(2) }).eq("id", lead.id);
        summary.held++;
        log.info({ lead_id: lead.id, campaign_id: dailyLimit.campaignId, sent_24h: count, err: countErr?.message }, "sequence.held (campaign daily limit)");
        continue;
      }
    }

    if (approved?.campaign_id) {
      const [{ data: earlier }, active, room] = await Promise.all([
        targetStep === 1
          ? db.from("outreach_events").select("id").eq("lead_id", lead.id).eq("kind", "email_sent").limit(1)
          : Promise.resolve({ data: [] as { id: string }[] }),
        deps.allMailboxes(),
        deps.remainingFor(senderEmail),
      ]);
      const guard = batchPlanGuard({
        step: targetStep,
        stage: lead.stage ?? null,
        emailedBefore: (earlier ?? []).length > 0,
        senderActive: active.includes(senderEmail),
        senderPaused: !active.includes(senderEmail) && !!(await deps.senderHeld?.(senderEmail)),
        senderRoom: room,
      });
      if (guard && "stop" in guard) {
        await stopSequence(lead.id, guard.stop);
        summary.stopped++;
        log.info({ lead_id: lead.id, step: targetStep, reason: guard.stop }, "sequence.batch_stopped");
        continue;
      }
      if (guard) {
        await db.from("leads").update({ seq_next_step_at: plusHoursIso(2) }).eq("id", lead.id);
        summary.held++;
        log.info({ lead_id: lead.id, sender: senderEmail }, "sequence.held (batch mailbox paused or at its daily limit)");
        continue;
      }
    }

    // Campaign wording is written for the demo version (screenshot, link), so a no-demo lead never uses it.
    const campaignCopy = noDemo ? null : ("copyOverrides" in slot ? slot.copyOverrides : null)?.[String(targetStep)] ?? null;
    let rendered = renderSequenceEmail(
      { ...lead, call_segment: segment, no_demo: noDemo },
      targetStep,
      approved ?? campaignCopy,
      "copyStyle" in slot ? slot.copyStyle : "friendly",
    );

    // Auto-detect the lead's language (from reviews, else country) and localize
    // the email at send time. Falls back to English on unknown language / failure.
    // Approved wording is never translated: the operator saw (or translated) it already.
    const langCode = resolveLanguageCode(lead.language_code, lead.country_code);
    if (!approved && languageName(langCode)) {
      const translated = await translateOutreachEmail({
        subject: rendered.subject,
        html: rendered.html,
        targetLangCode: langCode,
      });
      if (translated) {
        rendered = { ...rendered, subject: translated.subject, html: translated.html };
      } else {
        log.warn({ leadId: lead.id, langCode }, "outreach translation unavailable, sending English");
      }
    }

    // Spam-risk gate: flag (don't block) copy that trips deliverability heuristics.
    // Runs on the FINAL (possibly translated) text.
    const spam = spamCheck(rendered.subject, rendered.html);
    if (spam.level !== "low") {
      log.warn(
        { leadId: lead.id, step: targetStep, level: spam.level, flags: spam.flags },
        "outreach copy tripped spam-risk heuristics",
      );
    }

    const screenshotPath =
      rendered.useScreenshot && lead.screenshot_url ? lead.screenshot_url : undefined;

    const result = await sendOutreachEmail({
      to: lead.email,
      subject: rendered.subject,
      html: rendered.html,
      senderEmail,
      screenshotPath,
    });

    const outcome = classifySendOutcome(result);

    // Held by kill switch or daily cap — restore this lead's due time and stop
    // the tick (the next leads would hit the same wall). No state change.
    if (outcome === "defer" && result.mailboxPaused) {
      // Its mailbox is paused (auto-pause): this lead waits an hour; the other leads keep sending.
      await db.from("leads").update({ seq_next_step_at: plusMinutesIso(60) }).eq("id", lead.id);
      summary.held++;
      continue;
    }
    if (outcome === "defer" && approved?.campaign_id && result.reason === "capped") {
      // A batch lead's pinned mailbox hit its cap: hold this lead only, other mailboxes keep sending.
      await db.from("leads").update({ seq_next_step_at: plusHoursIso(2) }).eq("id", lead.id);
      summary.held++;
      continue;
    }
    if (outcome === "defer") {
      await db
        .from("leads")
        .update({ seq_next_step_at: lead.seq_next_step_at })
        .eq("id", lead.id);
      summary.held++;
      log.info({ lead_id: lead.id, reason: result.reason }, "sequence.deferred");
      break;
    }

    // Record the outbound attempt either way so the Inbox + history show it.
    const bodyText = sentBodyText(rendered.html);
    await db.from("email_messages").insert({
      lead_id: lead.id,
      direction: "outbound",
      message_id: result.messageId,
      from_addr: senderEmail,
      // What was actually sent (Test mode: the test address + "[TEST → real]" subject), so replies match this lead.
      to_addr: result.to ?? lead.email,
      subject: result.subject ?? rendered.subject,
      body_text: bodyText,
      body_snippet: bodyText.slice(0, 200),
      status: result.sent ? "sent" : "failed",
    });

    // The send FAILED (recipient refused / SMTP error — NOT a cap/pause). Do
    // NOT advance: following up after a non-send hurts sender reputation. Stop
    // the ladder and surface it; the operator can re-enroll if it was transient.
    if (outcome === "fail") {
      await db.from("outreach_events").insert({
        lead_id: lead.id,
        kind: "email_send_failed",
        meta: { step: targetStep, error: result.error ?? null },
      });
      await stopSequence(lead.id, "send_failed");
      summary.stopped++;
      log.warn({ lead_id: lead.id, step: targetStep, err: result.error }, "sequence.send_failed");
      continue;
    }

    // Sent (or $0 no-op) — record it and advance the ladder.
    await db.from("outreach_events").insert({
      lead_id: lead.id,
      kind: "email_sent",
      meta: {
        step: targetStep,
        ...planStepMeta(approved, targetStep, planMax),
        segment: lead.call_segment,
        screenshot: !!screenshotPath,
        link: rendered.useLink,
        noop: result.noop,
        message_id: result.messageId,
      },
    });

    const patch = advanceState(targetStep, vmax);
    // Step 1 also flips the legacy funnel stage so existing reporting works.
    // Never backwards: a lead already further along (e.g. moved on the CRM board) keeps its stage.
    if (targetStep === 1) {
      const next = stageAfterFirstEmail(lead.stage);
      if (next) patch.stage = next;
    }
    // For non-terminal steps, override the next-step time with a windowed slot
    // (campaign hours + jitter) instead of a bare plusDaysIso.
    if (patch.seq_next_step_at != null) {
      patch.seq_next_step_at = nextSlot({
        after: new Date(Date.now() + DELAY_DAYS * 86_400_000),
        window: slot.window,
        seed: `${lead.id}:${targetStep}`,
      }).toISOString();
    }
    await db.from("leads").update(patch).eq("id", lead.id);

    // Record this send so the per-mailbox gap applies to the next lead in THIS
    // run too (the DB row above may not be visible to an immediate re-read).
    deps.recentSends.set(senderEmail, Date.now());

    summary.sent++;
    log.info({ lead_id: lead.id, step: targetStep, noop: result.noop }, "sequence.sent");

    // Gentle spacing between sends.
    await new Promise((r) => setTimeout(r, 2_000));
  }

  log.info({ ...summary }, "sequence.tick_done");
  return summary;
}
