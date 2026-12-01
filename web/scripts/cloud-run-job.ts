/**
 * scripts/cloud-run-job.ts — Entrypoint for the Cloud Run Job container.
 *
 * Dispatches on MODE env var so the same image serves every long-running
 * workload that's too slow for Vercel's 60s function cap:
 *
 *   MODE=batch       BATCH_ID=<uuid>                     → orchestrator.runBatch (scrape)
 *   MODE=queue       [BATCH_CONCURRENCY] [BATCH_MAX]     → drain all queued batches concurrently
 *   MODE=verify      [VERIFY_LIMIT]                      → verify unverified leads
 *   MODE=build       LEAD_ID=<uuid>                      → buildLead (stages 2→3→4)
 *   MODE=enrich      LEAD_ID=<uuid>                      → stage-2 re-enrich only (no generate/deploy)
 *   MODE=improve     LEAD_ID=<uuid> IMPROVE_PAYLOAD_BASE64=<b64-json> → improve.run
 *   MODE=regenerate  LEAD_ID=<uuid> FROM_STAGE=<step>    → re-run from a given step
 *   MODE=screenshot  LEAD_ID=<uuid> [FORCE=1]            → capture demo screenshot (stage 4b)
 *   MODE=sequence    [SEQUENCE_LIMIT]                    → fire due email-sequence steps
 *   MODE=automation                                      → auto-start batch emails, automatic contact forms, daily batch
 *   MODE=brain       JOB_ID=<uuid> STEP=plan             → the Brain judges an existing batch into a plan (workflows/run_brain_job.md)
 *   MODE=brain       JOB_ID=<uuid> STEP=samples          → Autopilot builds its approved leads' sample websites, then releases their emails
 *   MODE=brand-brain CLIENT_ID=<uuid>                   → build the client's Brand Brain (crawl → extract → profile)
 *   MODE=creative    CREATIVE_ID=<uuid> [ACTION=all|copy|background|render] [CLAIMED=1] → generate / re-render one post
 *   MODE=content-plan PLAN_ID=<uuid> ACTION=concepts|generate [CLAIMED_AT=<iso>] → plan a month / generate its posts
 *   MODE=call        [CAMPAIGN_ID] [CALL_BUDGET_MINUTES] → dial due call-campaign members via Voizo
 *   MODE=reel        REEL_ID=<uuid>                       → render a Reel (MP4) from a month's approved posts (Remotion)
 *   MODE=ad-pull     PULL_ID=<uuid>                       → pull competitor ads from the Meta Ad Library (Apify, paid)
 *   MODE=contact-form LEAD_ID RUN_ID STEP=look|send|look_send → screenshot a lead's contact form / AI fills + sends it once /
 *                                                         both in one run (Send email → Contact page / Both)
 *   MODE=website-review LEAD_ID                         → OpenAI website check for one lead ("Check website again")
 *   MODE=lead-score BATCH_ID                            → OpenAI lead score for a batch's unscored leads ("Score this batch")
 *   MODE=republish-samples [LEAD_ID] [REPUBLISH_LIMIT]  → give live samples the "made for you" bar (copy + redeploy, no Gemini)
 *
 * MODE defaults to "batch" for backward compatibility with the original
 * scrape-only entrypoint.
 *
 * Used by: the deployed Cloud Run Job `lead-batch-runner`.
 */

import { config as loadEnv } from "dotenv";
import path from "node:path";
// .env at repo root if it happens to be there (local docker run); in
// production Cloud Run injects env vars from Secret Manager directly.
loadEnv({ path: path.resolve(process.cwd(), "..", ".env") });
loadEnv({ path: path.resolve(process.cwd(), ".env") });

