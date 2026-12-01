/**
 * watchdog/run.ts — one run of the outreach watchdog: read what went out, apply the fixed rules, let the AI read the
 * new messages, and press the emergency stop when something is clearly wrong (1 Dec 2026, workflows/stop_outreach.md).
 *
 * Inputs:  email_messages (outgoing), outreach_events (email_sent / bounced / complaint / send_failed / unsubscribe /
 *          reply_sent), contact_form_runs, call_attempts, email_accounts (caps), leads (names, opt-outs), Test mode,
 *          the stop switch; OPENAI_WATCHDOG_MODEL via lib/services/openai-brain.ts brainJson (about 1 cent a run, only
 *          when something new went out; WATCHDOG_AI_MAX_PER_RUN messages at most, 0 = rules only)
 * Outputs: app_settings 'outreach_watchdog' (last run, what the AI has read, the last findings, keys already
 *          reported); the emergency stop switched on (lib/outreach-stop.ts, by "watchdog") when a stop finding is new
 *          and Test mode is off; Telegram / the team email when set up
 * Used by: scripts/cloud-run-job.ts (before the email, automation and call ticks), lib/notifications/notifications-load.ts
 *          (reads the findings)
 *
 * At most one run every 10 minutes. Never throws into the tick that called it. After a Resume it only looks at what
 * went out since, so the same evidence never stops outreach twice.
 */
import "@/lib/server-guard";
import { env } from "@/lib/config";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { getOutreachStop, stopOutreach } from "@/lib/outreach-stop";
import { getTestMode } from "@/lib/test-mode";
import { getRampedDailyCap } from "@/lib/services/email-sender";
import { brainJson, isBrainConfigured } from "@/lib/services/openai-brain";
import { sendTelegram } from "@/lib/services/telegram";
import { isOngageConfigured, sendEmailOngage } from "@/lib/services/ongage";
import { getSenderAccount } from "@/lib/services/email-sender";
import { checkOutreach, newFindings, shouldStop, type Finding, type WatchInput } from "./rules";
import { REVIEW_SCHEMA, parseReview, reviewInput, reviewInstructions, type ReviewItem } from "./ai-review";

const log = getLogger("watchdog");
const KEY = "outreach_watchdog";
const MIN_GAP_MS = 10 * 60_000;
const WINDOW_MS = 24 * 3_600_000;
const FINDINGS_MAX = 40;
const SEEN_MAX = 300;
/** A hand-written Inbox answer is recorded within moments of its email: those are a person's words, not checked. */
const HAND_REPLY_GAP_MS = 3 * 60_000;

export interface SavedFinding {
  at: string;
  code: string;
  severity: "stop" | "warn";
  title: string;
  detail: string;
  leadIds: string[];
  /** This finding switched the emergency stop on. */
  stopped: boolean;
  /** Found while Test mode was on (nothing was stopped). */
  testMode: boolean;
}

export interface WatchdogState {
  lastRunAt: string | null;
  /** The AI has read every outgoing message up to here. */
  aiCheckedUntil: string | null;
  seenKeys: string[];
  findings: SavedFinding[];
}

const EMPTY: WatchdogState = { lastRunAt: null, aiCheckedUntil: null, seenKeys: [], findings: [] };

export function parseWatchdogState(value: unknown): WatchdogState {
  if (!value || typeof value !== "object") return EMPTY;
  const v = value as Record<string, unknown>;
  const s = (x: unknown) => (typeof x === "string" && x ? x : null);
  return {
    lastRunAt: s(v.lastRunAt),
    aiCheckedUntil: s(v.aiCheckedUntil),
    seenKeys: Array.isArray(v.seenKeys) ? (v.seenKeys as unknown[]).filter((k): k is string => typeof k === "string").slice(0, SEEN_MAX) : [],
    findings: Array.isArray(v.findings)
      ? (v.findings as unknown[])
          .map((f) => (f ?? {}) as Partial<SavedFinding>)
          .filter((f) => typeof f.at === "string" && typeof f.title === "string" && (f.severity === "stop" || f.severity === "warn"))
          .map((f) => ({
            at: f.at as string,
            code: typeof f.code === "string" ? f.code : "unknown",
            severity: f.severity as "stop" | "warn",
            title: f.title as string,
            detail: typeof f.detail === "string" ? f.detail : "",
            leadIds: Array.isArray(f.leadIds) ? f.leadIds.filter((x): x is string => typeof x === "string").slice(0, 5) : [],
            stopped: f.stopped === true,
            testMode: f.testMode === true,
          }))
          .slice(0, FINDINGS_MAX)
      : [],
  };
}

