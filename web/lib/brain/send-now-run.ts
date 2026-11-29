/**
 * brain/send-now-run.ts — "Send now" on a running Brain job (29 Nov 2026).
 *
 * Inputs:  job id; brain_job_leads (approved rows); Test mode
 * Outputs: released rows due now (first_touch_at, and call_due_at in Test mode), the job's settings.sendNowAt, the
 *          leads' first emails released (lib/email/release-now.ts); the email tick and the automation tick started now
 * Used by: lib/brain/control.ts (action send_now)
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { getTestMode } from "@/lib/test-mode";
import { triggerJob } from "@/lib/services/cloud-run";
import { releaseFirstEmails } from "@/lib/email/release-now";
import { getJob, updateJob } from "./jobs";
import { releasePlan, type ReleaseRow } from "./send-now";

const log = getLogger("brain-send-now");

export async function sendNowJob(jobId: string, opts: { oidcToken: string | null }): Promise<{ ok: true; emails: number; forms: number; calls: number } | { ok: false; message: string }> {
  const job = await getJob(jobId);
  if (!job) return { ok: false, message: "Job not found." };
  if (job.status !== "running") return { ok: false, message: "Only a running job can send now." };
  const db = getDb();
  const { data, error } = await db
    .from("brain_job_leads")
    .select("lead_id,channels,first_touch_at,call_due_at,form_state,call_state,outcome")
    .eq("job_id", jobId)
    .eq("approved", true);
  if (error) throw new Error(error.message);
  const now = new Date();
  const tm = await getTestMode();
  const plan = releasePlan((data ?? []) as ReleaseRow[], now, tm.on);
  if (!plan.emails.length && !plan.forms.length && !plan.calls.length) return { ok: false, message: "Nothing is waiting to go out on this job." };

  const at = now.toISOString();
  const touched = [...new Set([...plan.emails, ...plan.forms])];
  if (touched.length) {
    const { error: e } = await db.from("brain_job_leads").update({ first_touch_at: at, updated_at: at }).eq("job_id", jobId).in("lead_id", touched);
    if (e) throw new Error(e.message);
  }
  if (plan.calls.length) {
    const { error: e } = await db.from("brain_job_leads").update({ call_due_at: at, updated_at: at }).eq("job_id", jobId).in("lead_id", plan.calls);
    if (e) throw new Error(e.message);
  }
  if (!(await updateJob(jobId, { settings: { ...job.settings, sendNowAt: at } }, ["running"]))) return { ok: false, message: "The job stopped running meanwhile." };
  const emails = await releaseFirstEmails(plan.emails, now);

  // Start the work now instead of waiting for the 15-minute schedulers (a failed start: the schedulers pick it up).
  if (emails) await triggerJob({ MODE: "sequence" }, { oidcToken: opts.oidcToken }).catch((err) => log.warn({ err: String(err) }, "brain.send_now_sequence_trigger_failed"));
  if (plan.forms.length || plan.calls.length) await triggerJob({ MODE: "automation" }, { oidcToken: opts.oidcToken }).catch((err) => log.warn({ err: String(err) }, "brain.send_now_automation_trigger_failed"));
  log.info({ job_id: jobId, emails, forms: plan.forms.length, calls: plan.calls.length, test_mode: tm.on }, "brain.send_now");
  return { ok: true, emails, forms: plan.forms.length, calls: plan.calls.length };
}