import { runBatch, runQueuedBatches } from "@/lib/pipeline/orchestrator";
import { watchdogBeforeTick } from "@/lib/watchdog/run";
import { verifyUnverifiedLeads } from "@/lib/verify/verify-lead";
import { buildLead } from "@/lib/pipeline/build-lead";
import { run as runImprove, type ImproveInput } from "@/lib/pipeline/improve";
import { getDb } from "@/lib/db";
import { runBrandBrainBuild } from "@/lib/clients/build-brain";
import {
  CREATIVE_ACTIONS,
  PLAN_ACTIONS,
  runCreative,
  runPlan,
  type CreativeAction,
  type PlanAction,
} from "@/lib/creatives/generate";
import * as stage2 from "@/lib/pipeline/stage-2-enrich";
import * as stage3 from "@/lib/pipeline/stage-3-generate";
import * as stage4 from "@/lib/pipeline/stage-4-deploy";
import * as stage4b from "@/lib/pipeline/stage-4b-screenshot";
import { runSequenceTick } from "@/lib/pipeline/sequence-scheduler";
import { buildPlan } from "../lib/brain/plan";
import { runJobSamples } from "../lib/brain/samples-run";
import { runAutomationTick } from "@/lib/automation/tick";
import { runCallTick } from "@/lib/pipeline/call-scheduler";
import { runInboxSync } from "@/lib/pipeline/inbox-sync";
import { renderReelById } from "@/lib/creatives/video/render-reel";
import { runPull } from "@/lib/ads/pulls";
import { runQueuedBuilds } from "@/lib/pipeline/build-queue";
import { resolveDesign } from "@/lib/templates/registry";
import { resolveBuildTemplate } from "@/lib/data/niches";
import { getLogger } from "@/lib/logger";
import { runLookStep, runLookThenSendStep, runSendStep } from "@/lib/contact-form/runs";
import { scoreBatch } from "../lib/leads/lead-score-batch";
import { runRecheck } from "@/lib/leads/website-recheck-run";
import { closePlaywrightBrowser } from "@/lib/services/headless-browser";
import { runRepublish } from "@/lib/pipeline/republish-samples";

const log = getLogger("cloud-run-job");

type Mode =
  | "batch"
  | "queue"
  | "verify"
  | "build"
  | "build-queue"
  | "enrich"
  | "improve"
  | "regenerate"
  | "screenshot"
  | "sequence"
  | "brand-brain"
  | "creative"
  | "content-plan"
  | "call"
  | "inbox"
  | "reel"
  | "ad-pull"
  | "contact-form"
  | "website-review"
  | "lead-score"
  | "automation"
  | "brain"
  | "republish-samples";

const MODES: Mode[] = [
  "batch",
  "queue",
  "verify",
  "build",
  "build-queue",
  "enrich",
  "improve",
  "regenerate",
  "screenshot",
  "sequence",
  "brand-brain",
  "creative",
  "content-plan",
  "call",
  "inbox",
  "reel",
  "ad-pull",
  "contact-form",
  "website-review",
  "lead-score",
  "automation",
  "brain",
  "republish-samples",
];

function readMode(): Mode {
  const m = (process.env.MODE ?? "batch").toLowerCase();
  if ((MODES as string[]).includes(m)) return m as Mode;
  throw new Error(`unknown MODE: ${m}`);
}

function readEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    log.error({ var: name }, "missing required env var");
    process.exit(2);
  }
  return v;
}

function decodePayload<T>(envName: string): T {
  const raw = process.env[envName];
  if (!raw) {
    log.error({ var: envName }, "missing payload env var");
    process.exit(2);
  }
  const json = Buffer.from(raw, "base64").toString("utf8");
  return JSON.parse(json) as T;
}

/**
 * Run a single-lead long job with a server-owned in-progress flag.
 * `leads.rebuild_started_at` is set by the API route on dispatch; this ALWAYS
 * clears it in a `finally` so the dashboard spinner falls out no matter which
 * page the operator is on (the browser poll loop no longer owns the flag).
 * Mirrors the finally-clear in build-queue.ts's runQueuedBuilds. On failure it
 * records last_error and rethrows so the job still exits non-zero; on success
 * it clears any stale last_error.
 */
async function runTracked(leadId: string, fn: () => Promise<unknown>): Promise<void> {
  const db = getDb();
  try {
    const result = await fn();
    // A step that bowed out on purpose (e.g. buildLead's { skipped: true, reason }) has already written its
    // reason to last_error — keep it, so the dashboard can say why nothing happened.
    const skipped = typeof result === "object" && result !== null && (result as { skipped?: boolean }).skipped === true;
    if (!skipped) await db.from("leads").update({ last_error: null }).eq("id", leadId);
  } catch (err) {
    await db.from("leads").update({ last_error: String(err).slice(0, 500) }).eq("id", leadId);
    throw err;
  } finally {
    await db.from("leads").update({ rebuild_started_at: null }).eq("id", leadId);
  }
}

