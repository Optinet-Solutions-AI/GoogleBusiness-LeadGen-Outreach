/**
 * brain/control.ts — Pause, Resume, Cancel a Brain job, or raise its budget.
 *
 * Inputs:  job id + the action (+ "Try again" / "Send without a sample" on a lead held for its sample website, 1 Dec
 *          2026: lib/brain/samples-run.ts); brain_jobs, brain_job_leads, the job's email campaign, the Quick calls queue
 * Outputs: the job's new status; its emails paused / resumed / stopped (lib/campaigns/campaign-status.ts); on Cancel
 *          its open leads closed ("Job cancelled") and their not-yet-dialled calls removed
 * Used by: app/api/brain/jobs/[id]/control/route.ts
 *
 * Pause holds everything (emails, forms, new calls); Resume continues, but not while the budget is used up. Cancel is
 * for a job being set up, in review, running or paused: what was already sent stays in each lead's history.
 * While it SEARCHES or JUDGES (27 Nov 2026): Pause pauses its batch (the Google part finishes and is saved, nothing more
 * is checked or spent) or stops the judging (lib/brain/plan.ts reads the status; the leads judged so far are kept);
 * Resume carries on from there (the batch's run, or the judging, never paying twice for a judged lead); Cancel stops
 * the batch's search (it keeps what it found) or the judging.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { setCampaignStatus, type CampaignStatus } from "@/lib/campaigns/campaign-status";
import { BatchControlError, controlBatch } from "@/lib/pipeline/batch-control";
import { triggerBatchJob, triggerJob } from "@/lib/services/cloud-run";
import { batchJobTimeoutS } from "@/lib/batch-settings";
import { getJob, updateJob, type BrainJob } from "./jobs";
import { sendNowJob } from "./send-now-run";
import { sampleAction } from "./samples-run";
import { FORM_USD, canSpend, cleanSettings, type JobStatus } from "./rules";

const log = getLogger("brain-control");

export type ControlAction =
  | { kind: "pause" }
  | { kind: "resume"; oidcToken?: string | null }
  | { kind: "cancel" }
  | { kind: "raise_budget"; budgetUsd: number }
  | { kind: "send_now"; oidcToken?: string | null }
  /** A lead held for its sample website (1 Dec 2026): build it again / send without a sample. */
  | { kind: "sample_retry" | "sample_skip"; leadId: string; oidcToken?: string | null };

export interface ControlDeps {
  getJob: (id: string) => Promise<BrainJob | null>;
  updateJob: (id: string, patch: Partial<BrainJob>, onlyIfStatus?: JobStatus[]) => Promise<boolean>;
  setEmails: (campaignId: string, status: CampaignStatus) => Promise<void>;
  /** Close the job's approved rows that have no outcome yet; returns their lead ids. */
  closeOpenRows: (jobId: string, reason: string) => Promise<string[]>;
  /** Remove the lead's call from the queue when it hasn't been dialled yet. */
  dropCall: (leadId: string) => Promise<void>;
  /** The job's search batch (before approval): pause / cancel it (a batch already finished is left as it is). */
  pauseBatch: (batchId: string) => Promise<void>;
  cancelBatch: (batchId: string) => Promise<void>;
  batchStatus: (batchId: string) => Promise<string | null>;
  /** Carry on a paused (or pause-requested) search batch on Cloud Run. */
  resumeBatch: (batchId: string, oidcToken: string | null) => Promise<void>;
  /** Run the judging on Cloud Run (MODE=brain STEP=plan). */
  startPlan: (jobId: string, oidcToken: string | null) => Promise<void>;
  /** "Send now" (29 Nov 2026): lib/brain/send-now-run.ts. */
  sendNow: (jobId: string, oidcToken: string | null) => Promise<{ ok: true; emails: number; forms: number; calls: number } | { ok: false; message: string }>;
  /** "Try again" / "Send without a sample" (lib/brain/samples-run.ts sampleAction). */
  sample?: (jobId: string, leadId: string, action: "retry" | "skip", oidcToken: string | null) => Promise<{ ok: true; message: string } | { ok: false; message: string }>;
}

/** What to do with a lead's place in the call queue when its job no longer wants the call. Pure. */
export function callMemberAction(m: { status: string; call_attempts: number | null }): "delete" | "skip" | "keep" {
  if (m.status !== "pending" && m.status !== "called") return "keep"; // answered / done / already skipped: its record stays
  // Never dialled → no trace needed. Already tried (waiting for a retry) → skipped, so the call worker never retries it.
  return m.status === "pending" && !m.call_attempts ? "delete" : "skip";
}

/**
 * Take a lead out of the "Quick calls (AI)" queue: a call never dialled is removed, one waiting for a retry is
 * skipped (the call worker only dials pending / called members), anything already answered keeps its record.
 */
