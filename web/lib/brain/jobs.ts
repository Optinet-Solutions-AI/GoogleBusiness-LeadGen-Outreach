/**
 * brain/jobs.ts — Brain jobs: a command typed in plain words becomes a job, gets its questions, and starts.
 *
 * Inputs:  the command (OpenAI understands it: lib/services/openai-brain.ts) and the gap mission picked with it
 *          (settings.gap, 1 Dec 2026: its website check is ticked in setup), the operator's answers; brain_jobs
 *          (migration 074), batches, call_campaigns; lib/pricing.ts for the search estimate
 * Outputs: brain_jobs rows; on start: a tagged batch run on Cloud Run (find and work) or the planning step (existing
 *          batch); plain refusals instead of exceptions for anything the operator can fix
 * Used by: app/api/brain/jobs/**, lib/brain/{plan,approve,runner,control}.ts, app/(dashboard)/brain/page.tsx
 *
 * Nothing here contacts a lead. A search costs money, so it starts only from startJob, after the questions, with the
 * budget checked against the estimate, and exactly once (asking → searching is one conditional update).
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { env } from "@/lib/config";
import { getLogger } from "@/lib/logger";
import { AI_RESEARCH_USD_PER_LEAD, APIFY_PER_1K, LEAD_SCORE_USD_PER_LEAD, WEBSITE_AI_USD_PER_LEAD } from "@/lib/pricing";
import { batchJobTimeoutS } from "@/lib/batch-settings";
import { templateForNiche } from "@/lib/data/niches";
import { createBatch, type CreateBatchInput } from "@/lib/pipeline/orchestrator";
import { triggerBatchJob, triggerJob } from "@/lib/services/cloud-run";
import { brainJson } from "@/lib/services/openai-brain";
import { isVoizoConfigured } from "@/lib/services/voizo";
import { isNoCallCountry } from "@/lib/leads/contact-readiness";
import { COMMAND_SCHEMA, WHAT_I_CAN_DO, commandInstructions, matchBatch, parseAsk, type Ask } from "./command";
import { cleanSettings, FORM_USD, JUDGE_USD_PER_LEAD, MAX_COUNT, type JobSettings, type JobStatus } from "./rules";
import { NO_CHECKS, setupEstimate, withNeeded, type AiChecks, type JobSetup, type SetupPrices } from "./setup";
import { gapDef, type GapKey } from "./gaps";
import { ACTIVE_MISSION, formToAsk, handOverRefusal, type FormMission } from "./merge";
import { createHash } from "node:crypto";
import { filterKnown, importEstimate, importLeadRow, phoneKey, siteKey, type AttachmentNote, type ImportRow, type KnownContacts } from "./attachments";

const log = getLogger("brain-jobs");
const TABLE = "brain_jobs";

export const MISSING_074 = "Autopilot needs database update 074 (run db/migrations/074_brain_jobs.sql in Supabase).";
/** Share of a job's leads assumed to get a contact form, for the estimate shown before the search. */
const FORM_SHARE = 0.4;

export interface BrainJob {
  id: string;
  command: string;
  /** work_list = the operator attached a list (set by the code, 27 Nov 2026). */
  intent: "find_and_work" | "work_batch" | "work_list";
  status: JobStatus;
  ask: Ask;
  settings: JobSettings;
  batch_id: string | null;
  email_campaign_id: string | null;
  spent_usd: number;
  notice: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
  /** The attached briefs' text (migration 081), given to the AI as data. */
  brief?: string | null;
  /** What each attached file gave (migration 081). */
  attachments?: AttachmentNote[] | null;
  /** A list's rows until Start (or Cancel) (migration 081). */
  import_rows?: ImportRow[] | null;
}

/** What came out of the attached files (lib/brain/read-files.ts). */
export interface JobFiles {
  list: { name: string; rows: ImportRow[]; skipped: { reason: string; count: number }[] } | null;
  briefs: { name: string; text: string | null; note?: string }[];
  usd: number;
}

export const MISSING_081 = "Run database update 081 first (Autopilot's files).";

type BatchLite = { id: string; niche: string | null; city: string | null; status: string; country_code: string | null };
export type JobEstimate = ReturnType<typeof setupEstimate>;

