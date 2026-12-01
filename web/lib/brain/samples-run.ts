/**
 * brain/samples-run.ts — builds the sample websites of Autopilot's approved leads, then lets each lead's first email /
 * contact form go WITH the link; a failed build holds the lead for the operator (1 Dec 2026).
 *
 * Inputs:  a running job and its approved rows with a sample_state (migration 084); the lead build
 *          (lib/pipeline/build-lead.ts: stages 2 → 4b, Gemini free tier + Cloudflare Pages, so no spend is recorded);
 *          the job's email campaign (lib/campaigns/batch-email-plan.ts addToBatchEmail, or startBatchEmail for the
 *          job's first one); the batch's sending window
 * Outputs: brain_job_leads.sample_state waiting → building → built (then released: first_touch_at / call_due_at set,
 *          the lead in the job's email campaign) or failed (sample_note = why; the lead is held, nothing sent);
 *          sampleAction (the operator's "Try again" / "Send without a sample"); runJobSamples (Cloud Run MODE=brain
 *          STEP=samples, started at Approve and by "Try again"); samplesReady (is 084 applied?)
 * Used by: lib/brain/{approve,runner,control}.ts, scripts/cloud-run-job.ts
 *
 * Builds need the worker (Chromium, the filesystem, minutes each): they run only on Cloud Run, never in a Vercel route.
 * Each build is claimed first (waiting → building is one conditional update), so the tick and the STEP=samples run can't
 * build one lead twice; each release is claimed the same way (on sample_at). Rules: lib/brain/samples.ts (pure).
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { isMissingColumn } from "@/lib/db-errors";
import { campaignTimezone } from "@/lib/call-hours";
import type { SendWindow } from "@/lib/campaigns/send-window";
import { BatchEmailError, addToBatchEmail, startBatchEmail } from "@/lib/campaigns/batch-email-plan";
import type { ServiceKey } from "@/lib/email/service-templates";
import { buildLead } from "@/lib/pipeline/build-lead";
import { triggerJob } from "@/lib/services/cloud-run";
import { rowOwnEmail } from "./compose-load";
import { getJob, updateJob, type BrainJob } from "./jobs";
import { scheduleTouches } from "./schedule";
import { awaitingRelease, buildFailText, buildStale, type SampleState } from "./samples";
import type { Channel } from "./rules";

const log = getLogger("brain-samples");

/** Sample builds per automation tick, over all jobs (each takes a minute or more). */
export const SAMPLES_PER_TICK = 2;
/** Most builds in one STEP=samples run (the run's own time limit stops it earlier when builds are slow). */
export const SAMPLES_PER_RUN = 40;
/** One build longer than this is given up (the lead is held as failed; Try again builds it afresh). */
const BUILD_TIMEOUT_MS = 10 * 60_000;

export interface SampleRow {
  job_id: string;
  lead_id: string;
  offer: string | null;
  channels: Channel[];
  approved: boolean;
  first_touch_at: string | null;
  call_due_at: string | null;
  form_state: string | null;
  call_state: string | null;
  outcome: string | null;
  sample_state?: string | null;
  sample_at?: string | null;
}

export interface SampleDeps {
  now: () => number;
  /** One update of the row; with `onlyIf`, conditional (the claim): false when the row was no longer like that. */
  setRow: (jobId: string, leadId: string, patch: Record<string, unknown>, onlyIf?: { sample_state: string; sample_at?: string | null; unreleased?: boolean }) => Promise<boolean>;
  build: (leadId: string) => Promise<{ ok: true; demoUrl: string } | { ok: false; reason: string }>;
  /** The lead's first email in the job's campaign: its send time, or null with the reason it can't be emailed. */
  enroll: (job: BrainJob, leadId: string, offer: ServiceKey) => Promise<{ slot: string | null; note?: string }>;
  window: (batchId: string) => Promise<SendWindow>;
  /** Asked before each build and release: a job paused or cancelled meanwhile is left alone. */
  stillRunning: (jobId: string) => Promise<boolean>;
}

export interface SampleSummary {
  built: number;
  failed: number;
  released: number;
}

/* ---------------------------------------------------------------- real deps ------------------------------------ */

/** Is migration 084 applied (brain_job_leads.sample_state)? Any other error counts as applied (the write reports it). */
export async function samplesReady(): Promise<boolean> {
  const { error } = await getDb().from("brain_job_leads").select("sample_state").limit(1);
  return !(error && isMissingColumn(error, "sample_state"));
}

/** Build this job's samples on the worker now (Cloud Run MODE=brain STEP=samples, up to an hour). */
export async function triggerSamples(jobId: string, oidcToken: string | null): Promise<void> {
  await triggerJob({ MODE: "brain", STEP: "samples", JOB_ID: jobId }, { oidcToken, timeoutSeconds: 3600 });
}