export async function dropQueuedCall(leadId: string): Promise<void> {
  const db = getDb();
  const { data } = await db.from("call_campaigns").select("id").eq("channel", "call").like("name", "Quick calls (AI)%");
  const ids = ((data ?? []) as { id: string }[]).map((x) => x.id);
  if (!ids.length) return;
  const { data: members, error } = await db.from("campaign_leads").select("campaign_id,status,call_attempts").eq("lead_id", leadId).in("campaign_id", ids);
  if (error) return void log.warn({ lead_id: leadId, err: error.message }, "brain.drop_call_failed");
  for (const m of (members ?? []) as { campaign_id: string; status: string; call_attempts: number | null }[]) {
    const action = callMemberAction(m);
    if (action === "keep") continue;
    const key = { campaign_id: m.campaign_id, lead_id: leadId };
    const q = action === "delete" ? db.from("campaign_leads").delete().match(key).eq("status", "pending") : db.from("campaign_leads").update({ status: "skipped", next_call_at: null }).match(key).in("status", ["pending", "called"]);
    const { error: e } = await q;
    if (e) log.warn({ lead_id: leadId, err: e.message }, "brain.drop_call_failed");
  }
}

/** Pause / cancel a batch; one that already finished (or was stopped) is left as it is. */
async function batchAction(batchId: string, action: "pause" | "cancel"): Promise<void> {
  try {
    await controlBatch(batchId, action);
  } catch (err) {
    if (!(err instanceof BatchControlError)) throw err;
    log.info({ batch_id: batchId, action, err: err.message }, "brain.batch_control_skipped");
  }
}

const defaultDeps: ControlDeps = {
  getJob,
  updateJob,
  pauseBatch: (batchId) => batchAction(batchId, "pause"),
  cancelBatch: (batchId) => batchAction(batchId, "cancel"),
  batchStatus: async (batchId) => {
    const { data } = await getDb().from("batches").select("status").eq("id", batchId).maybeSingle();
    return (data as { status: string } | null)?.status ?? null;
  },
  resumeBatch: async (batchId, oidcToken) => {
    const db = getDb();
    const { data } = await db.from("batches").select("status,scraper").eq("id", batchId).maybeSingle();
    const b = data as { status: string; scraper: string | null } | null;
    if (!b) throw new Error("batch not found");
    if (b.status === "running" || b.status === "queued") {
      // The pause hadn't taken hold yet: just withdraw it.
      await db.from("batches").update({ stop_requested: null }).eq("id", batchId).eq("stop_requested", "pause");
      return;
    }
    await controlBatch(batchId, "resume");
    const timeoutSeconds = batchJobTimeoutS(b.scraper ?? "");
    await triggerBatchJob(batchId, { oidcToken, ...(timeoutSeconds ? { timeoutSeconds } : {}) });
    // Like POST /api/batches/:id/run: running at once (the queue runner never claims it twice), with a heartbeat.
    await db.from("batches").update({ status: "running", runner: "cloud-run", heartbeat_at: new Date().toISOString() }).eq("id", batchId).eq("status", "queued");
  },
  startPlan: async (jobId, oidcToken) => {
    await triggerJob({ MODE: "brain", STEP: "plan", JOB_ID: jobId }, { oidcToken, timeoutSeconds: 1800 });
  },
  sendNow: (jobId, oidcToken) => sendNowJob(jobId, { oidcToken }),
  sample: (jobId, leadId, action, oidcToken) => sampleAction(jobId, leadId, action, { oidcToken }),
  setEmails: async (campaignId, status) => {
    await setCampaignStatus(campaignId, status);
  },
  closeOpenRows: async (jobId, reason) => {
    const { data, error } = await getDb()
      .from("brain_job_leads")
      .update({ outcome: "stopped", outcome_reason: reason, updated_at: new Date().toISOString() })
      .eq("job_id", jobId)
      .eq("approved", true)
      .is("outcome", null)
      .select("lead_id");
    if (error) throw new Error(error.message);
    return ((data ?? []) as { lead_id: string }[]).map((r) => r.lead_id);
  },
  dropCall: dropQueuedCall,
};

const CANCELLABLE: JobStatus[] = ["asking", "searching", "planning", "review", "running", "paused"];
const PAUSABLE: JobStatus[] = ["running", "searching", "planning"];

const PAUSE_NOTICE: Partial<Record<JobStatus, string>> = {
  running: "Paused by you.",
  searching: "Paused by you during the search. The search finishes and is saved; nothing more is checked or spent until you press Resume.",
  planning: "Paused by you while judging. The leads judged so far are kept; Resume carries on with the rest.",
};

/** Paused before Approve (during the search or the judging): nothing was sent, no email campaign exists. */
const pausedBeforeApproval = (job: BrainJob) => job.status === "paused" && !job.approved_at && !job.email_campaign_id;

