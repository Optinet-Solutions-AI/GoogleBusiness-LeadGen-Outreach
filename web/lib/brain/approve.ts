/**
 * brain/approve.ts — the operator approved the plan: start the emails and give each lead its schedule.
 *
 * Inputs:  job id + the ticks from the plan table (lead, approved, channels, offer); the plan rows with their allowed
 *          lists; today's facts about each lead (lib/brain/judge.ts); the batch-email starter
 * Outputs: an email campaign for the ticked leads with ✉ (lib/campaigns/batch-email-plan.ts startBatchEmail `only`);
 *          brain_job_leads rows with approved / offer / channels / first_touch_at / call_due_at / form_state /
 *          call_state; the job "running" with its campaign id — or back in "review" with the reason. A lead offered a
 *          new website / redesign by email or form (1 Dec 2026, migration 084) is held instead: sample_state 'waiting',
 *          no day 0, not in the campaign yet (lib/brain/samples-run.ts builds its sample, then releases it)
 * Used by: app/api/brain/jobs/[id]/approve/route.ts
 *
 * Once only (review → running is one conditional update). Never wider than the plan: a tick is kept only for a channel
 * and an offer the row allowed AND that today's facts still allow, so a lead that replied or unsubscribed since the
 * plan is not contacted. Contact forms and calls are not sent here: lib/brain/runner.ts does them when they are due.
 */
import "@/lib/server-guard";
import { listTemplates } from "@/lib/email/template-library";
import { byScoreDesc } from "@/lib/leads/lead-score";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { campaignTimezone } from "@/lib/call-hours";
import type { SendWindow } from "@/lib/campaigns/send-window";
import { BatchEmailError, startBatchEmail } from "@/lib/campaigns/batch-email-plan";
import { setCampaignStatus } from "@/lib/campaigns/campaign-status";
import type { ServiceKey } from "@/lib/email/service-templates";
import { getJob, updateJob, type BrainJob } from "./jobs";
import { leadFacts, type FactsContext, type JudgeLead } from "./judge";
import { loadFactsContext, loadJobLeads, type SavedRow } from "./plan";
import { CHANNELS, allowedMoves, cleanSettings, operatorOffers, templateFits, type Channel, type JobSettings, type JobStatus } from "./rules";
import { scheduleTouches } from "./schedule";
import { getTestMode, type TestMode } from "@/lib/test-mode";
import { testFormUrl, testModeGap } from "@/lib/test-mode-rules";
import { env } from "@/lib/config";
import { leadHost } from "@/lib/contact-form/rules";
import { applyGap } from "./gaps";
import { needsSample } from "./samples";
import { samplesReady, triggerSamples } from "./samples-run";

const log = getLogger("brain-approve");

export interface Pick {
  leadId: string;
  approved: boolean;
  channels: Channel[];
  offer: string | null;
  /** 30 Nov 2026: a saved template for this lead ("saved:<id>") and / or the operator's own wording. */
  emailKey?: string | null;
  email?: { subject: string; body: string; key?: string; sender?: string };
}

