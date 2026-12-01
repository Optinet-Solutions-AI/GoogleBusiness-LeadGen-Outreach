/**
 * contact-form/runs.ts — "Contact form" attempts on a lead: start a look / a send (with the safety gates), and the
 * two Cloud Run steps that do them and record what happened.
 *
 * Inputs:  lead id / run id; the lead row, contact_form_runs (migration 065), the chosen mailbox, the kill switch,
 *          suppression; OPENAI_FORM_MODEL, OPENAI_FORM_USD_PER_MTOK_IN / _OUT
 * Outputs: contact_form_runs rows (status, screenshots in Storage `lead-screenshots/contact-forms/…`, fields, cost);
 *          on a send: outreach_events contact_form_sent / _blocked / _failed, lead stage → outreached when earlier
 * Used by: app/api/leads/[id]/contact-form/route.ts (startLook, startSend, latestRun),
 *          scripts/cloud-run-job.ts MODE=contact-form (runLookStep, runSendStep)
 *
 * Starting never triggers the worker (the route does). Only the lead's newest attempt can be sent, and the
 * ready → sending switch is one conditional update, so two clicks / two tabs can't both send. The worker takes the
 * send with its own conditional update (worker_started_at), so a duplicate worker stops; it never presses Send later
 * than 8 minutes after the click (the dashboard says "check their page" at 10). A send that dies after it started
 * is "unknown", never "failed".
 */
import { outreachPaused, outreachStopped } from "@/lib/outreach-stop";
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { isSuppressed } from "@/lib/suppression";
import { getSenderAccount } from "@/lib/services/email-sender";
import { EARLY_STAGES } from "@/lib/email/send-simple";
import { TEST_FORM_TEXT, TEST_MODE_TEXT, getTestMode, testFormUrl, type TestMode } from "@/lib/test-mode";
import { env } from "@/lib/config";
import { CANCELLED_BEFORE_SEND, fillAndSubmit, formUsd, lookForm, type LookResult, type SendInput, type SendResult } from "@/lib/services/contact-form-browser";
import {
  STATUS_TEXT,
  canReuseLook,
  effectiveStatus,
  isActive,
  leadHost,
  ownContactUrl,
  senderName,
  type FormRun,
  type RunStatus,
} from "./rules";

const log = getLogger("contact-form-runs");
const BUCKET = "lead-screenshots";
const TABLE = "contact_form_runs";
export const DEFAULT_FORM_MODEL = "gpt-6.1-sol";
/** After Send is pressed, the worker must press their Send button within this, or not at all. */
export const SEND_START_LIMIT_MS = 8 * 60_000;

export interface FormLead {
  id: string;
  business_name: string;
  website_url: string | null;
  contact_page_url: string | null;
  stage: string | null;
  inbox_status: string | null;
  lifecycle_stage: string | null;
  phone: string | null;
  address: string | null;
  country_code: string | null;
}

export type StartRefusal = "no_table" | "no_lead" | "no_website" | "suppressed" | "paused" | "busy" | "not_ready" | "no_mailbox" | "empty" | "test_mode" | "test_page";

export const START_TEXT: Record<StartRefusal, string> = {
  no_table: "Run database update 065 first (contact form history isn't set up yet).",
  no_lead: "Lead not found.",
  no_website: "This lead has no website or contact page to send a form on.",
  suppressed: "This lead unsubscribed or is on the do-not-contact list, so it can't be contacted.",
  paused: "Sending is paused right now (the pause switch is on).",
  busy: "A contact form attempt is already running for this lead. Wait for it to finish.",
  not_ready: "This form isn't ready to send — it may already be sending. Refresh.",
  no_mailbox: "That mailbox isn't connected. Pick another one.",
  empty: "Write a message first.",
  test_mode: TEST_MODE_TEXT,
  test_page: TEST_FORM_TEXT,
};

/** Where a contact form is looked at and sent. */
export type FormTarget = { siteUrl: string | null; contactUrl: string | null; host: string };

/**
 * The page a form run uses (Test mode redirect, 28 Nov 2026). Live, or their own host on the test list → their own
 * page; Test mode otherwise → the RateUp test contact page on the app's address. The real lead's gate runs first: no
 * website or contact page of their own → "no_site" (as live). Test mode without the app's address → "no_test_page"
 * (never their real page). Pure.
 */