export async function controlJob(
  jobId: string,
  action: ControlAction,
  deps: ControlDeps = defaultDeps,
): Promise<{ ok: true; job: BrainJob; sent?: { emails: number; forms: number; calls: number }; message?: string } | { ok: false; message: string }> {
  const job = await deps.getJob(jobId);
  if (!job) return { ok: false, message: "Job not found." };
  const done = (patch: Partial<BrainJob>) => ({ ok: true as const, job: { ...job, ...patch } });

  if (action.kind === "sample_retry" || action.kind === "sample_skip") {
    if (!deps.sample) return { ok: false, message: "Sample websites aren't available here." };
    const r = await deps.sample(jobId, action.leadId, action.kind === "sample_retry" ? "retry" : "skip", action.oidcToken ?? null);
    return r.ok ? { ok: true, job, message: r.message } : r;
  }

  if (action.kind === "send_now") {
    if (job.status !== "running") return { ok: false, message: "Only a running job can send now." };
    const r = await deps.sendNow(jobId, action.oidcToken ?? null);
    return r.ok ? { ok: true, job, sent: { emails: r.emails, forms: r.forms, calls: r.calls } } : r;
  }

  if (action.kind === "pause") {
    const patch = { status: "paused" as const, notice: PAUSE_NOTICE[job.status] ?? "Paused by you." };
    if (!(await deps.updateJob(jobId, patch, PAUSABLE))) return { ok: false, message: "Only a job that is searching, judging or running can be paused." };
    if (job.status === "searching" && job.batch_id) await deps.pauseBatch(job.batch_id);
    if (job.email_campaign_id) await deps.setEmails(job.email_campaign_id, "paused");
    return done(patch);
  }

  if (action.kind === "resume" && pausedBeforeApproval(job)) {
    // Carry on where it was paused: the search (its batch), or the judging once the search is done.
    const batch = job.batch_id ? await deps.batchStatus(job.batch_id) : null;
    const oidc = action.oidcToken ?? null;
    if (batch === "paused" || batch === "running" || batch === "queued") {
      const patch = { status: "searching" as const, notice: null };
      if (!(await deps.updateJob(jobId, patch, ["paused"]))) return { ok: false, message: "Only a paused job can be resumed." };
      await deps.resumeBatch(job.batch_id!, oidc);
      return done(patch);
    }
    if (batch === "done") {
      const patch = { status: "planning" as const, notice: null };
      if (!(await deps.updateJob(jobId, patch, ["paused"]))) return { ok: false, message: "Only a paused job can be resumed." };
      await deps.startPlan(jobId, oidc);
      return done(patch);
    }
    return { ok: false, message: `The search was stopped (its batch is ${batch ?? "gone"}). Give me the job again, or cancel this one.` };
  }

  if (action.kind === "resume") {
    if (job.status !== "paused") return { ok: false, message: "Only a paused job can be resumed." };
    if (!canSpend(job.spent_usd, FORM_USD, job.settings.budgetUsd)) {
      return { ok: false, message: `The budget is used up ($${job.spent_usd.toFixed(2)} of $${job.settings.budgetUsd.toFixed(2)}). Raise the budget first.` };
    }
    const patch = { status: "running" as const, notice: null };
    if (!(await deps.updateJob(jobId, patch, ["paused"]))) return { ok: false, message: "Only a paused job can be resumed." };
    if (job.email_campaign_id) await deps.setEmails(job.email_campaign_id, "active");
    return done(patch);
  }

  if (action.kind === "raise_budget") {
    if (job.status === "done" || job.status === "cancelled" || job.status === "failed") return { ok: false, message: "This job is finished." };
    const budgetUsd = cleanSettings({ ...job.settings, budgetUsd: action.budgetUsd }).budgetUsd;
    if (budgetUsd <= job.spent_usd) return { ok: false, message: `The budget must be above what was already spent ($${job.spent_usd.toFixed(2)}).` };
    const patch = { settings: { ...job.settings, budgetUsd }, ...(job.notice?.startsWith("Budget reached") ? { notice: null } : {}) };
    await deps.updateJob(jobId, patch);
    return done(patch);
  }

  // cancel
  // A list job cancelled before Start: its rows (other businesses' details) are cleared too. Only a list job names
  // that column, so cancelling still works where migration 081 isn't applied (review I1).
  const patch = {
    status: "cancelled" as const,
    notice: "Cancelled by you. What was already sent stays in each lead's history.",
    ...(job.intent === "work_list" ? { import_rows: null } : {}),
  };
  if (!(await deps.updateJob(jobId, patch, CANCELLABLE))) {
    return {
      ok: false,
      message: "This job is already finished.",
    };
  }
  // A search in progress is stopped (the batch keeps what it found, nothing is contacted); a judging stops by itself.
  if (job.status === "searching" && job.batch_id) await deps.cancelBatch(job.batch_id);
  if (pausedBeforeApproval(job) && job.batch_id && (await deps.batchStatus(job.batch_id)) === "paused") await deps.cancelBatch(job.batch_id);
  if (job.email_campaign_id) await deps.setEmails(job.email_campaign_id, "done");
  const closed = await deps.closeOpenRows(jobId, "Job cancelled");
  for (const leadId of closed) await deps.dropCall(leadId);
  log.info({ job_id: jobId, was: job.status, closed: closed.length }, "brain.job_cancelled");
  return done(patch);
}