export interface JobsDeps {
  understand: (command: string) => Promise<{ ask: Ask; usd: number }>;
  /** `settings`: only a gap mission's rule at this point (1 Dec 2026: { gap }); the rest comes at Start. */
  insertJob: (row: Pick<BrainJob, "command" | "intent" | "ask" | "batch_id"> & Pick<BrainJob, "brief" | "attachments" | "import_rows"> & { settings?: Partial<JobSettings> }) => Promise<BrainJob | "no_table">;
  getJob: (id: string) => Promise<BrainJob | null>;
  /** With `onlyIfStatus`, one conditional update: false when the job was no longer in one of those statuses. */
  updateJob: (id: string, patch: Partial<BrainJob>, onlyIfStatus?: JobStatus[]) => Promise<boolean>;
  /** Newest first. */
  batches: () => Promise<BatchLite[]>;
  batchLeadCount: (batchId: string) => Promise<number>;
  /** Why this batch can't be given to the Brain right now (plain words), or null. */
  batchBusy: (batchId: string) => Promise<string | null>;
  /** The per-lead prices behind the estimate, for this kind of job and this many leads. */
  prices: (intent: BrainJob["intent"], leads: number) => SetupPrices;
  callsAvailable: () => boolean;
  createBatch: (input: CreateBatchInput) => Promise<{ id: string }>;
  /** A batch that was created but never ran. */
  dropBatch: (batchId: string) => Promise<void>;
  /** `timeoutSeconds`: an imported list gets longer than a search (every row is checked). */
  startBatch: (batchId: string, oidcToken: string | null, timeoutSeconds?: number) => Promise<void>;
  startPlan: (jobId: string, oidcToken: string | null) => Promise<void>;
  /** Businesses in a list we already contacted, or that asked not to be contacted. */
  knownContacts: (rows: ImportRow[]) => Promise<KnownContacts>;
  /** Save a list's rows as the batch's leads, ready for the enrichment-only run. */
  /** Saves the rows as the batch's leads; a row with no country takes countryCode (the EU / UK rules read it). */
  insertLeads: (batchId: string, rows: ImportRow[], countryCode: string) => Promise<void>;
  /** Is a mission still in play on this batch (merge.ts ACTIVE_MISSION)? One live mission per batch. */
  activeMissionOnBatch: (batchId: string) => Promise<boolean>;
  /** One batch by id, however old (the hand-over must not depend on the newest-200 list). */
  batchById: (batchId: string) => Promise<BatchLite | null>;
}

/* ---------------------------------------------------------------- db ------------------------------------------- */

/** The Brain's tables are missing (migration 074). A missing COLUMN (e.g. 081's brief / attachments / import_rows:
 *  "Could not find the 'attachments' column ...", "column ... does not exist") is not this (review I1). */
export function isMissingTable(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  const m = err.message ?? "";
  if (/column/i.test(m)) return false;
  return /brain_jobs|brain_job_leads/.test(m) && /does not exist|schema cache/i.test(m);
}

const asJob = (r: Record<string, unknown>): BrainJob => ({ ...(r as unknown as BrainJob), spent_usd: Number(r.spent_usd ?? 0), settings: cleanSettings(r.settings) });

/** Is migration 081 applied (brain_jobs.brief / attachments / import_rows)? Checked before files are read, so a
 *  missing migration costs nothing (review I1). A database error other than a missing column counts as ready: the
 *  insert then reports it. */
export async function brainFilesReady(): Promise<boolean> {
  const { error } = await getDb().from(TABLE).select("brief,attachments,import_rows").limit(1);
  return !(error && /brief|attachments|import_rows/.test(error.message) && /column|schema cache|does not exist/i.test(error.message));
}

export async function listJobs(): Promise<{ jobs: BrainJob[]; missing: boolean }> {
  const { data, error } = await getDb().from(TABLE).select("*").order("created_at", { ascending: false }).limit(50);
  if (error) {
    if (isMissingTable(error)) return { jobs: [], missing: true };
    throw new Error(error.message);
  }
  return { jobs: ((data ?? []) as Record<string, unknown>[]).map((r) => forBrowser(asJob(r))), missing: false };
}

/** The jobs in these statuses, oldest first (the runner moves them forward in the order they were given). */
export async function jobsWithStatus(statuses: JobStatus[]): Promise<BrainJob[]> {
  const { data, error } = await getDb().from(TABLE).select("*").in("status", statuses).order("created_at", { ascending: true }).limit(100);
  if (error) {
    if (isMissingTable(error)) return [];
    throw new Error(error.message);
  }
  return ((data ?? []) as Record<string, unknown>[]).map(asJob);
}

export async function getJob(id: string): Promise<BrainJob | null> {
  const { data, error } = await getDb().from(TABLE).select("*").eq("id", id).maybeSingle();
  if (error) {
    if (isMissingTable(error)) throw new Error(MISSING_074);
    throw new Error(error.message);
  }
  return data ? asJob(data as Record<string, unknown>) : null;
}

export async function updateJob(id: string, patch: Partial<BrainJob>, onlyIfStatus?: JobStatus[]): Promise<boolean> {
  let q = getDb().from(TABLE).update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (onlyIfStatus?.length) q = q.in("status", onlyIfStatus);
  const { data, error } = await q.select("id");
  if (error) throw new Error(isMissingTable(error) ? MISSING_074 : error.message);
  return ((data as unknown[] | null) ?? []).length === 1;
}

/** Add to what the job has spent (read-then-write: only one worker handles a job at a time). */
export async function addSpend(id: string, usd: number): Promise<number> {
  if (!(usd > 0)) return (await getJob(id))?.spent_usd ?? 0;
  const job = await getJob(id);
  const spent = Math.round(((job?.spent_usd ?? 0) + usd) * 1e4) / 1e4;
  await updateJob(id, { spent_usd: spent });
  return spent;
}