export interface ApproveDeps {
  now: () => number;
  getJob: (id: string) => Promise<BrainJob | null>;
  updateJob: (id: string, patch: Partial<BrainJob>, onlyIfStatus?: JobStatus[]) => Promise<boolean>;
  rows: (jobId: string) => Promise<SavedRow[]>;
  loadLeads: (batchId: string) => Promise<JudgeLead[]>;
  context: (leadIds: string[], jobId: string) => Promise<FactsContext>;
  /** Mon–Fri 9–17 in the batch's time. */
  window: (batchId: string) => Promise<SendWindow>;
  startEmails: (
    batchId: string,
    o: {
      only: Record<string, ServiceKey>;
      /** Per lead: a saved template and / or the operator's own wording (lib/campaigns/batch-email-plan.ts). */
      overrides: Record<string, { key?: string; subject?: string; body?: string; sender?: string }>;
      dailyLimit: number;
      followUps: JobSettings["followUps"];
      includeEu: boolean;
      name: string;
    },
  ) => Promise<{ campaignId: string; slots: Record<string, string> }>;
  /** No more emails from this campaign. */
  stopCampaign: (campaignId: string) => Promise<void>;
  saveRow: (jobId: string, leadId: string, patch: Record<string, unknown>) => Promise<void>;
  testMode: () => Promise<TestMode>;
  /** Contact forms can go to the test page (PUBLIC_BASE_URL set), for Test mode. */
  formsReady: () => boolean;
  /** The saved templates that still exist: "saved:<id>" → the offer each was written for (null = any). */
  templateOffers: () => Promise<Record<string, string | null>>;
  /** Sample websites at Approve (1 Dec 2026) are on: migration 084 is applied. Absent = off (as before). */
  samplesOn?: () => Promise<boolean>;
  /** Start building this job's sample sites on the worker now (Cloud Run MODE=brain STEP=samples). Never fails the
   *  approval: the automation tick builds them too. */
  startSamples?: (jobId: string, oidcToken: string | null) => Promise<void>;
}

/** The batch's sending window: Mon–Fri 9–17 in its country's time (as batch emails). */
export async function batchWindow(batchId: string): Promise<SendWindow> {
  const { data } = await getDb().from("batches").select("country_code").eq("id", batchId).maybeSingle();
  return { tz: campaignTimezone((data as { country_code: string | null } | null)?.country_code ?? "us"), days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 };
}

const defaultDeps: ApproveDeps = {
  testMode: getTestMode,
  formsReady: () => testFormUrl(env.PUBLIC_BASE_URL) !== null,
  now: () => Date.now(),
  getJob,
  updateJob,
  rows: async (jobId) => {
    const { data, error } = await getDb().from("brain_job_leads").select("job_id,lead_id,decision,offer,channels,allowed_offers,allowed_channels,reason,source,approved").eq("job_id", jobId).limit(1000);
    if (error) throw new Error(error.message);
    return (data ?? []) as SavedRow[];
  },
  loadLeads: loadJobLeads,
  context: loadFactsContext,
  window: batchWindow,
  startEmails: async (batchId, o) => {
    const r = await startBatchEmail(batchId, { ...o, choices: {} });
    return { campaignId: r.campaignId, slots: r.slots };
  },
  stopCampaign: async (campaignId) => {
    await setCampaignStatus(campaignId, "done");
  },
  templateOffers: async () => {
    const { templates } = await listTemplates();
    return Object.fromEntries(templates.map((t) => [`saved:${t.id}`, t.service_key ?? null]));
  },
  samplesOn: samplesReady,
  startSamples: (jobId, oidcToken) => triggerSamples(jobId, oidcToken),
  saveRow: async (jobId, leadId, patch) => {
    const save = (p: Record<string, unknown>) => getDb().from("brain_job_leads").update({ ...p, updated_at: new Date().toISOString() }).eq("job_id", jobId).eq("lead_id", leadId);
    let { error } = await save(patch);
    // Without migration 082 there is no `email` column: save the rest (the email itself is already on the lead's
    // plan; only the contact form then falls back to the offer's standard message).
    if (error && "email" in patch && /email/.test(error.message)) {
      const { email: _email, ...rest } = patch;
      void _email;
      log.warn({ job_id: jobId, lead_id: leadId }, "brain.row_email_not_saved (run migration 082)");
      ({ error } = await save(rest));
    }
    if (error) throw new Error(error.message);
  },
};

/** `email`: the lead's own template and / or wording, when the operator chose one (30 Nov 2026). */
type Final = { leadId: string; offer: ServiceKey; channels: Channel[]; email?: { key?: string; subject?: string; body?: string; sender?: string } };

/** The plan-time settings Approve may change. */
type PlanSettings = { channels: JobSettings["channels"]; perDay?: JobSettings["perDay"]; followUps: JobSettings["followUps"] };