/** The window the rules look at: the last 24 hours, or since the last Resume when that is later. */
export function windowStart(now: Date, resumedAt: string | null): Date {
  const day = now.getTime() - WINDOW_MS;
  const r = resumedAt ? Date.parse(resumedAt) : NaN;
  return new Date(Number.isFinite(r) && r > day ? r : day);
}

export interface Loaded {
  input: Omit<WatchInput, "now">;
  /** Outgoing messages the AI hasn't read yet, newest first. */
  review: (ReviewItem & { at: string })[];
}

export interface WatchdogDeps {
  now(): Date;
  stop(): Promise<{ on: boolean; resumedAt: string | null }>;
  testMode(): Promise<boolean>;
  readState(): Promise<WatchdogState>;
  saveState(s: WatchdogState): Promise<void>;
  load(since: Date, aiSince: Date): Promise<Loaded>;
  /** The AI's answer for these messages, or null when the AI isn't set up / the cap is 0. Throws when it fails. */
  ask(items: ReviewItem[]): Promise<unknown | null>;
  pressStop(reason: string): Promise<boolean>;
  alert(subject: string, lines: string[]): Promise<void>;
}

export interface WatchdogSummary {
  ran: boolean;
  skipped?: "stopped" | "recent";
  findings?: number;
  stopped?: boolean;
  reviewed?: number;
}

export async function runWatchdog(opts: { force?: boolean } = {}, deps: WatchdogDeps = realDeps): Promise<WatchdogSummary> {
  const now = deps.now();
  const stop = await deps.stop();
  // Already stopped: nothing goes out, nothing to judge. (The AI catches up on what it missed after Resume.)
  if (stop.on) return { ran: false, skipped: "stopped" };
  const state = await deps.readState();
  if (!opts.force && state.lastRunAt && now.getTime() - Date.parse(state.lastRunAt) < MIN_GAP_MS) return { ran: false, skipped: "recent" };

  const since = windowStart(now, stop.resumedAt);
  const aiFrom = state.aiCheckedUntil ? Date.parse(state.aiCheckedUntil) : NaN;
  const aiSince = new Date(Number.isFinite(aiFrom) && aiFrom > since.getTime() ? aiFrom : since.getTime());
  const testMode = await deps.testMode();
  const { input, review } = await deps.load(since, aiSince);

  const found: Finding[] = checkOutreach({ ...input, now });
  let aiCheckedUntil = state.aiCheckedUntil;
  if (review.length) {
    try {
      const data = await deps.ask(review);
      if (data !== null) {
        found.push(...parseReview(data, review));
        aiCheckedUntil = review.reduce((max, r) => (r.at > max ? r.at : max), aiSince.toISOString());
      }
    } catch (err) {
      log.warn({ err: String(err).slice(0, 200) }, "watchdog.ai_failed");
      found.push({
        code: "ai_unavailable",
        severity: "warn",
        title: "The AI couldn't read the outgoing messages",
        detail: "The fixed rules still ran. The AI part will try again on the next run.",
        leadIds: [],
        key: `ai_unavailable:${now.toISOString().slice(0, 10)}`,
      });
    }
  }

  const fresh = newFindings(found, state.seenKeys);
  const stopNow = shouldStop(fresh, { testMode });
  const cause = fresh.find((f) => f.severity === "stop");
  let stopped = false;
  if (stopNow && cause) {
    const more = fresh.filter((f) => f.severity === "stop").length - 1;
    stopped = await deps.pressStop(`${cause.title}${more > 0 ? ` (and ${more} more)` : ""}`);
  }
  const at = now.toISOString();
  const saved: SavedFinding[] = fresh.map((f) => ({
    at,
    code: f.code,
    severity: f.severity,
    title: f.title,
    detail: f.detail,
    leadIds: f.leadIds.slice(0, 5),
    stopped: stopped && f.severity === "stop",
    testMode,
  }));
  await deps.saveState({
    lastRunAt: at,
    aiCheckedUntil,
    seenKeys: [...fresh.map((f) => f.key), ...state.seenKeys].slice(0, SEEN_MAX),
    findings: [...saved, ...state.findings].slice(0, FINDINGS_MAX),
  });
  if (stopped) {
    await deps
      .alert("Outreach was stopped by the watchdog", [
        ...fresh.filter((f) => f.severity === "stop").map((f) => `${f.title}. ${f.detail}`),
        "No email, contact form or AI call goes out until someone presses Resume in the app.",
      ])
      .catch(() => undefined);
  }
  log.info({ findings: fresh.length, stopped, reviewed: review.length, test_mode: testMode }, "watchdog.done");
  return { ran: true, findings: fresh.length, stopped, reviewed: review.length };
}