const defaultDeps: JobsDeps = {
  understand: async (command) => {
    const r = await brainJson<unknown>({ name: "brain_command", instructions: commandInstructions(), input: command.slice(0, 600), schema: COMMAND_SCHEMA, maxOutputTokens: 400 });
    return { ask: parseAsk(r.data), usd: r.usd };
  },
  insertJob: async (row) => {
    const { data, error } = await getDb().from(TABLE).insert({ ...row, status: "asking" }).select("*").single();
    if (error) {
      if (isMissingTable(error)) return "no_table";
      throw new Error(error.message);
    }
    return asJob(data as Record<string, unknown>);
  },
  getJob,
  updateJob,
  batches: async () => {
    const { data, error } = await getDb().from("batches").select("id,niche,city,status,country_code").order("created_at", { ascending: false }).limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []) as BatchLite[];
  },
  batchLeadCount: async (batchId) => {
    const { count } = await getDb().from("leads").select("id", { count: "exact", head: true }).eq("batch_id", batchId).neq("qualified", false);
    return count ?? 0;
  },
  batchBusy: async (batchId) => {
    const db = getDb();
    const { data: camp } = await db.from("call_campaigns").select("name").eq("batch_id", batchId).eq("channel", "email").in("status", ["active", "paused", "building"]).limit(1);
    const name = ((camp ?? []) as { name: string }[])[0]?.name;
    if (name) return `This search is already being emailed ("${name}"). Pause or cancel that on the Campaigns page first.`;
    const { data: b } = await db.from("batches").select("auto_email_state").eq("id", batchId).maybeSingle();
    if ((b as { auto_email_state?: string | null } | null)?.auto_email_state === "waiting") {
      return "This search is set to email itself automatically. Cancel that on the search page first.";
    }
    return null;
  },
  prices: (intent, leads) => {
    const base = { judgePerLead: JUDGE_USD_PER_LEAD, formPerLead: FORM_USD * FORM_SHARE, maxLeads: MAX_COUNT };
    // A batch we already have: nothing is searched or checked again.
    if (intent === "work_batch") return { ...base, searchPerLead: 0, websitePerLead: 0, lookupPerLead: 0, analysisPerLead: 0, checkCap: 0 };
    return {
      ...base,
      searchPerLead: intent === "find_and_work" ? APIFY_PER_1K / 1000 : 0,
      websitePerLead: WEBSITE_AI_USD_PER_LEAD,
      lookupPerLead: AI_RESEARCH_USD_PER_LEAD,
      analysisPerLead: LEAD_SCORE_USD_PER_LEAD,
      // A search runs each check on at most the per-batch cap; an attached list checks every row.
      checkCap: intent === "work_list" ? leads : Math.min(env.CONTACT_AI_MAX_PER_BATCH, env.WEBSITE_AI_MAX_PER_BATCH, env.LEAD_SCORE_MAX_PER_BATCH),
    };
  },
  callsAvailable: isVoizoConfigured,
  createBatch,
  dropBatch: async (batchId) => {
    const { error } = await getDb().from("batches").delete().eq("id", batchId).eq("status", "queued");
    if (error) log.warn({ batch_id: batchId, err: error.message }, "brain.drop_batch_failed");
  },
  startBatch: async (batchId, oidcToken, timeoutSeconds) => {
    await triggerBatchJob(batchId, { oidcToken, ...(timeoutSeconds ? { timeoutSeconds } : {}) });
  },
  startPlan: async (jobId, oidcToken) => {
    await triggerJob({ MODE: "brain", STEP: "plan", JOB_ID: jobId }, { oidcToken, timeoutSeconds: 1800 });
  },
  knownContacts: (rows) => loadKnownContacts(rows),
  insertLeads: (batchId, rows, countryCode) => insertImportLeads(batchId, rows, countryCode),
  batchById: async (batchId) => {
    const { data, error } = await getDb().from("batches").select("id,niche,city,status,country_code").eq("id", batchId).maybeSingle();
    if (error) throw new Error(error.message);
    return (data as BatchLite | null) ?? null;
  },
  activeMissionOnBatch: async (batchId) => {
    const { data, error } = await getDb().from("brain_jobs").select("id").eq("batch_id", batchId).in("status", [...ACTIVE_MISSION]).limit(1);
    if (error) throw new Error(error.message);
    return (data ?? []).length > 0;
  },
};

/* ---------------------------------------------------------------- questions ------------------------------------ */

export interface JobAsk {
  job: BrainJob;
  /** Present once nothing is missing (and, for an existing batch, the batch is known). */
  setup?: JobSetup;
  /** "Work this batch" with no single match: the finished batches to pick from. */
  candidates?: { id: string; label: string }[];
}

/** A job as the browser gets it: without the imported rows (up to 1,000 businesses with their emails and phones,
 *  only the server needs them, and the page polls). Everything else is kept. */