async function buildWithTimeout(leadId: string): Promise<{ ok: true; demoUrl: string } | { ok: false; reason: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const r = await Promise.race([
      buildLead(leadId),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("The build didn't finish in 10 minutes")), BUILD_TIMEOUT_MS);
      }),
    ]);
    if (r.skipped || !r.demo_url) return { ok: false, reason: buildFailText(r.reason ?? "The build gave no website") };
    return { ok: true, demoUrl: r.demo_url };
  } catch (err) {
    return { ok: false, reason: buildFailText(err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function enrollInJobCampaign(job: BrainJob, leadId: string, offer: ServiceKey): Promise<{ slot: string | null; note?: string }> {
  if (!job.batch_id) return { slot: null, note: "This job has no batch." };
  const db = getDb();
  // Already in the job's campaign (a release that died after enrolling): keep its slot, never enrol twice.
  const { data: now } = await db.from("leads").select("seq_status,seq_next_step_at,seq_copy_overrides").eq("id", leadId).maybeSingle();
  const cur = now as { seq_status: string | null; seq_next_step_at: string | null; seq_copy_overrides: Record<string, { campaign_id?: string }> | null } | null;
  const fresh = (await getJob(job.id).catch(() => null))?.email_campaign_id ?? job.email_campaign_id;
  if (fresh && cur && (cur.seq_status === "active" || cur.seq_status === "paused") && cur.seq_copy_overrides?.["1"]?.campaign_id === fresh) {
    return { slot: cur.seq_next_step_at ?? new Date().toISOString() };
  }
  const own = await rowOwnEmail(job.id, leadId);
  const overrides = own
    ? {
        [leadId]: {
          ...(own.key ? { key: own.key } : {}),
          ...(own.subject ? { subject: own.subject } : {}),
          ...(own.body ? { body: own.body } : {}),
          ...(own.sender ? { sender: own.sender } : {}),
        },
      }
    : undefined;
  try {
    if (fresh) {
      const r = await addToBatchEmail(fresh, job.batch_id, { only: { [leadId]: offer }, overrides, demoLink: true });
      return r.slots[leadId] ? { slot: r.slots[leadId] } : { slot: null, note: "It can no longer be emailed (it may be getting other emails)." };
    }
    // No campaign yet (every emailed lead of the plan waited for its sample): this lead starts the job's campaign.
    const r = await startBatchEmail(job.batch_id, {
      includeEu: job.settings.includeEu,
      choices: {},
      dailyLimit: job.settings.perDay.emails,
      followUps: job.settings.followUps,
      only: { [leadId]: offer },
      overrides,
      name: `Autopilot · ${job.command.slice(0, 60)}`,
      demoLink: true,
    });
    job.email_campaign_id = r.campaignId;
    await updateJob(job.id, { email_campaign_id: r.campaignId });
    return r.slots[leadId] ? { slot: r.slots[leadId] } : { slot: null, note: "It can no longer be emailed (it may be getting other emails)." };
  } catch (err) {
    if (err instanceof BatchEmailError) {
      // Two runs released leads at the same moment (the STEP=samples run and the automation tick) and the other one
      // started the job's campaign first: join that campaign instead of dropping this lead (review fix, 1 Dec 2026).
      const late = fresh ? null : ((await getJob(job.id).catch(() => null))?.email_campaign_id ?? null);
      if (late) {
        job.email_campaign_id = late;
        const r = await addToBatchEmail(late, job.batch_id, { only: { [leadId]: offer }, overrides, demoLink: true });
        return r.slots[leadId] ? { slot: r.slots[leadId] } : { slot: null, note: "It can no longer be emailed (it may be getting other emails)." };
      }
      return { slot: null, note: err.message.slice(0, 200) };
    }
    throw err;
  }
}

async function jobWindow(batchId: string): Promise<SendWindow> {
  const { data } = await getDb().from("batches").select("country_code").eq("id", batchId).maybeSingle();
  return { tz: campaignTimezone((data as { country_code: string | null } | null)?.country_code ?? "us"), days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 };
}

export const defaultSampleDeps: SampleDeps = {
  now: () => Date.now(),
  setRow: async (jobId, leadId, patch, onlyIf) => {
    let q = getDb().from("brain_job_leads").update({ ...patch, updated_at: new Date().toISOString() }).eq("job_id", jobId).eq("lead_id", leadId);
    if (onlyIf) {
      q = q.eq("sample_state", onlyIf.sample_state).is("outcome", null);
      if (onlyIf.sample_at !== undefined) q = onlyIf.sample_at === null ? q.is("sample_at", null) : q.eq("sample_at", onlyIf.sample_at);
      if (onlyIf.unreleased) q = q.is("first_touch_at", null);
    }
    const { data, error } = await q.select("lead_id");
    if (error) throw new Error(error.message);
    return ((data as unknown[] | null) ?? []).length === 1;
  },
  build: buildWithTimeout,
  enroll: enrollInJobCampaign,
  window: jobWindow,
  stillRunning: async (jobId) => (await getJob(jobId).catch(() => null))?.status === "running",
};

/* ---------------------------------------------------------------- the work ------------------------------------- */

/**
 * The lead's sample is ready (or the operator chose to send without one): hand it to the schedule. Its email joins the
 * job's campaign (with the link), its form and call get their days from that. A lead that can no longer be emailed
 * keeps its other channels; with none left it is closed with the reason. Mutates `row` to what was saved.
 */
export async function releaseRow(job: BrainJob, row: SampleRow, deps: SampleDeps = defaultSampleDeps): Promise<"released" | "stopped" | "skipped"> {
  if (!job.batch_id || !row.offer || !awaitingRelease(row)) return "skipped";
  // The claim: only one process releases this lead (the tick, the STEP=samples run and "Send without a sample").
  const stamp = new Date(deps.now()).toISOString();
  if (!(await deps.setRow(job.id, row.lead_id, { sample_at: stamp }, { sample_state: row.sample_state!, sample_at: row.sample_at ?? null, unreleased: true }))) return "skipped";
  row.sample_at = stamp;
  let channels = [...row.channels];
  let note: string | undefined;
  const slots: Record<string, string> = {};
  if (channels.includes("email")) {
    const r = await deps.enroll(job, row.lead_id, row.offer as ServiceKey);
    if (r.slot) slots[row.lead_id] = r.slot;
    else {
      channels = channels.filter((c) => c !== "email");
      note = r.note;
    }
  }
  if (!channels.length) {
    const reason = (note ?? "It can no longer be reached the way the plan said").slice(0, 300);
    await deps.setRow(job.id, row.lead_id, { outcome: "stopped", outcome_reason: reason, form_state: row.form_state === "pending" ? "skipped" : row.form_state, call_state: row.call_state === "pending" ? "skipped" : row.call_state });
    row.outcome = "stopped";
    log.info({ job_id: job.id, lead_id: row.lead_id, reason }, "brain.sample_release_stopped");
    return "stopped";
  }
  const times = scheduleTouches({
    rows: [{ lead_id: row.lead_id, channels }],
    emailSlots: slots,
    window: await deps.window(job.batch_id),
    formsPerDay: job.settings.perDay.forms,
    now: new Date(deps.now()),
  })[row.lead_id];
  const patch = {
    channels,
    first_touch_at: times.first_touch_at,
    call_due_at: times.call_due_at,
    ...(note ? { outcome_reason: `Email dropped: ${note}`.slice(0, 300) } : {}),
  };
  await deps.setRow(job.id, row.lead_id, patch);
  Object.assign(row, { channels, first_touch_at: times.first_touch_at, call_due_at: times.call_due_at });
  log.info({ job_id: job.id, lead_id: row.lead_id, first_touch_at: times.first_touch_at, emailed: !!slots[row.lead_id] }, "brain.sample_released");
  return "released";
}

/**
 * Moves a job's samples forward: a build stuck on "building" fails (held); ready ones are released; waiting ones are
 * built, at most `budget.left` (shared over jobs; decremented here) and not after `budget.deadline`. Only for a running
 * job (paused: nothing is built or released until Resume). Mutates the rows it changes.
 */
export async function runSamples(
  job: BrainJob,
  rows: SampleRow[],
  budget: { left: number; deadline: number },
  deps: SampleDeps = defaultSampleDeps,
): Promise<SampleSummary> {
  const out: SampleSummary = { built: 0, failed: 0, released: 0 };
  const mine = rows.filter((r) => r.approved && !r.outcome && r.sample_state);
  if (!mine.length) return out;

  for (const r of mine) {
    if (!buildStale(r, deps.now())) continue;
    const note = "The build didn't finish. Try again.";
    if (await deps.setRow(job.id, r.lead_id, { sample_state: "failed", sample_note: note }, { sample_state: "building", sample_at: r.sample_at ?? null })) {
      r.sample_state = "failed";
      out.failed++;
    }
  }

  const release = async (r: SampleRow) => {
    if (!(await deps.stillRunning(job.id))) return false;
    const res = await releaseRow(job, r, deps).catch((e) => {
      log.warn({ job_id: job.id, lead_id: r.lead_id, err: String(e).slice(0, 200) }, "brain.sample_release_failed");
      return "skipped" as const;
    });
    if (res === "released") out.released++;
    return true;
  };

  for (const r of mine.filter((x) => awaitingRelease(x))) if (!(await release(r))) return out;

  for (const r of mine.filter((x) => x.sample_state === "waiting")) {
    if (budget.left <= 0 || deps.now() >= budget.deadline) break;
    if (!(await deps.stillRunning(job.id))) break;
    const startedAt = new Date(deps.now()).toISOString();
    // The claim: waiting → building, once.
    if (!(await deps.setRow(job.id, r.lead_id, { sample_state: "building", sample_note: null, sample_at: startedAt }, { sample_state: "waiting" }))) continue;
    budget.left--;
    r.sample_state = "building";
    r.sample_at = startedAt;
    const b = await deps.build(r.lead_id).catch((e) => ({ ok: false as const, reason: buildFailText(e) }));
    const state: SampleState = b.ok ? "built" : "failed";
    // From "building" as claimed (a Cancel meanwhile closes the row: outcome set, nothing more happens to it).
    const saved = await deps.setRow(job.id, r.lead_id, { sample_state: state, sample_note: b.ok ? null : b.reason }, { sample_state: "building", sample_at: startedAt });
    if (!saved) continue;
    r.sample_state = state;
    log.info({ job_id: job.id, lead_id: r.lead_id, state, ...(b.ok ? { demo_url: b.demoUrl } : { reason: b.reason }) }, "brain.sample_done");
    if (!b.ok) {
      out.failed++;
      continue;
    }
    out.built++;
    if (!(await release(r))) break;
  }
  return out;
}

/** The rows a job's sample work reads (approved, open, with a sample state). Without 084: none. */
export async function sampleRows(jobId: string): Promise<SampleRow[]> {
  const { data, error } = await getDb()
    .from("brain_job_leads")
    .select("job_id,lead_id,offer,channels,approved,first_touch_at,call_due_at,form_state,call_state,outcome,sample_state,sample_at")
    .eq("job_id", jobId)
    .eq("approved", true)
    .is("outcome", null)
    .not("sample_state", "is", null)
    .limit(1000);
  if (error) {
    if (isMissingColumn(error, "sample_")) return [];
    throw new Error(error.message);
  }
  return (data ?? []) as SampleRow[];
}

/** Cloud Run MODE=brain STEP=samples: build every waiting sample of this job (within the run's time). */
export async function runJobSamples(jobId: string, deps: SampleDeps = defaultSampleDeps): Promise<SampleSummary & { skipped?: string }> {
  const job = await getJob(jobId);
  if (!job) return { built: 0, failed: 0, released: 0, skipped: "no such job" };
  if (job.status !== "running") return { built: 0, failed: 0, released: 0, skipped: `job is ${job.status}` };
  const rows = await sampleRows(jobId);
  // 50 minutes of the run's hour: the automation tick picks up anything left.
  return runSamples(job, rows, { left: SAMPLES_PER_RUN, deadline: deps.now() + 50 * 60_000 }, deps);
}

/**
 * The operator on a lead held for its sample: "Try again" (failed → waiting, built on the worker now) or "Send without
 * a sample" (failed or still waiting → skipped, released at once while the job runs: the usual email, no link).
 */
export async function sampleAction(
  jobId: string,
  leadId: string,
  action: "retry" | "skip",
  o: { oidcToken: string | null },
  deps: SampleDeps = defaultSampleDeps,
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const job = await getJob(jobId);
  if (!job) return { ok: false, message: "Mission not found." };
  if (job.status !== "running" && job.status !== "paused") return { ok: false, message: "Only a running or paused mission can do that." };
  const at = new Date(deps.now()).toISOString();
  if (action === "retry") {
    if (!(await deps.setRow(jobId, leadId, { sample_state: "waiting", sample_note: null, sample_at: at }, { sample_state: "failed" }))) {
      return { ok: false, message: "This lead isn't held for a failed sample any more." };
    }
    if (job.status !== "running") return { ok: true, message: "It will be built when you resume the mission." };
    try {
      await triggerSamples(jobId, o.oidcToken);
      return { ok: true, message: "Building the sample site again. Its email goes out once it's ready." };
    } catch (err) {
      log.warn({ job_id: jobId, err: String(err) }, "brain.samples_trigger_failed");
      return { ok: true, message: "It will be built on the next automatic run (within 15 minutes)." };
    }
  }
  const skipped =
    (await deps.setRow(jobId, leadId, { sample_state: "skipped", sample_note: null, sample_at: at }, { sample_state: "failed" })) ||
    (await deps.setRow(jobId, leadId, { sample_state: "skipped", sample_note: null, sample_at: at }, { sample_state: "waiting" }));
  if (!skipped) return { ok: false, message: "This lead isn't waiting for a sample any more." };
  if (job.status !== "running") return { ok: true, message: "It goes out without a sample when you resume the mission." };
  const row = (await sampleRows(jobId)).find((r) => r.lead_id === leadId);
  if (!row) return { ok: true, message: "Done." };
  const r = await releaseRow(job, row, deps);
  return { ok: true, message: r === "stopped" ? "It can no longer be reached, so it was closed." : "It goes out without a sample, as usual." };
}