async function main() {
  const mode = readMode();

  if (mode === "batch") {
    const batchId = readEnv("BATCH_ID");
    log.info({ mode, batch_id: batchId }, "job.start");
    const counters = await runBatch(batchId, { runner: "cloud-run" });
    log.info({ mode, batch_id: batchId, ...counters }, "job.done");
    return;
  }

  if (mode === "queue") {
    const concurrency = process.env.BATCH_CONCURRENCY ? Number(process.env.BATCH_CONCURRENCY) : undefined;
    const max = process.env.BATCH_MAX ? Number(process.env.BATCH_MAX) : undefined;
    log.info({ mode, concurrency, max }, "job.start");
    const summary = await runQueuedBatches({ concurrency, max });
    log.info({ mode, ...summary }, "job.done");
    return;
  }

  if (mode === "verify") {
    const limit = process.env.VERIFY_LIMIT ? Number(process.env.VERIFY_LIMIT) : 500;
    log.info({ mode, limit }, "job.start");
    const summary = await verifyUnverifiedLeads(limit, { smtpEnabled: false });
    log.info({ mode, ...summary }, "job.done");
    return;
  }

  if (mode === "build") {
    const leadId = readEnv("LEAD_ID");
    log.info({ mode, lead_id: leadId }, "job.start");
    let result: Awaited<ReturnType<typeof buildLead>> | undefined;
    await runTracked(leadId, async () => {
      result = await buildLead(leadId);
      return result;
    });
    log.info({ mode, ...result }, "job.done");
    return;
  }

  if (mode === "enrich") {
    // Re-enrich only (stage 2) — crawl the old website for images + logo + color,
    // no generate/deploy. Triggered when an operator flips a lead to old_website
    // (Improve). buildLead is NOT called; the operator clicks Build to apply.
    const leadId = readEnv("LEAD_ID");
    log.info({ mode, lead_id: leadId }, "job.start");
    await runTracked(leadId, async () => {
      const { data: lead } = await getDb().from("leads").select("*").eq("id", leadId).single();
      if (!lead) throw new Error(`lead not found: ${leadId}`);
      await stage2.run(lead);
    });
    log.info({ mode, lead_id: leadId }, "job.done");
    return;
  }

  if (mode === "build-queue") {
    const leadIds = decodePayload<string[]>("LEAD_IDS_BASE64");
    const concurrency = process.env.BUILD_CONCURRENCY ? Number(process.env.BUILD_CONCURRENCY) : undefined;
    log.info({ mode, count: leadIds.length, concurrency }, "job.start");
    const summary = await runQueuedBuilds({ leadIds, concurrency });
    log.info({ mode, built: summary.built, skipped: summary.skipped, failed: summary.failed }, "job.done");
    return;
  }

  if (mode === "improve") {
    const leadId = readEnv("LEAD_ID");
    const payload = decodePayload<ImproveInput>("IMPROVE_PAYLOAD_BASE64");
    log.info({ mode, lead_id: leadId }, "job.start");
    await runTracked(leadId, () => runImprove(leadId, payload));
    log.info({ mode, lead_id: leadId }, "job.done");
    return;
  }

  if (mode === "republish-samples") {
    // Existing samples get the bar + compare page: copied from their live address and deployed back (workflows/track_sample_sites.md).
    const leadId = process.env.LEAD_ID || undefined;
    const limit = process.env.REPUBLISH_LIMIT ? Number(process.env.REPUBLISH_LIMIT) : 25;
    log.info({ mode, lead_id: leadId ?? null, limit }, "job.start");
    const s = await runRepublish({ leadId, limit, dryRun: false });
    log.info({ mode, candidates: s.candidates.length, done: s.done, failed: s.failed, errors: s.errors }, "job.done");
    return;
  }

  if (mode === "screenshot") {
    const leadId = readEnv("LEAD_ID");
    const force = process.env.FORCE === "1" || process.env.FORCE === "true";
    log.info({ mode, lead_id: leadId, force }, "job.start");
    const { data: lead } = await getDb()
      .from("leads")
      .select("id,business_name,demo_url,screenshot_url")
      .eq("id", leadId)
      .single();
    if (!lead) throw new Error(`lead not found: ${leadId}`);
    const result = await stage4b.run(lead, { force });
    log.info({ mode, lead_id: leadId, ...result }, "job.done");
    return;
  }

  if (mode === "sequence") {
    const limit = process.env.SEQUENCE_LIMIT ? Number(process.env.SEQUENCE_LIMIT) : undefined;
    log.info({ mode, limit }, "job.start");
    // The outreach watchdog first (at most every 10 minutes): a clear mistake presses the emergency stop before more goes out.
    log.info({ mode, watchdog: await watchdogBeforeTick() }, "job.watchdog");
    const summary = await runSequenceTick({ limit });
    log.info({ mode, ...summary }, "job.done");
    return;
  }

  if (mode === "brand-brain") {
    // Crawl the client's sources, extract sourced facts, save a profile version. The job clears
    // clients.brain_started_at itself (try/finally covers every step, incl. client/source lookups), so the dashboard spinner always falls out.
    const clientId = readEnv("CLIENT_ID");
    log.info({ mode, client_id: clientId }, "job.start");
    const result = await runBrandBrainBuild(clientId);
    log.info({ mode, client_id: clientId, ...result }, "job.done");
    return;
  }

  if (mode === "creative") {
    // One post: copy → background → render (or one step + re-render). runCreative never throws for a step
    // failure — it marks the creative failed — so the exit code is set from the result here.
    const creativeId = readEnv("CREATIVE_ID");
    const action = (process.env.ACTION || "all").toLowerCase() as CreativeAction;
    if (!CREATIVE_ACTIONS.includes(action)) throw new Error(`invalid ACTION for creative: ${action}`);
    log.info({ mode, creative_id: creativeId, action }, "job.start");
    // CLAIMED=1: the dispatching route already claimed the creative (claimCreativeRendering)
    const claimed = process.env.CLAIMED === "1" || process.env.CLAIMED === "true";
    const result = await runCreative(creativeId, action, { claimed });
    log.info({ mode, action, ...result }, "job.done");
    if (result.status === "failed") throw new Error(`creative failed: ${result.error}`);
    return;
  }

  if (mode === "content-plan") {
    // concepts = one Gemini call; generate = every missing concept, sequentially, under the plan's budget cap.
    // The job clears content_plans.generating_started_at itself (finally), so the dashboard spinner falls out.
    const planId = readEnv("PLAN_ID");
    const action = readEnv("ACTION").toLowerCase() as PlanAction;
    if (!PLAN_ACTIONS.includes(action)) throw new Error(`invalid ACTION for content-plan: ${action}`);
    log.info({ mode, plan_id: planId, action }, "job.start");
    const result = await runPlan(planId, action, { claimedAt: process.env.CLAIMED_AT || null });
    const summary = "creatives" in result ? { ...result, creatives: result.creatives.length } : result;
    log.info({ mode, action, ...summary }, "job.done");
    return;
  }

  if (mode === "automation") {
    // The automation (workflows/run_automation.md): auto-start due batch emails, up to 2 automatic contact forms,
    // the day's scheduled batch. Cloud Scheduler "automation-tick", every 15 minutes.
    log.info({ mode }, "job.start");
    log.info({ mode, watchdog: await watchdogBeforeTick() }, "job.watchdog");
    const summary = await runAutomationTick();
    log.info({ mode, ...summary }, "job.done");
    return;
  }

  if (mode === "brain") {
    const jobId = readEnv("JOB_ID");
    if ((process.env.STEP ?? "plan").toLowerCase() === "samples") {
      // Autopilot's sample websites (1 Dec 2026): build the approved leads' samples, then let their emails go.
      log.info({ mode, step: "samples", job_id: jobId }, "job.start");
      const summary = await runJobSamples(jobId);
      log.info({ mode, step: "samples", job_id: jobId, ...summary }, "job.done");
      return;
    }
    // A Brain job on an existing batch: judge its leads into the plan (a new search plans itself at the end of MODE=batch).
    log.info({ mode, job_id: jobId }, "job.start");
    const summary = await buildPlan(jobId);
    log.info({ mode, job_id: jobId, ...summary }, "job.done");
    return;
  }

  if (mode === "contact-form") {
    // One lead's website contact form: STEP=look (screenshot, free) or STEP=send (AI fills + submits once).
    // See workflows/send_contact_form.md. Not wrapped in runTracked: state lives on contact_form_runs.
    const leadId = readEnv("LEAD_ID");
    const runId = readEnv("RUN_ID");
    const step = process.env.STEP === "send" ? "send" : process.env.STEP === "look_send" ? "look_send" : "look";
    log.info({ mode, step, lead_id: leadId, run_id: runId }, "job.start");
    if (step === "send") await runSendStep(runId);
    else if (step === "look_send") await runLookThenSendStep(runId);
    else await runLookStep(runId);
    log.info({ mode, step, lead_id: leadId, run_id: runId }, "job.done");
    return;
  }

  if (mode === "website-review") {
    // "Check website again" on the lead page: one OpenAI website check (lib/leads/website-recheck-run.ts).
    const leadId = readEnv("LEAD_ID");
    log.info({ mode, lead_id: leadId }, "job.start");
    await runRecheck(leadId);
    log.info({ mode, lead_id: leadId }, "job.done");
    return;
  }

  if (mode === "lead-score") {
    // "Score this batch" on the batch page (confirmed cost): lib/leads/lead-score-batch.ts.
    const batchId = readEnv("BATCH_ID");
    log.info({ mode, batch_id: batchId }, "job.start");
    const r = await scoreBatch(batchId);
    log.info({ mode, batch_id: batchId, ...r }, "job.done");
    return;
  }

  if (mode === "call") {
    // Serial Voizo dialler (one live call at a time); see workflows/call_leads_voizo.md.
    const campaignId = process.env.CAMPAIGN_ID || undefined;
    const minutes = process.env.CALL_BUDGET_MINUTES ? Number(process.env.CALL_BUDGET_MINUTES) : undefined;
    log.info({ mode, campaign_id: campaignId, minutes }, "job.start");
    log.info({ mode, watchdog: await watchdogBeforeTick() }, "job.watchdog");
    const summary = await runCallTick({ campaignId, budgetMs: minutes ? minutes * 60_000 : undefined });
    log.info({ mode, ...summary }, "job.done");
    return;
  }

  if (mode === "reel") {
    // One Reel: bundle Remotion, render the MP4 with Chromium, upload. Free (no AI). renderReel never throws for a
    // render failure — it marks the row failed — so the exit code is set from the result here.
    const reelId = readEnv("REEL_ID");
    log.info({ mode, reel_id: reelId }, "job.start");
    const result = await renderReelById(reelId);
    log.info({ mode, ...result }, "job.done");
    if (result.status === "failed") throw new Error(`reel failed: ${result.error}`);
    return;
  }

  if (mode === "ad-pull") {
    // Competitor ads from the Meta Ad Library (paid, cents). runPull marks the row failed itself.
    const pullId = readEnv("PULL_ID");
    log.info({ mode, pull_id: pullId }, "job.start");
    const result = await runPull(pullId);
    log.info({ mode, ...result }, "job.done");
    if (result.status === "failed") throw new Error(`ad pull failed: ${result.error}`);
    return;
  }

  if (mode === "inbox") {
    // Pull inbound replies from connected mailboxes (IMAP) automatically, then let the AI sort and draft the new
    // human replies (workflows/handle_replies_with_ai.md; drafts only, a person sends).
    log.info({ mode }, "job.start");
    const summary = await runInboxSync({ draft: true });
    log.info({ mode, ...summary }, "job.done");
    return;
  }

  if (mode === "regenerate") {
    const leadId = readEnv("LEAD_ID");
    const requestedFrom = readEnv("FROM_STAGE") as "enrich" | "generate" | "deploy";

    // Cloud Run gives every job a fresh empty filesystem, so stage 4's
    // dist/ never persists between invocations. A "deploy-only" regenerate
    // hits ENOENT on wrangler scandir. Bump the start back to 'generate'
    // so we always rebuild dist/ before deploying.
    const fromStage: typeof requestedFrom =
      requestedFrom === "deploy" ? "generate" : requestedFrom;
    if (fromStage !== requestedFrom) {
      log.info(
        { mode, lead_id: leadId, requested: requestedFrom, effective: fromStage },
        "job.regenerate.bumped",
      );
    }
    log.info({ mode, lead_id: leadId, from_stage: fromStage }, "job.start");

    const db = getDb();
    let lead = (await db.from("leads").select("*").eq("id", leadId).single()).data;
    if (!lead) throw new Error(`lead not found: ${leadId}`);
    const { data: batch } = await db
      .from("batches")
      .select("template_slug, template_variant, niche")
      .eq("id", lead.batch_id)
      .single<{ template_slug: string; template_variant: string | null; niche: string | null }>();
    // Refetch between stages — stage-2 writes brand_color / logo_url /
    // website_url / website_kind to DB but doesn't mutate the in-memory
    // object. Without a refetch, stage-3 ships the stale snapshot (e.g.
    // monogram logo even though stage-2 already discovered the FB/IG one).
    const reload = async () => {
      const { data } = await db.from("leads").select("*").eq("id", leadId).single();
      if (data) lead = data;
    };
    const ORDER = ["enrich", "generate", "deploy"] as const;
    const start = ORDER.indexOf(fromStage);
    if (start < 0) throw new Error(`invalid FROM_STAGE: ${fromStage}`);
    try {
      for (const step of ORDER.slice(start)) {
        if (step === "enrich") {
          await stage2.run(lead);
          await reload();
        }
        if (step === "generate") {
          // Tolerate legacy / non-focus batch slugs — derive the focus template
          // from the lead's own category (matches build-lead.ts).
          const templateSlug =
            resolveBuildTemplate({
              batchTemplateSlug: batch?.template_slug ?? null,
              category: lead.category,
              niche: batch?.niche ?? null,
            }) ?? batch?.template_slug ?? "trades";
          const designSlug = resolveDesign(templateSlug, lead.template_variant, batch?.template_variant);
          await stage3.run(lead, templateSlug, {}, designSlug);
          await reload();
        }
        if (step === "deploy") {
          lead.demo_url = await stage4.run(lead);
          // Re-capture the screenshot — the site just changed (force overwrites).
          await stage4b
            .run({ id: leadId, business_name: lead.business_name, demo_url: lead.demo_url }, { force: true })
            .catch((e) => log.warn({ lead_id: leadId, err: String(e) }, "job.regenerate.screenshot_failed"));
        }
      }
      // Match build-lead.ts: clear any prior failure now that the regen
      // succeeded, so the dashboard doesn't keep showing a stale red box.
      await db.from("leads").update({ last_error: null }).eq("id", leadId);
    } catch (err) {
      await db
        .from("leads")
        .update({ last_error: String(err).slice(0, 500) })
        .eq("id", leadId);
      throw err;
    } finally {
      // Server owns the in-progress flag: always clear it so the dashboard
      // spinner falls out regardless of which page the operator is on.
      await db.from("leads").update({ rebuild_started_at: null }).eq("id", leadId);
    }
    log.info({ mode, lead_id: leadId }, "job.done");
    return;
  }
}

main()
  .then(async () => {
    // stage-1 (website auditor + logo resolution) opens a shared headless
    // Chromium singleton. If we don't close it, its child process keeps the
    // event loop alive and the job hangs until Cloud Run's task-timeout
    // (1800s) kills it — marking a SUCCESSFUL batch as failed. Close it and
    // exit explicitly so Cloud Run gets a fast, clean success signal.
    await closePlaywrightBrowser().catch(() => undefined);
    process.exit(0);
  })
  .catch(async (err) => {
    log.error({ err: String(err), stack: err?.stack }, "job.failed");
    await closePlaywrightBrowser().catch(() => undefined);
    process.exit(1);
  });