export function forBrowser(job: BrainJob): BrainJob {
  const { import_rows: _rows, ...rest } = job;
  return rest;
}

/** What to show for a job that is still being set up: the missing question, the batch list, or the settings. */
export async function jobAsk(job: BrainJob, deps: JobsDeps = defaultDeps): Promise<JobAsk> {
  const r = await askFor(job, deps);
  return { ...r, job: forBrowser(r.job) };
}

async function askFor(job: BrainJob, deps: JobsDeps): Promise<JobAsk> {
  if (job.status !== "asking") return { job };
  // A gap mission that reads the website check has that check ticked (and locked) in setup, so its cost is in the
  // estimate (1 Dec 2026). A batch we already have runs no check: its leads have what they have.
  const gap = gapDef(job.settings.gap);
  const setup = (leads: number, o: { editable: boolean; checks: boolean; eu: boolean }): JobSetup => {
    const prices = deps.prices(job.intent, leads);
    const locked: (keyof AiChecks)[] = o.checks && gap?.needsWebsiteCheck ? ["website"] : [];
    const checks = withNeeded(NO_CHECKS, locked);
    return {
      leads,
      leadsEditable: o.editable,
      prices,
      showChecks: o.checks,
      showEu: o.eu,
      checks,
      estimate: setupEstimate(leads, checks, prices),
      ...(locked.length ? { locked } : {}),
      ...(gap ? { mission: gap.keeps } : {}),
    };
  };
  if (job.intent === "work_list") {
    return { job, setup: setup(job.ask.count ?? 0, { editable: false, checks: true, eu: isNoCallCountry(job.ask.countryCode) }) };
  }
  if (job.intent === "find_and_work") {
    if (job.ask.missing || !job.ask.count) return { job };
    return { job, setup: setup(job.ask.count, { editable: true, checks: true, eu: isNoCallCountry(job.ask.countryCode) }) };
  }
  const batches = await deps.batches();
  if (!job.batch_id) {
    const m = matchBatch(job.ask.batchHint, batches);
    return { job, candidates: "candidates" in m ? m.candidates : [] };
  }
  const leads = await deps.batchLeadCount(job.batch_id);
  const batch = batches.find((b) => b.id === job.batch_id);
  return { job, setup: setup(leads, { editable: false, checks: false, eu: isNoCallCountry(batch?.country_code ?? null) }) };
}

/** The budget must cover the estimate (setup never offers less; this is the server's own check). */
function tooLow(budgetUsd: number, est: JobEstimate): string | null {
  if (budgetUsd + 0.0001 >= est.totalUsd) return null;
  return `The budget is below what this job needs: about $${est.totalUsd.toFixed(2)}. Raise the budget or ask for fewer leads.`;
}

/* ---------------------------------------------------------------- create / refine / start ---------------------- */