/** For a tick: run the watchdog and never let it break the tick. */
export async function watchdogBeforeTick(): Promise<WatchdogSummary | { error: string }> {
  try {
    return await runWatchdog();
  } catch (err) {
    log.error({ err: String(err).slice(0, 300) }, "watchdog.failed");
    return { error: String(err).slice(0, 200) };
  }
}

// ── the real data ───────────────────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

async function rows(table: string, build: (q: ReturnType<ReturnType<typeof getDb>["from"]>) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const { data, error } = await build(getDb().from(table));
  if (error) {
    // A table from a migration not run yet (forms 065, calls 045): that channel simply has nothing to check.
    log.warn({ table, err: error.message.slice(0, 160) }, "watchdog.read_failed");
    return [];
  }
  return (data ?? []) as Row[];
}

async function loadReal(since: Date, aiSince: Date): Promise<Loaded> {
  const from = since.toISOString();
  const [msgRows, eventRows, formRows, callRows, boxes] = await Promise.all([
    rows("email_messages", (q) => q.select("id,lead_id,subject,body_text,created_at").eq("direction", "outbound").eq("status", "sent").gte("created_at", from).order("created_at", { ascending: false }).limit(500)),
    rows("outreach_events", (q) =>
      q.select("kind,lead_id,created_at").in("kind", ["email_sent", "email_bounced", "email_complaint", "email_send_failed", "email_unsubscribe", "email_reply_sent"]).gte("created_at", from).order("created_at", { ascending: false }).limit(2000),
    ),
    rows("contact_form_runs", (q) => q.select("id,lead_id,status,message,subject,sent_at,created_at").gte("created_at", from).not("message", "is", null).order("created_at", { ascending: false }).limit(300)),
    rows("call_attempts", (q) => q.select("lead_id,created_at,meta").eq("provider", "voizo").gte("created_at", from).order("created_at", { ascending: false }).limit(500)),
    rows("email_accounts", (q) => q.select("email,status,daily_cap,warmup_started_at,warmup_target_cap,warmup_ramp_days").eq("status", "active")),
  ]);

  // A person's own Inbox answers are not the system's outreach: left out of the content checks.
  const handReplies = eventRows.filter((e) => e.kind === "email_reply_sent").map((e) => ({ leadId: text(e.lead_id), at: Date.parse(String(e.created_at)) }));
  const isHand = (leadId: string | null, at: string) => handReplies.some((h) => h.leadId === leadId && Math.abs(h.at - Date.parse(at)) <= HAND_REPLY_GAP_MS);
  const messages = msgRows
    .map((m) => ({ id: String(m.id), leadId: text(m.lead_id), subject: text(m.subject), body: text(m.body_text), at: String(m.created_at) }))
    .filter((m) => !isHand(m.leadId, m.at));

  const sends = eventRows.filter((e) => e.kind === "email_sent" && e.lead_id).map((e) => ({ leadId: String(e.lead_id), at: String(e.created_at) }));
  const events = eventRows.filter((e) => e.kind !== "email_sent" && e.kind !== "email_reply_sent").map((e) => ({ kind: String(e.kind), leadId: text(e.lead_id), at: String(e.created_at) }));
  const forms = formRows.filter((f) => f.lead_id).map((f) => ({ id: String(f.id), leadId: String(f.lead_id), status: String(f.status), at: String(f.sent_at ?? f.created_at), message: text(f.message), subject: text(f.subject) }));
  // A browser test call (Test voice agent) dials nobody.
  const calls = callRows.filter((c) => c.lead_id && (c.meta as { call_type?: string } | null)?.call_type !== "browser_test").map((c) => ({ leadId: String(c.lead_id), at: String(c.created_at) }));

  // The leads involved: names (for the AI and the findings), whether a sample exists, and who opted out and when.
  const leadIds = [...new Set([...messages.map((m) => m.leadId), ...sends.map((s) => s.leadId), ...forms.map((f) => f.leadId)].filter((x): x is string => !!x))].slice(0, 600);
  const leads = leadIds.length ? await rows("leads", (q) => q.select("id,business_name,demo_url,lifecycle_stage").in("id", leadIds)) : [];
  const byLead = new Map(leads.map((l) => [String(l.id), l]));
  const outIds = leads.filter((l) => l.lifecycle_stage === "unsubscribed" || l.lifecycle_stage === "dnc").map((l) => String(l.id));
  const optRows = outIds.length ? await rows("outreach_events", (q) => q.select("lead_id,created_at").in("lead_id", outIds).in("kind", ["email_unsubscribe", "email_complaint", "call_dnc"]).order("created_at", { ascending: true }).limit(1000)) : [];
  const optOuts: { leadId: string; at: string }[] = [];
  for (const o of optRows) if (!optOuts.some((x) => x.leadId === o.lead_id)) optOuts.push({ leadId: String(o.lead_id), at: String(o.created_at) });

  const dailyCapTotal = boxes.reduce(
    (sum, b) => sum + getRampedDailyCap({ email: String(b.email), daily_cap: (b.daily_cap as number | null) ?? null, warmup_started_at: text(b.warmup_started_at), warmup_target_cap: (b.warmup_target_cap as number | null) ?? null, warmup_ramp_days: (b.warmup_ramp_days as number | null) ?? null }),
    0,
  );

  const after = aiSince.toISOString();
  const max = env.WATCHDOG_AI_MAX_PER_RUN;
  const review: (ReviewItem & { at: string })[] = [
    ...messages.filter((m) => m.at > after && (m.body ?? "").trim()).map((m) => ({ id: m.id, kind: "email" as const, leadId: m.leadId, business: text(byLead.get(m.leadId ?? "")?.business_name) ?? "", hasSample: !!byLead.get(m.leadId ?? "")?.demo_url, subject: m.subject, body: m.body ?? "", at: m.at })),
    ...forms.filter((f) => f.status === "sent" && f.at > after && f.message).map((f) => ({ id: `form:${f.id}`, kind: "form" as const, leadId: f.leadId, business: text(byLead.get(f.leadId)?.business_name) ?? "", hasSample: !!byLead.get(f.leadId)?.demo_url, subject: f.subject, body: f.message ?? "", at: f.at })),
  ]
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, Math.max(0, max));

  return {
    input: { messages, sends, events, optOuts, forms: forms.map(({ leadId, status, at, message }) => ({ leadId, status, at, message })), calls, dailyCapTotal, maxCallAttempts: env.VOIZO_MAX_ATTEMPTS },
    review,
  };
}