export function formTarget(lead: FormLead, m: TestMode, baseUrl: string): FormTarget | "no_site" | "no_test_page" {
  const host = leadHost(lead);
  if (!host) return "no_site";
  if (!m.on || m.hosts.map((h) => h.toLowerCase().replace(/^www\./, "")).includes(host)) return { siteUrl: lead.website_url, contactUrl: ownContactUrl(lead), host };
  const page = testFormUrl(baseUrl);
  if (!page) return "no_test_page";
  const testHost = new URL(page).hostname.toLowerCase().replace(/^www\./, "");
  return { siteUrl: page.replace(/\/test-form$/, ""), contactUrl: page, host: testHost };
}

const hostOfUrl = (url: string | null | undefined): string | null => {
  try {
    return url ? new URL(url).hostname.toLowerCase().replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};

type Refused = { ok: false; reason: StartRefusal; message: string };
const refuse = (reason: StartRefusal): Refused => ({ ok: false, reason, message: START_TEXT[reason] });

export interface RunsDeps {
  now: () => number;
  /** The emergency stop or the env kill switch. */
  paused: () => boolean | Promise<boolean>;
  /** The emergency stop alone, asked again right before the Send click. */
  stopped?: () => Promise<boolean>;
  loadLead: (id: string) => Promise<FormLead | null>;
  suppressed: (lead: FormLead) => Promise<boolean>;
  account: (senderEmail?: string) => Promise<{ email: string; fromName: string | null } | null>;
  latest: (leadId: string) => Promise<FormRun | null | "no_table">;
  getRun: (runId: string) => Promise<FormRun | null>;
  insertRun: (row: Partial<FormRun> & { lead_id: string }) => Promise<FormRun | "no_table">;
  updateRun: (id: string, patch: Partial<FormRun>) => Promise<void>;
  /** ready → sending in ONE conditional update; null when the run wasn't ready (already sending / sent). */
  claimSend: (runId: string, leadId: string, patch: Partial<FormRun>) => Promise<FormRun | null>;
  /** The worker takes a sending run: true for exactly one worker (worker_started_at was empty). */
  claimWorker: (runId: string) => Promise<boolean>;
  /** Worker didn't start: sending → ready, only if no worker has taken it. */
  releaseSend: (runId: string, at: string) => Promise<void>;
  /** Operator's Cancel: looking / sending -> cancelled in ONE conditional update; false when it was no longer active. */
  cancel: (runId: string, reason: string, at: string) => Promise<boolean>;
  /** The page this lead's form uses (formTarget with the live Test mode setting and PUBLIC_BASE_URL). */
  target: (lead: FormLead) => Promise<FormTarget | "no_site" | "no_test_page">;
  look: (input: { siteUrl: string | null; contactUrl: string | null; host: string }) => Promise<LookResult>;
  send: (input: SendInput) => Promise<SendResult>;
  upload: (path: string, png: Buffer) => Promise<string | null>;
  insertEvent: (row: { lead_id: string; kind: string; meta: Record<string, unknown> }) => Promise<void>;
  updateLead: (id: string, patch: Record<string, unknown>) => Promise<void>;
  model: () => string;
  prices: () => { inPerMTok: number; outPerMTok: number };
}

/* ---------------------------------------------------------------- read ----------------------------------------- */

export type RunView = FormRun & { effective: RunStatus; text: string };

export async function latestRun(leadId: string, deps: RunsDeps = defaultDeps): Promise<RunView | null | "no_table"> {
  const r = await deps.latest(leadId);
  if (!r || r === "no_table") return r;
  const effective = effectiveStatus(r, deps.now());
  // A ready look normally has no reason; "Not sent: …" = Send email's look-then-send stopped before sending.
  const showReason = !!r.reason && (effective !== "ready" || r.reason.startsWith("Not sent:"));
  return { ...r, effective, text: showReason ? `${STATUS_TEXT[effective]} ${r.reason}` : STATUS_TEXT[effective] };
}

/* ---------------------------------------------------------------- start ---------------------------------------- */

export async function startLook(
  leadId: string,
  opts: { force?: boolean; source?: "auto" | "brain" },
  deps: RunsDeps = defaultDeps,
): Promise<{ ok: true; run: FormRun; reused: boolean } | Refused> {
  const lead = await deps.loadLead(leadId);
  if (!lead) return refuse("no_lead");
  if (!leadHost(lead)) return refuse("no_website");
  if (await deps.suppressed(lead)) return refuse("suppressed");
  const target = await deps.target(lead);
  if (target === "no_site") return refuse("no_website");
  if (target === "no_test_page") return refuse("test_page");
  const prev = await deps.latest(leadId);
  if (prev === "no_table") return refuse("no_table");
  const now = deps.now();
  if (prev && isActive(prev, now)) return refuse("busy");
  // A look on another page (their real page vs the Test mode page) is never reused.
  if (prev && !opts.force && canReuseLook(prev, now) && hostOfUrl(prev.contact_url) === target.host) return { ok: true, run: prev, reused: true };
  const run = await deps.insertRun({ lead_id: leadId, status: "looking", ...(opts.source ? { source: opts.source } : {}) });
  if (run === "no_table") return refuse("no_table");
  return { ok: true, run, reused: false };
}

export async function startSend(
  leadId: string,
  input: { runId: string; senderEmail?: string; subject: string; message: string; offerKey?: string },
  deps: RunsDeps = defaultDeps,
): Promise<{ ok: true; run: FormRun } | Refused> {
  if (await deps.paused()) return refuse("paused");
  const lead = await deps.loadLead(leadId);
  if (!lead) return refuse("no_lead");
  // Test mode: the form goes to the test page (refused without the app's address, never their real page).
  const target = await deps.target(lead);
  if (target === "no_site") return refuse("no_website");
  if (target === "no_test_page") return refuse("test_page");
  if (await deps.suppressed(lead)) return refuse("suppressed");
  if (!input.message.trim()) return refuse("empty");
  const account = await deps.account(input.senderEmail);
  if (!account) return refuse("no_mailbox");
  // Only the newest attempt: another tab's "Look again" makes an older ready attempt unsendable.
  const newest = await deps.latest(leadId);
  if (newest === "no_table") return refuse("no_table");
  if (!newest || newest.id !== input.runId) return refuse("not_ready");
  const run = await deps.claimSend(input.runId, leadId, {
    status: "sending",
    sender_email: account.email,
    sender_name: senderName(account.fromName, account.email),
    subject: input.subject.trim(),
    message: input.message.trim(),
    offer_key: input.offerKey ?? null,
    reason: null,
    updated_at: new Date(deps.now()).toISOString(),
  });
  if (!run) return refuse("not_ready");
  return { ok: true, run };
}

/**
 * Send email → "Contact page" / "Both" (Meny, 25 Nov 2026): a fresh look that carries the message, so the worker can
 * look at their form and send it once in the same run (runLookThenSendStep). Same gates as a hand-started send.
 */
export async function startLookThenSend(
  leadId: string,
  input: { senderEmail?: string; subject: string; message: string; offerKey?: string },
  deps: RunsDeps = defaultDeps,
): Promise<{ ok: true; run: FormRun } | Refused> {
  if (await deps.paused()) return refuse("paused");
  if (!input.message.trim()) return refuse("empty");
  // Test mode without the app's address: refused before the look (never their real page).
  const lead = await deps.loadLead(leadId);
  const target = lead ? await deps.target(lead) : null;
  if (target === "no_test_page") return refuse("test_page");
  // No mailbox = the send would be refused after the paid look: say so now.
  if (!(await deps.account(input.senderEmail))) return refuse("no_mailbox");
  const s = await startLook(leadId, { force: true }, deps);
  if (!s.ok) return s;
  const patch = {
    subject: input.subject.trim(),
    message: input.message.trim(),
    offer_key: input.offerKey ?? null,
    sender_email: input.senderEmail ?? null,
    updated_at: new Date(deps.now()).toISOString(),
  };
  await deps.updateRun(s.run.id, patch);
  return { ok: true, run: { ...s.run, ...patch } };
}

/** Worker: look at their form; when it can be filled, send the saved message once. Otherwise the look's result stands. */
export async function runLookThenSendStep(runId: string, deps: RunsDeps = defaultDeps): Promise<void> {
  await runLookStep(runId, deps);
  const run = await deps.getRun(runId);
  if (!run || run.status !== "ready") return; // no form / CAPTCHA / failed: the Contact page window shows why
  const s = await startSend(
    run.lead_id,
    { runId, senderEmail: run.sender_email ?? undefined, subject: run.subject ?? "", message: run.message ?? "", offerKey: run.offer_key ?? undefined },
    deps,
  );
  if (!s.ok) {
    // e.g. the kill switch came on meanwhile: the look stays ready (send it from the window later) with the reason.
    await deps.updateRun(runId, { reason: `Not sent: ${s.message}`, updated_at: new Date(deps.now()).toISOString() });
    return;
  }
  await runSendStep(runId, deps);
}

/** The worker didn't start: a send goes back to ready (nothing was sent, so it may be retried); a look failed. */
export async function markStartFailed(runId: string, step: "look" | "send", deps: RunsDeps = defaultDeps): Promise<void> {
  const updated_at = new Date(deps.now()).toISOString();
  if (step === "send") await deps.releaseSend(runId, updated_at);
  else await deps.updateRun(runId, { status: "failed", reason: "Couldn't start the worker. Try again.", updated_at });
}

/**
 * CAPTCHA hand-off (24 Nov 2026): the form is protected, so AI never sends it; the operator pasted the message, ticked
 * the box and sent it themselves. Recorded like a sent form (timeline + stage "outreached", never backwards). Only the
 * newest attempt, and only one that was blocked.
 */
export async function markSentByHand(
  leadId: string,
  input: { runId: string; subject: string; message: string; offerKey?: string },
  deps: RunsDeps = defaultDeps,
): Promise<{ ok: true } | { ok: false; reason: "not_blocked" | "no_lead" | "no_table"; message: string }> {
  const lead = await deps.loadLead(leadId);
  if (!lead) return { ok: false, reason: "no_lead", message: START_TEXT.no_lead };
  const newest = await deps.latest(leadId);
  if (newest === "no_table") return { ok: false, reason: "no_table", message: START_TEXT.no_table };
  if (!newest || newest.id !== input.runId || newest.status !== "blocked") {
    return { ok: false, reason: "not_blocked", message: "This only works for a protected form (CAPTCHA) on the newest attempt. Reload the window." };
  }
  const at = new Date(deps.now()).toISOString();
  await deps.updateRun(newest.id, {
    status: "sent",
    subject: input.subject.trim(),
    message: input.message.trim(),
    offer_key: input.offerKey ?? newest.offer_key,
    reason: "Sent by hand (the form has a CAPTCHA).",
    sent_at: at,
    updated_at: at,
  });
  await deps.insertEvent({
    lead_id: lead.id,
    kind: "contact_form_sent",
    meta: { run_id: newest.id, contact_url: newest.contact_url, subject: input.subject.trim(), offer_key: input.offerKey ?? null, by_hand: true, sent: true },
  });
  const patch: Record<string, unknown> = {};
  if (lead.stage && EARLY_STAGES.has(lead.stage)) patch.stage = "outreached";
  if (!lead.inbox_status || lead.inbox_status === "none") patch.inbox_status = "open";
  if (Object.keys(patch).length) await deps.updateLead(lead.id, patch);
  log.info({ run_id: newest.id, lead_id: lead.id }, "contact_form.sent_by_hand");
  return { ok: true };
}

/**
 * Cancel (operator, 26 Nov 2026): stop the lead's contact form attempt that is in progress. A look just stops. A send
 * stops only if AI hasn't pressed Send yet (the worker asks right before its one click); a message that already went
 * out is still recorded as sent, because that is what happened.
 */
export async function cancelRun(
  leadId: string,
  deps: RunsDeps = defaultDeps,
): Promise<{ ok: true; wasSending: boolean; message: string } | { ok: false; message: string }> {
  const newest = await deps.latest(leadId);
  if (newest === "no_table") return { ok: false, message: START_TEXT.no_table };
  if (!newest || !isActive(newest, deps.now())) return { ok: false, message: "Nothing is in progress for this lead's contact form." };
  const wasSending = newest.status === "sending";
  const reason = wasSending ? CANCELLED_BEFORE_SEND : "Nothing was sent.";
  if (!(await deps.cancel(newest.id, reason, new Date(deps.now()).toISOString()))) {
    return { ok: false, message: "It finished just now, so there was nothing left to cancel. The result is shown." };
  }
  log.info({ run_id: newest.id, lead_id: leadId, was: newest.status }, "contact_form.cancelled");
  return {
    ok: true,
    wasSending,
    message: wasSending
      ? "Cancel asked. AI stops before it presses Send. If it had already pressed Send, the message is out and the result shows here in a minute."
      : "Cancelled. Nothing was sent.",
  };
}

/* ---------------------------------------------------------------- job steps ------------------------------------ */

const shotPath = (run: FormRun, kind: "form" | "filled" | "result") => `contact-forms/${run.lead_id}/${run.id}-${kind}.png`;

export async function runLookStep(runId: string, deps: RunsDeps = defaultDeps): Promise<void> {
  const run = await deps.getRun(runId);
  if (!run || run.status !== "looking") return;
  const stamp = () => new Date(deps.now()).toISOString();
  try {
    const lead = await deps.loadLead(run.lead_id);
    const target = lead ? await deps.target(lead) : "no_site";
    if (target === "no_site" || target === "no_test_page") {
      await deps.updateRun(run.id, { status: "no_form", reason: target === "no_site" ? START_TEXT.no_website : TEST_FORM_TEXT, updated_at: stamp() });
      return;
    }
    const r = await deps.look({ siteUrl: target.siteUrl, contactUrl: target.contactUrl, host: target.host });
    // Cancelled while we were looking: leave it cancelled (write nothing over it).
    if ((await deps.getRun(run.id))?.status !== "looking") return;
    const shot = r.shot ? await deps.upload(shotPath(run, "form"), r.shot) : null;
    await deps.updateRun(run.id, { status: r.status, contact_url: r.contactUrl, form_shot_url: shot, reason: r.reason, updated_at: stamp() });
    log.info({ run_id: run.id, lead_id: run.lead_id, status: r.status }, "contact_form.look_done");
  } catch (e) {
    log.warn({ run_id: run.id, err: String(e).slice(0, 200) }, "contact_form.look_failed");
    await deps.updateRun(run.id, { status: "failed", reason: "Couldn't open their page.", updated_at: stamp() });
  }
}

export async function runSendStep(runId: string, deps: RunsDeps = defaultDeps): Promise<void> {
  const run = await deps.getRun(runId);
  if (!run || run.status !== "sending") return;
  const stamp = () => new Date(deps.now()).toISOString();
  if (!(await deps.claimWorker(run.id))) {
    log.warn({ run_id: run.id }, "contact_form.duplicate_worker");
    return;
  }
  const claimedAt = Date.parse(run.updated_at);
  if (deps.now() - claimedAt > SEND_START_LIMIT_MS) {
    await deps.updateRun(run.id, { status: "failed", reason: "The worker started too late, so it didn't send. Nothing was sent; try again.", updated_at: stamp() });
    return;
  }
  let lead: FormLead | null = null;
  try {
    lead = await deps.loadLead(run.lead_id);
    const target = lead ? await deps.target(lead) : "no_site";
    const host = typeof target === "string" ? null : target.host;
    if (!lead || !run.contact_url || !run.sender_email || !run.message || target === "no_site") {
      await deps.updateRun(run.id, { status: "failed", reason: "Details were missing, so nothing was sent.", updated_at: stamp() });
      return;
    }
    // Checked again right before filling: the page the look found must be on today's target (Test mode: the test
    // page; a look done on their real page before Test mode is never sent).
    if (!host || hostOfUrl(run.contact_url) !== host) {
      await deps.updateRun(run.id, {
        status: "blocked",
        reason: target === "no_test_page" ? TEST_FORM_TEXT : "Test mode changed since the look, so nothing was sent. Look again.",
        updated_at: stamp(),
      });
      return;
    }
    const r = await deps.send({
      contactUrl: run.contact_url,
      host,
      businessName: lead.business_name,
      senderName: run.sender_name ?? senderName(null, run.sender_email),
      senderEmail: run.sender_email,
      subject: run.subject ?? "",
      message: run.message,
      model: deps.model(),
      deadline: claimedAt + SEND_START_LIMIT_MS,
      // Cancel pressed = the run is no longer "sending" (asked before the paid steps and right before the click).
      // The emergency stop counts as a cancel: pressed while the form is being filled, the click never happens.
      cancelled: async () => (await deps.getRun(run.id))?.status !== "sending" || ((await deps.stopped?.()) ?? false),
    });
    const filled = r.filledShot ? await deps.upload(shotPath(run, "filled"), r.filledShot) : null;
    const result = r.resultShot ? await deps.upload(shotPath(run, "result"), r.resultShot) : null;
    const usd = formUsd(r.usage, deps.prices());
    if (r.outcome === "cancelled") {
      // The operator's Cancel already set the status: keep it, add what the attempt cost and what was filled. Stopped
      // by the emergency stop instead: the run is still "sending", so close it as cancelled (nothing was sent).
      const byStop = (await deps.getRun(run.id))?.status === "sending";
      await deps.updateRun(run.id, {
        fields: r.fields, filled_shot_url: filled, usd, updated_at: stamp(),
        ...(byStop ? { status: "cancelled" as RunStatus, reason: "Stopped by the emergency stop before Send was pressed. Nothing was sent." } : {}),
      });
      log.info({ run_id: run.id, lead_id: lead.id, usd }, "contact_form.send_cancelled");
      return;
    }
    const status: RunStatus = r.outcome;
    const meta = {
      run_id: run.id, contact_url: run.contact_url, via: run.sender_email, offer_key: run.offer_key, subject: run.subject,
      reason: r.reason, fields: r.fields, filled_shot_url: filled, result_shot_url: result, screenshot_url: result ?? filled, usd,
    };
    if (status === "sent") {
      await deps.insertEvent({ lead_id: lead.id, kind: "contact_form_sent", meta: { ...meta, sent: true } });
      const patch: Record<string, unknown> = {};
      if (lead.stage && EARLY_STAGES.has(lead.stage)) patch.stage = "outreached";
      if (!lead.inbox_status || lead.inbox_status === "none") patch.inbox_status = "open";
      if (Object.keys(patch).length) await deps.updateLead(lead.id, patch);
    } else if (status === "blocked" || status === "no_form") {
      await deps.insertEvent({ lead_id: lead.id, kind: "contact_form_blocked", meta: { ...meta, sent: false } });
    } else if (status === "failed") {
      await deps.insertEvent({ lead_id: lead.id, kind: "contact_form_failed", meta: { ...meta, sent: false } });
    }
    await deps.updateRun(run.id, {
      status, reason: r.reason, fields: r.fields, filled_shot_url: filled, result_shot_url: result, usd,
      sent_at: status === "sent" ? stamp() : null, updated_at: stamp(),
    });
    log.info({ run_id: run.id, lead_id: lead.id, status, usd }, "contact_form.send_done");
  } catch (e) {
    // The browser step may already have clicked send: never "failed" (a retry could send twice).
    log.warn({ run_id: run.id, err: String(e).slice(0, 200) }, "contact_form.send_crashed");
    await deps.updateRun(run.id, { status: "unknown", reason: "Something went wrong while sending.", updated_at: stamp() });
  }
}

/* ---------------------------------------------------------------- real deps ------------------------------------ */

function isMissingTable(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || (/contact_form_runs/.test(err.message ?? "") && /does not exist|could not find/i.test(err.message ?? ""));
}

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const LEAD_COLS = "id,business_name,website_url,contact_page_url,stage,inbox_status,lifecycle_stage,phone,address,country_code";

const defaultDeps: RunsDeps = {
  now: () => Date.now(),
  paused: () => outreachPaused(),
  stopped: () => outreachStopped(),
  loadLead: async (id) => {
    const { data } = await getDb().from("leads").select(LEAD_COLS).eq("id", id).maybeSingle();
    return (data as FormLead | null) ?? null;
  },
  suppressed: (lead) => isSuppressed(lead, "email"),
  account: async (senderEmail) => {
    const a = await getSenderAccount(senderEmail).catch(() => null);
    return a ? { email: a.email, fromName: a.fromName ?? null } : null;
  },
  latest: async (leadId) => {
    const { data, error } = await getDb().from(TABLE).select("*").eq("lead_id", leadId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) {
      if (isMissingTable(error)) return "no_table";
      throw new Error(error.message);
    }
    return (data as FormRun | null) ?? null;
  },
  getRun: async (runId) => {
    const { data } = await getDb().from(TABLE).select("*").eq("id", runId).maybeSingle();
    return (data as FormRun | null) ?? null;
  },
  insertRun: async (row) => {
    const { data, error } = await getDb().from(TABLE).insert(row).select("*").single();
    if (error) {
      if (isMissingTable(error)) return "no_table";
      throw new Error(error.message);
    }
    return data as FormRun;
  },
  updateRun: async (id, patch) => {
    const { error } = await getDb().from(TABLE).update(patch).eq("id", id);
    if (error) log.warn({ run_id: id, err: error.message }, "contact_form.update_failed");
  },
  claimSend: async (runId, leadId, patch) => {
    const { data, error } = await getDb()
      .from(TABLE)
      .update(patch)
      .eq("id", runId)
      .eq("lead_id", leadId)
      .eq("status", "ready")
      .select("*");
    if (error) throw new Error(error.message);
    return ((data as FormRun[] | null) ?? [])[0] ?? null;
  },
  claimWorker: async (runId) => {
    const { data, error } = await getDb()
      .from(TABLE)
      .update({ worker_started_at: new Date().toISOString() })
      .eq("id", runId)
      .eq("status", "sending")
      .is("worker_started_at", null)
      .select("id");
    if (error) throw new Error(error.message);
    return ((data as unknown[] | null) ?? []).length === 1;
  },
  releaseSend: async (runId, at) => {
    const { error } = await getDb()
      .from(TABLE)
      .update({ status: "ready", reason: null, updated_at: at })
      .eq("id", runId)
      .eq("status", "sending")
      .is("worker_started_at", null);
    if (error) log.warn({ run_id: runId, err: error.message }, "contact_form.release_failed");
  },
  target: async (lead) => formTarget(lead, await getTestMode(), env.PUBLIC_BASE_URL),
  cancel: async (runId, reason, at) => {
    const set = (status: RunStatus) =>
      getDb().from(TABLE).update({ status, reason, updated_at: at }).eq("id", runId).in("status", ["looking", "sending"]).select("id");
    let { data, error } = await set("cancelled");
    // Before migration 073 the status list has no "cancelled": record it as not sent, with the same reason.
    if (error && /check constraint/i.test(error.message)) ({ data, error } = await set("failed"));
    if (error) throw new Error(error.message);
    return ((data as unknown[] | null) ?? []).length === 1;
  },
  look: lookForm,
  send: fillAndSubmit,
  upload: async (path, png) => {
    const db = getDb();
    const { error } = await db.storage.from(BUCKET).upload(path, png, { contentType: "image/png", upsert: true });
    if (error) {
      log.warn({ path, err: error.message }, "contact_form.upload_failed");
      return null;
    }
    return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  },
  insertEvent: async (row) => {
    const { error } = await getDb().from("outreach_events").insert(row);
    if (error) log.warn({ lead_id: row.lead_id, err: error.message }, "contact_form.event_failed");
  },
  updateLead: async (id, patch) => {
    const { error } = await getDb().from("leads").update(patch).eq("id", id);
    if (error) log.warn({ lead_id: id, err: error.message }, "contact_form.lead_update_failed");
  },
  model: () => process.env.OPENAI_FORM_MODEL || DEFAULT_FORM_MODEL,
  // GPT-6.1 Sol list price (Nov 2026): $2 in / $10 out per million tokens.
  prices: () => ({ inPerMTok: num(process.env.OPENAI_FORM_USD_PER_MTOK_IN, 2), outPerMTok: num(process.env.OPENAI_FORM_USD_PER_MTOK_OUT, 10) }),
};