export async function approvePlan(
  jobId: string,
  picks: Pick[],
  deps: ApproveDeps = defaultDeps,
  /** How to contact them, chosen on the plan (Meny, 27 Nov 2026): channels, how many a day, follow-ups. */
  chosen?: PlanSettings,
  /** Vercel's OIDC token, to start the sample builds on Cloud Run (1 Dec 2026). */
  oidcToken: string | null = null,
): Promise<{ ok: true; emails: number; forms: number; calls: number; days: number; samples?: number } | { ok: false; message: string }> {
  // 1. Once only: a second click or a second tab finds the job no longer in review.
  if (!(await deps.updateJob(jobId, { status: "running" }, ["review"]))) return { ok: false, message: "This plan was already approved or cancelled." };
  let campaignId: string | null = null;
  const backToReview = async (notice: string) => {
    if (campaignId) await deps.stopCampaign(campaignId).catch((e) => log.error({ job_id: jobId, campaign_id: campaignId, err: String(e) }, "brain.approve_stop_campaign_failed"));
    // Only while it is still "running" (this approval's claim): a job cancelled meanwhile stays cancelled.
    await deps.updateJob(jobId, { status: "review", notice, email_campaign_id: null }, ["running"]);
    return { ok: false as const, message: notice };
  };
  const CANCELLED = "This job was cancelled while it was being approved. Nothing is running.";
  const cancelledMeanwhile = async () => {
    if (campaignId) await deps.stopCampaign(campaignId).catch((e) => log.error({ job_id: jobId, campaign_id: campaignId, err: String(e) }, "brain.approve_stop_campaign_failed"));
    return { ok: false as const, message: CANCELLED };
  };
  try {
    const job = await deps.getJob(jobId);
    if (!job?.batch_id) return await backToReview("This job has no search to work.");
    // The plan's choices win (budget and EU/UK stay as chosen before the search). Clamp, never re-judge: allowedMoves
    // below drops every switched-off channel from every row.
    if (chosen) {
      // No perDay sent (30 Nov 2026: no "how many a day" boxes) = the job's own pace stays.
      job.settings = cleanSettings({ ...job.settings, ...chosen, perDay: chosen.perDay ?? job.settings.perDay, budgetUsd: job.settings.budgetUsd, includeEu: job.settings.includeEu });
      if (!(await deps.updateJob(jobId, { settings: job.settings }, ["running"]))) return await cancelledMeanwhile();
    }
    const [rows, leads] = await Promise.all([deps.rows(jobId), deps.loadLeads(job.batch_id)]);
    const ctx = await deps.context(leads.map((l) => l.id), jobId);
    const leadById = new Map(leads.map((l) => [l.id, l]));
    const pickById = new Map(picks.map((p) => [p.leadId, p]));
    // A saved template must still exist and be one this kind of lead may get (templateFits): read once, when any
    // ticked row names one.
    const namesTemplate = picks.some((p) => p.approved && (p.emailKey || p.email?.key?.startsWith("saved:")));
    const templates = namesTemplate ? await deps.templateOffers() : {};
    const usable = (key: string | null | undefined, allowed: string[]) => !!key && key in templates && templateFits(allowed, templates[key]);

    // 2 + 3. Each tick against what the plan allowed AND what today's facts allow.
    const finals: Final[] = [];
    const dropped: { leadId: string; reason: string | null }[] = [];
    for (const row of rows) {
      const p = pickById.get(row.lead_id);
      if (!p?.approved) {
        dropped.push({ leadId: row.lead_id, reason: null });
        continue;
      }
      const lead = leadById.get(row.lead_id);
      const facts = lead ? leadFacts(lead, job.settings, ctx) : null;
      // A gap mission's rule is re-checked too (1 Dec 2026): a lead that no longer has the gap isn't contacted.
      const today = facts && lead ? applyGap(allowedMoves(facts, job.settings), job.settings.gap, lead) : null;
      if (!facts || !today || today.skip) {
        dropped.push({ leadId: row.lead_id, reason: today?.skip ?? "This lead is no longer in the search" });
        continue;
      }
      // A person may pick beyond Autopilot's own list (operatorOffers: the general offers for a normal lead; a closing
      // business, an exhibitor or a low-rated business keeps its own). Anything else falls back to the row's offer.
      const mayPick = operatorOffers(row.allowed_offers) as string[];
      const offer = ((p.offer && mayPick.includes(p.offer) ? p.offer : null) ?? row.offer ?? row.allowed_offers[0]) as ServiceKey | undefined;
      const stillFits = !!offer && ((today.offers as string[]).includes(offer) || (operatorOffers(today.offers) as string[]).includes(offer));
      const emailKey = usable(p.emailKey, row.allowed_offers) ? p.emailKey! : null;
      // The version an edited email was written from: a ready-made one of this lead's offer, or a template it may use.
      const editedFrom = p.email?.key && (p.email.key === `service:${offer}` || usable(p.email.key, row.allowed_offers)) ? p.email.key : null;
      const channels = CHANNELS.filter(
        (c) =>
          p.channels.includes(c) &&
          row.allowed_channels.includes(c) &&
          today.channels.includes(c) &&
          // A call needs a Voizo script for the offer; a saved template has none.
          (c !== "call" || (!emailKey && !!offer && facts.callOffers.includes(offer))),
      );
      if (!offer || !stillFits || !channels.length) {
        dropped.push({ leadId: row.lead_id, reason: "It can no longer be reached the way the plan said" });
        continue;
      }
      const own = {
        ...(emailKey || editedFrom ? { key: (emailKey ?? editedFrom)! } : {}),
        ...(p.email ? { subject: p.email.subject, body: p.email.body, ...(p.email.sender ? { sender: p.email.sender } : {}) } : {}),
      };
      finals.push({ leadId: row.lead_id, offer, channels, ...(Object.keys(own).length ? { email: own } : {}) });
    }
    if (!finals.length) return await backToReview("Nothing was ticked that can still be contacted. Tick at least one lead.");

    // Test mode (075; redirect since 28 Nov 2026): every send goes to the test list instead of the business, so real
    // leads are approved as they are; only a test list with no contact of a ticked kind stops it.
    const gap = testModeGap(await deps.testMode(), [...new Set(finals.flatMap((f) => f.channels))], { formsReady: deps.formsReady() });
    if (gap) return await backToReview(gap);

    // Sample websites (1 Dec 2026, operator decision): a lead offered a new website or a redesign that gets an email or
    // a contact form has its sample built first; its email / form waits for it (lib/brain/samples-run.ts). Without
    // migration 084 nothing is held (as before).
    const samplesOn = deps.samplesOn ? await deps.samplesOn().catch(() => false) : false;
    const held = new Set(
      samplesOn ? finals.filter((f) => needsSample({ offer: f.offer, channels: f.channels, demoUrl: leadById.get(f.leadId)?.demo_url })).map((f) => f.leadId) : [],
    );

    // 4. The emails: one campaign for the leads with ✉ (the existing batch-email machinery sends them). A held lead
    // joins it once its sample is built.
    let slots: Record<string, string> = {};
    const emailLeads = finals.filter((f) => f.channels.includes("email") && !held.has(f.leadId));
    if (emailLeads.length) {
      const started = await deps.startEmails(job.batch_id, {
        only: Object.fromEntries(emailLeads.map((f) => [f.leadId, f.offer])),
        overrides: Object.fromEntries(emailLeads.filter((f) => f.email).map((f) => [f.leadId, f.email!])),
        dailyLimit: job.settings.perDay.emails,
        followUps: job.settings.followUps,
        includeEu: job.settings.includeEu,
        name: `Autopilot · ${job.command.slice(0, 60)}`,
      });
      campaignId = started.campaignId;
      slots = started.slots;
      // On the job at once: a Cancel pressed during the rest of this set-up can then stop these emails.
      if (!(await deps.updateJob(jobId, { email_campaign_id: campaignId }, ["running"]))) return await cancelledMeanwhile();
      // A lead the campaign couldn't take (it started other emails since the plan) keeps its other channels.
      for (const f of emailLeads) if (!slots[f.leadId]) f.channels = f.channels.filter((c) => c !== "email");
    }
    // High lead scores get the first contact-form days (no-email leads; the email campaign orders its own slots).
    const going = finals
      .filter((f) => f.channels.length)
      .sort((a, b) => byScoreDesc({ lead_score: leadById.get(a.leadId)?.lead_score }, { lead_score: leadById.get(b.leadId)?.lead_score }));
    for (const f of finals) if (!f.channels.length) dropped.push({ leadId: f.leadId, reason: "It started getting other emails since the plan" });
    if (!going.length) return await backToReview("None of the ticked leads could be started (they may be getting other emails already).");

    // 5. Day 0 and the call day for each lead (a held lead gets them when its sample is ready).
    const times = scheduleTouches({
      rows: going.filter((f) => !held.has(f.leadId)).map((f) => ({ lead_id: f.leadId, channels: f.channels })),
      emailSlots: slots,
      window: await deps.window(job.batch_id),
      formsPerDay: job.settings.perDay.forms,
      now: new Date(deps.now()),
    });
    // Still ours? (Cancel pressed while the emails were being set up, or no email campaign to carry the check.)
    if (!(await deps.updateJob(jobId, { notice: null }, ["running"]))) return await cancelledMeanwhile();
    const at = new Date(deps.now()).toISOString();
    for (const f of going) {
      const hold = held.has(f.leadId);
      await deps.saveRow(jobId, f.leadId, {
        approved: true,
        decision: "contact",
        offer: f.offer,
        channels: f.channels,
        first_touch_at: hold ? null : times[f.leadId].first_touch_at,
        call_due_at: hold ? null : times[f.leadId].call_due_at,
        form_state: f.channels.includes("form") ? "pending" : null,
        call_state: f.channels.includes("call") ? "pending" : null,
        outcome: null,
        outcome_reason: null,
        // The lead's own template / wording, for its email (once released) and its contact form (migration 082).
        ...(f.email ? { email: f.email } : {}),
        // Migration 084: only written when it is there (samplesOn), so a database without it saves as before.
        ...(samplesOn ? { sample_state: hold ? "waiting" : null, sample_note: null, sample_at: hold ? at : null } : {}),
      });
    }
    for (const d of dropped) {
      await deps.saveRow(jobId, d.leadId, d.reason ? { approved: false, outcome: "stopped", outcome_reason: d.reason } : { approved: false });
    }
    // approved_at is what tells the runner the schedule is complete (it leaves a job alone until then).
    if (!(await deps.updateJob(jobId, { email_campaign_id: campaignId, approved_at: new Date(deps.now()).toISOString(), notice: null }, ["running"]))) {
      for (const f of going) await deps.saveRow(jobId, f.leadId, { outcome: "stopped", outcome_reason: "Job cancelled" });
      return await cancelledMeanwhile();
    }

    const count = (c: Channel) => going.filter((f) => f.channels.includes(c)).length;
    const firsts = going.filter((f) => !held.has(f.leadId)).map((f) => Date.parse(times[f.leadId].first_touch_at));
    const last = firsts.length ? Math.max(...firsts) : deps.now();
    const days = Math.max(1, Math.ceil((last - deps.now()) / 86_400_000));
    // The held leads' sample sites start building on the worker now (the automation tick is the backstop).
    if (held.size && deps.startSamples) await deps.startSamples(jobId, oidcToken).catch((e) => log.warn({ job_id: jobId, err: String(e) }, "brain.samples_trigger_failed"));
    log.info({ job_id: jobId, campaign_id: campaignId, leads: going.length, emails: count("email"), forms: count("form"), calls: count("call"), samples: held.size }, "brain.approved");
    return { ok: true, emails: count("email"), forms: count("form"), calls: count("call"), days, samples: held.size };
  } catch (err) {
    log.error({ job_id: jobId, err: String(err) }, "brain.approve_failed");
    const why = err instanceof BatchEmailError ? err.message : "something went wrong on our side";
    return await backToReview(`Couldn't start: ${why}. Nothing is running; approve again when it's fixed.`);
  }
}