const realDeps: WatchdogDeps = {
  now: () => new Date(),
  stop: async () => {
    const s = await getOutreachStop();
    return { on: s.on, resumedAt: s.resumedAt };
  },
  // Unreadable = on (the same as every send point): then the watchdog only reports.
  testMode: async () => (await getTestMode().catch(() => ({ on: true }))).on,
  readState: async () => {
    const { data, error } = await getDb().from("app_settings").select("value").eq("key", KEY).maybeSingle();
    if (error) throw new Error(error.message);
    return parseWatchdogState((data as { value: unknown } | null)?.value);
  },
  saveState: async (s) => {
    const { error } = await getDb().from("app_settings").upsert({ key: KEY, value: s, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) throw new Error(error.message);
  },
  load: loadReal,
  ask: async (items) => {
    if (!items.length || env.WATCHDOG_AI_MAX_PER_RUN <= 0 || !isBrainConfigured()) return null;
    const { data } = await brainJson<unknown>({
      name: "outreach_watchdog",
      model: env.OPENAI_WATCHDOG_MODEL,
      instructions: reviewInstructions(),
      input: reviewInput(items),
      schema: REVIEW_SCHEMA,
      maxOutputTokens: 900,
    });
    return data;
  },
  pressStop: async (reason) => {
    const r = await stopOutreach({ by: "watchdog", reason });
    return r.ok && !r.already;
  },
  alert: async (subject, lines) => {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    await sendTelegram(`<b>${esc(subject)}</b>\n${lines.map(esc).join("\n")}`).catch(() => undefined);
    const to = env.TEAM_ALERT_EMAIL.trim();
    if (!to || !isOngageConfigured()) return;
    const from = await getSenderAccount().catch(() => null);
    if (!from) return;
    // Straight through Ongage (like the team alert): addressed to us, and the stop must not block its own alert.
    await sendEmailOngage(to, subject, `<p>${lines.map(esc).join("</p><p>")}</p>`, {}, { email: from.email, fromName: "RateUp alerts" }).catch(() => undefined);
  },
};

/** The watchdog's saved findings (the bell). Empty when nothing is saved or it can't be read. */
export async function readWatchdogFindings(): Promise<SavedFinding[]> {
  try {
    return (await realDeps.readState()).findings;
  } catch {
    return [];
  }
}