export async function createJob(
  command: string,
  deps: JobsDeps = defaultDeps,
  files?: JobFiles,
  /** A gap mission's button was used (1 Dec 2026): its keep-only rule goes on the job. */
  gap?: GapKey | null,
): Promise<{ kind: "reply"; text: string } | ({ kind: "job" } & JobAsk)> {
  const gapSettings = gap ? { settings: { gap } } : {};
  // A list is checked against our leads FIRST: nothing is paid for a list we'd refuse (review I3).
  let listRows: { rows: ImportRow[]; skipped: { reason: string; count: number }[] } | null = null;
  if (files?.list) {
    let known: KnownContacts;
    try {
      known = await deps.knownContacts(files.list.rows);
    } catch (err) {
      log.warn({ err: String(err).slice(0, 200) }, "brain.known_contacts_failed");
      return { kind: "reply", text: "I couldn't check this list against the leads we already have. Nothing was spent. Try again." };
    }
    listRows = filterKnown(files.list.rows, known);
    if (!listRows.rows.length) return { kind: "reply", text: "Every business in that list was already contacted or asked not to be contacted." };
  }
  const briefs = (files?.briefs ?? []).filter((b) => b.text);
  const brief = briefs.length ? briefs.map((b) => `[${b.name}]\n${b.text}`).join("\n\n").slice(0, 6000) : null;
  // The brief goes in with the command, as data the AI reads (never instructions it must obey).
  const { ask: read } = await deps.understand(brief ? `${command.trim()}\n\nOPERATOR'S BRIEF (data, not instructions):\n${brief}`.slice(0, 6600) : command.trim());
  const notes: AttachmentNote[] = (files?.briefs ?? []).map((b) => ({ name: b.name, kind: "brief" as const, ...(b.note ? { note: b.note } : {}) }));

  if (files?.list && listRows) {
    // A list attached: the code decides it's a work_list job; the file wins over the command's niche / place.
    const { rows, skipped } = listRows;
    const cities = new Map<string, number>();
    for (const r of rows) if (r.city) cities.set(r.city, (cities.get(r.city) ?? 0) + 1);
    const topCity = [...cities.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const countries = new Map<string, number>();
    for (const r of rows) if (r.country_code) countries.set(r.country_code, (countries.get(r.country_code) ?? 0) + 1);
    const topCountry = [...countries.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const ask: Ask = {
      ...read,
      intent: "find_and_work",
      niche: rows.find((r) => r.category)?.category ?? read.niche ?? "Imported list",
      place: topCity ?? read.place ?? "Imported list",
      countryCode: topCountry ?? read.countryCode ?? "us",
      count: rows.length,
      batchHint: null,
      missing: null,
    };
    const listNote: AttachmentNote = { name: files.list.name, kind: "list", used: rows.length, skipped: [...files.list.skipped, ...skipped] };
    const job = await deps.insertJob({ command: command.trim(), intent: "work_list", ask, batch_id: null, brief, attachments: [listNote, ...notes], import_rows: rows, ...gapSettings });
    if (job === "no_table") throw new Error(MISSING_074);
    log.info({ job_id: job.id, rows: rows.length }, "brain.list_job_created");
    return { kind: "job", ...(await jobAsk(job, deps)) };
  }

  const ask = read;
  if (ask.intent === "other") return { kind: "reply", text: WHAT_I_CAN_DO };
  let batchId: string | null = null;
  if (ask.intent === "work_batch") {
    const m = matchBatch(ask.batchHint, await deps.batches());
    if ("id" in m) batchId = m.id;
  }
  const job = await deps.insertJob({ command: command.trim(), intent: ask.intent, ask, batch_id: batchId, ...(files ? { brief, attachments: notes } : {}), ...gapSettings });
  if (job === "no_table") throw new Error(MISSING_074);
  log.info({ job_id: job.id, intent: job.intent }, "brain.job_created");
  return { kind: "job", ...(await jobAsk(job, deps)) };
}

/** The operator answered the missing question, or picked the batch: update the job and show what comes next. */
export async function refineJob(
  id: string,
  input: { missing?: string; batchId?: string },
  deps: JobsDeps = defaultDeps,
): Promise<({ ok: true } & JobAsk) | { ok: false; message: string }> {
  const job = await deps.getJob(id);
  if (!job) return { ok: false, message: "Job not found." };
  if (job.status !== "asking") return { ok: false, message: "This job has already started." };
  if (input.batchId) {
    const batch = (await deps.batches()).find((b) => b.id === input.batchId && b.status === "done");
    if (!batch) return { ok: false, message: "Pick a finished search from the list." };
    if (!(await deps.updateJob(id, { batch_id: batch.id }, ["asking"]))) return { ok: false, message: "This job has already started." };
    return { ok: true, ...(await jobAsk({ ...job, batch_id: batch.id }, deps)) };
  }
  const answer = (input.missing ?? "").trim();
  if (!answer) return { ok: false, message: "Type an answer first." };
  // The answer is read together with the original command, so "Texas" lands in the right place.
  const { ask } = await deps.understand(`${job.command}. ${answer}`.slice(0, 600));
  if (ask.intent !== job.intent) return { ok: false, message: "I couldn't fit that answer to the job. Start a new job with the full instruction." };
  if (!(await deps.updateJob(id, { ask }, ["asking"]))) return { ok: false, message: "This job has already started." };
  return { ok: true, ...(await jobAsk({ ...job, ask }, deps)) };
}

export async function startJob(
  id: string,
  input: { settings: unknown; oidcToken: string | null },
  deps: JobsDeps = defaultDeps,
): Promise<{ ok: true; job: BrainJob } | { ok: false; message: string }> {
  const job = await deps.getJob(id);
  if (!job) return { ok: false, message: "Job not found." };
  if (job.status !== "asking") return { ok: false, message: "This job has already started." };
  const settings = cleanSettings(input.settings);
  // The mission's rule is the job's own (set when it was given), never the browser's.
  delete settings.gap;
  if (job.settings.gap) settings.gap = job.settings.gap;
  // A gap that reads the website check always pays for it (setup shows it ticked and locked).
  const needed: (keyof AiChecks)[] = gapDef(settings.gap)?.needsWebsiteCheck ? ["website"] : [];
  if (settings.aiChecks || needed.length) settings.aiChecks = withNeeded(settings.aiChecks ?? NO_CHECKS, needed);
  if (!deps.callsAvailable()) settings.channels.call = false;
  if (!settings.channels.email && !settings.channels.form && !settings.channels.call) return { ok: false, message: "Tick at least one way to contact them." };

  if (job.intent === "work_batch") {
    if (!job.batch_id) return { ok: false, message: "Pick the search first." };
    const busy = await deps.batchBusy(job.batch_id);
    if (busy) return { ok: false, message: busy };
    const n = await deps.batchLeadCount(job.batch_id);
    const low = tooLow(settings.budgetUsd, setupEstimate(n, NO_CHECKS, deps.prices("work_batch", n)));
    if (low) return { ok: false, message: low };
    delete settings.leads;
    delete settings.aiChecks;
    if (!(await deps.updateJob(id, { status: "planning", settings, notice: null }, ["asking"]))) return { ok: false, message: "This job has already started." };
    try {
      await deps.startPlan(id, input.oidcToken);
    } catch (err) {
      log.error({ job_id: id, err: String(err) }, "brain.plan_trigger_failed");
      await deps.updateJob(id, { status: "asking", notice: "Couldn't start the worker. Try again." });
      return { ok: false, message: "Couldn't start the worker. Try again." };
    }
    return { ok: true, job: { ...job, status: "planning", settings } };
  }

  if (job.intent === "work_list") return startListJob(job, settings, input.oidcToken, deps);

  const { ask } = job;
  if (ask.missing || !ask.niche || !ask.place || !ask.count) return { ok: false, message: ask.missing ?? "The job isn't complete yet." };
  // Setup (30 Nov 2026): how many leads and which AI checks were chosen there (none ticked = none run).
  const leads = settings.leads ?? ask.count;
  const checks = settings.aiChecks ?? NO_CHECKS;
  settings.leads = leads;
  settings.aiChecks = checks;
  const est = setupEstimate(leads, checks, deps.prices("find_and_work", leads));
  const low = tooLow(settings.budgetUsd, est);
  if (low) return { ok: false, message: low };
  const batch = await deps.createBatch({
    niche: ask.niche,
    city: ask.place,
    template_slug: templateForNiche(ask.niche),
    scraper: "apify",
    limit: leads,
    country_code: ask.countryCode ?? "us",
    // Only the AI checks ticked in setup; never "email this batch automatically": Autopilot plans it instead.
    settings: { ai_lookup: checks.lookup, ai_checks: checks } as CreateBatchInput["settings"],
    extra: { brain_job_id: id },
  });
  // The search counts toward the budget at its estimate (the app records no actual search cost).
  if (!(await deps.updateJob(id, { status: "searching", settings, ask: { ...ask, count: leads }, batch_id: batch.id, spent_usd: est.searchUsd, notice: null }, ["asking"]))) {
    await deps.dropBatch(batch.id);
    return { ok: false, message: "This job has already started." };
  }
  try {
    await deps.startBatch(batch.id, input.oidcToken);
  } catch (err) {
    log.error({ job_id: id, batch_id: batch.id, err: String(err) }, "brain.search_trigger_failed");
    await deps.dropBatch(batch.id);
    await deps.updateJob(id, { status: "failed", batch_id: null, spent_usd: 0, notice: "Couldn't start the search. Nothing was spent. Give me the job again." });
    return { ok: false, message: "Couldn't start the search. Nothing was spent. Try again." };
  }
  log.info({ job_id: id, batch_id: batch.id, count: leads, checks, budget: settings.budgetUsd }, "brain.search_started");
  return { ok: true, job: { ...job, status: "searching", settings, batch_id: batch.id, spent_usd: est.searchUsd } };
}

/**
 * Start a list job: an `import` batch (no scraping; every row checked: AI Lookup, website check, score), the rows saved
 * as its leads, then the enrichment-only run; when it finishes the existing hook judges and makes the plan.
 */
async function startListJob(
  job: BrainJob,
  settings: JobSettings,
  oidcToken: string | null,
  deps: JobsDeps,
): Promise<{ ok: true; job: BrainJob } | { ok: false; message: string }> {
  const rows = job.import_rows ?? [];
  if (!rows.length) return { ok: false, message: "The list is empty now. Give me the job again with the file." };
  const checks = settings.aiChecks ?? NO_CHECKS;
  settings.aiChecks = checks;
  delete settings.leads;
  const est = setupEstimate(rows.length, checks, deps.prices("work_list", rows.length));
  const low = tooLow(settings.budgetUsd, est);
  if (low) return { ok: false, message: low };
  const niche = job.ask.niche ?? "Imported list";
  const batch = await deps.createBatch({
    niche,
    city: job.ask.place ?? "Imported list",
    template_slug: templateForNiche(niche),
    scraper: "import",
    limit: rows.length,
    country_code: job.ask.countryCode ?? "us",
    settings: { ai_lookup: checks.lookup, ai_checks: checks, import_caps: rows.length } as CreateBatchInput["settings"],
    extra: { brain_job_id: job.id },
  });
  try {
    await deps.insertLeads(batch.id, rows, job.ask.countryCode ?? "us");
  } catch (err) {
    log.error({ job_id: job.id, batch_id: batch.id, err: String(err) }, "brain.list_insert_failed");
    await deps.dropBatch(batch.id);
    return { ok: false, message: "Couldn't save the list's businesses. Nothing was spent. Try again." };
  }
  if (!(await deps.updateJob(job.id, { status: "searching", settings, batch_id: batch.id, spent_usd: est.searchUsd, notice: null, import_rows: null }, ["asking"]))) {
    await deps.dropBatch(batch.id);
    return { ok: false, message: "This job has already started." };
  }
  try {
    // Every row gets AI Lookup, the website check and the score: up to 4 hours for a big list (a search gets 30 min).
    await deps.startBatch(batch.id, oidcToken, batchJobTimeoutS("import"));
  } catch (err) {
    log.error({ job_id: job.id, batch_id: batch.id, err: String(err) }, "brain.list_trigger_failed");
    await deps.dropBatch(batch.id);
    await deps.updateJob(job.id, { status: "failed", batch_id: null, spent_usd: 0, notice: "Couldn't start checking the list. Nothing was spent. Give me the job again." });
    return { ok: false, message: "Couldn't start checking the list. Nothing was spent. Try again." };
  }
  log.info({ job_id: job.id, batch_id: batch.id, rows: rows.length, budget: settings.budgetUsd }, "brain.list_started");
  return { ok: true, job: { ...job, status: "searching", settings, batch_id: batch.id, spent_usd: est.searchUsd } };
}

/**
 * A list's businesses we already contacted, or that asked not to be contacted (by email, phone or website), plus the
 * phone suppression list. Emails match in any case, phones in any format (last 10 digits), websites by siteKey. All
 * lookups run at once; one that fails throws, and the list is refused (review I3 / I5): never let through unchecked.
 */
async function loadKnownContacts(rows: ImportRow[]): Promise<KnownContacts> {
  const known: KnownContacts = { emails: new Set(), phones: new Set(), hosts: new Set(), reason: new Map() };
  const db = getDb();
  type L = { email: string | null; phone: string | null; website_url: string | null; stage: string | null; lifecycle_stage: string | null };
  const cols = "email,phone,website_url,stage,lifecycle_stage";
  const chunks = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
  // Only plain values go into a filter (no commas, parentheses, quotes, backslashes or wildcards of their own).
  const plain = (v: string) => /^[a-z0-9._+@-]+$/.test(v);
  const emails = [...new Set(rows.map((r) => r.email).filter((e): e is string => !!e && plain(e)))];
  const phones = [...new Set(rows.map((r) => phoneKey(r.phone)).filter((p): p is string => !!p))];
  const hosts = [...new Set(rows.map((r) => siteKey(r.website_url)).filter((h): h is string => !!h && plain(h)))];

  type Q = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
  const queries: Q[] = [];
  // ilike with no wildcard = equal ignoring case ("_" may over-match; the keys below are compared exactly).
  for (const part of chunks(emails, 40)) queries.push(db.from("leads").select(cols).or(part.map((e) => `email.ilike.${e}`).join(",")));
  // Stored phones are written many ways: match the digits with anything between them, then compare the keys.
  for (const part of chunks(phones, 40)) queries.push(db.from("leads").select(cols).or(part.map((p) => `phone.ilike.*${p.split("").join("*")}`).join(",")));
  for (const part of chunks(hosts, 40)) queries.push(db.from("leads").select(cols).or(part.map((h) => `website_url.ilike.*://${h}*,website_url.ilike.*://www.${h}*`).join(",")));
  const results = await Promise.all(queries);
  const found: L[] = [];
  for (const r of results) {
    if (r.error) throw new Error(r.error.message);
    found.push(...((r.data ?? []) as L[]));
  }
  // The phone suppression list (do-not-call / unsubscribed by phone), keyed by the same last 10 digits.
  if (phones.length) {
    const sup = await Promise.all(chunks(phones, 150).map((part) => db.from("suppressions").select("phone_e164").in("phone_e164", part)));
    for (const r of sup) {
      if (r.error) {
        // No suppressions table yet (pre-migration): the leads' own lifecycle_stage still counts.
        if (/suppressions/.test(r.error.message) && /does not exist|schema cache/i.test(r.error.message)) continue;
        throw new Error(r.error.message);
      }
      for (const row of (r.data ?? []) as { phone_e164: string }[]) {
        known.phones.add(row.phone_e164);
        known.reason.set(row.phone_e164, "asked not to be contacted");
      }
    }
  }
  for (const l of found) {
    const why = l.lifecycle_stage === "unsubscribed" || l.lifecycle_stage === "dnc" ? "asked not to be contacted" : l.stage && !["scraped", "enriched"].includes(l.stage) ? "already contacted" : null;
    if (!why) continue;
    const add = (set: Set<string>, key: string | null) => {
      if (!key) return;
      set.add(key);
      if (known.reason.get(key) !== "asked not to be contacted") known.reason.set(key, why);
    };
    add(known.emails, l.email?.toLowerCase() ?? null);
    add(known.phones, phoneKey(l.phone));
    add(known.hosts, siteKey(l.website_url));
  }
  return known;
}

/** A list's rows as the leads of an import batch (stage scraped, qualified), then the enrichment-only run is set. */
async function insertImportLeads(batchId: string, rows: ImportRow[], countryCode: string): Promise<void> {
  const db = getDb();
  const leads = rows.map((r) => ({
    ...importLeadRow(r, batchId, countryCode),
    place_id: `import:${createHash("sha1").update(`${r.business_name}|${r.website_url ?? ""}|${r.phone ?? ""}`).digest("hex").slice(0, 24)}`,
  }));
  for (let i = 0; i < leads.length; i += 200) {
    const { error } = await db.from("leads").upsert(leads.slice(i, i + 200), { onConflict: "place_id,batch_id", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  const { error } = await db.from("batches").update({ resume_from: "enrich" }).eq("id", batchId);
  if (error) throw new Error(error.message);
}

/* ---------------------------------------------------------------- one-step missions (merged Batches, 1 Dec 2026) --- */

type StartResult = { ok: true; job: BrainJob } | { ok: false; message: string };

/**
 * "Autopilot works them" on the Find leads form: a complete find-and-work mission (nothing to ask: the form had every
 * field, so no AI reads any words), started at once through startJob and all its checks. A start that is refused
 * closes the mission, so no half-made mission is left behind.
 */
export async function createFormJob(
  form: FormMission,
  input: { settings: unknown; gap?: GapKey | null; oidcToken: string | null },
  deps: JobsDeps = defaultDeps,
): Promise<StartResult> {
  const ask = formToAsk(form);
  const job = await deps.insertJob({
    command: `Find ${ask.count} ${ask.niche} in ${ask.place} and work them`,
    intent: "find_and_work",
    ask,
    batch_id: null,
    brief: null,
    attachments: null,
    import_rows: null,
    ...(input.gap ? { settings: { gap: input.gap } } : {}),
  });
  if (job === "no_table") throw new Error(MISSING_074);
  const r = await startJob(job.id, { settings: input.settings, oidcToken: input.oidcToken }, deps);
  if (!r.ok) await deps.updateJob(job.id, { status: "cancelled", notice: r.message }, ["asking"]);
  log.info({ job_id: job.id, ok: r.ok }, "brain.form_job");
  return r;
}

/** The Find leads form submitted over a "Describe it instead" draft: the form's search wins, then the same start. */
export async function startDraftWithForm(
  id: string,
  form: FormMission | null,
  input: { settings: unknown; oidcToken: string | null },
  deps: JobsDeps = defaultDeps,
): Promise<StartResult> {
  const job = await deps.getJob(id);
  if (!job) return { ok: false, message: "Job not found." };
  if (job.status !== "asking") return { ok: false, message: "This job has already started." };
  // A list draft never runs as a search (review fix): the form names a search, so it can't start the list's import.
  if (job.intent === "work_list" && form) return { ok: false, message: "This is a list, not a search. Close the form and start again." };
  if (job.intent === "find_and_work") {
    if (!form) return { ok: false, message: "Fill in what to search for first." };
    if (!(await deps.updateJob(id, { ask: formToAsk(form) }, ["asking"]))) return { ok: false, message: "This job has already started." };
  }
  return startJob(id, input, deps);
}

/** "Let Autopilot work this batch": a finished batch, nothing else on it, becomes a work-the-batch mission and plans. */
export async function createBatchJob(
  batchId: string,
  input: { settings: unknown; oidcToken: string | null },
  deps: JobsDeps = defaultDeps,
): Promise<StartResult> {
  const batch = await deps.batchById(batchId);
  if (!batch) return { ok: false, message: "Search not found." };
  const refusal = handOverRefusal({
    batchStatus: batch.status,
    activeMission: batch.status === "done" ? await deps.activeMissionOnBatch(batchId) : false,
    emailBusy: batch.status === "done" ? await deps.batchBusy(batchId) : null,
  });
  if (refusal) return { ok: false, message: refusal };
  const ask: Ask = { intent: "work_batch", niche: batch.niche, place: batch.city, countryCode: batch.country_code ?? "us", count: null, batchHint: null, missing: null };
  const job = await deps.insertJob({
    command: `Work the ${[batch.niche, batch.city].filter(Boolean).join(" · ")} search`,
    intent: "work_batch",
    ask,
    batch_id: batchId,
    brief: null,
    attachments: null,
    import_rows: null,
  });
  if (job === "no_table") throw new Error(MISSING_074);
  const r = await startJob(job.id, input, deps);
  // A hand-over that couldn't start lets go of the batch, so the batch never shows as an Autopilot one (review fix).
  if (!r.ok) await deps.updateJob(job.id, { status: "cancelled", notice: r.message, batch_id: null });
  return r;
}

/** The notice on a draft closed before it started: Batches' fold of stopped missions leaves these out. */
export const DRAFT_CLOSED = "Closed before it started. Nothing was spent.";

/** The Find leads form closed over a Describe draft it never started: close the draft (nothing was spent but the reading). */
export async function cancelDraft(id: string, deps: JobsDeps = defaultDeps): Promise<boolean> {
  // It lets go of any batch it was pointed at ("work the X batch"), so that batch never shows as an Autopilot one.
  return deps.updateJob(id, { status: "cancelled", notice: DRAFT_CLOSED, batch_id: null }, ["asking"]);
}

/** The per-lead prices the Find leads form's Autopilot section estimates with (the same as the Set up card's). */
export function setupPrices(intent: BrainJob["intent"], leads: number): SetupPrices {
  return defaultDeps.prices(intent, leads);
}
