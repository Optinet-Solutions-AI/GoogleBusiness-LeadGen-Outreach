/**
 * jobs.test.ts — Brain jobs: a command becomes a job (or a plain reply), the questions, and the gates before it starts.
 *
 * Inputs:  fake deps (no db, no OpenAI, no Cloud Run)
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";
import { MISSING_074, cancelDraft, createBatchJob, createFormJob, createJob, forBrowser, isMissingTable, refineJob, startDraftWithForm, startJob, type BrainJob, type JobsDeps } from "./jobs";
import { WHAT_I_CAN_DO, type Ask } from "./command";
import { DEFAULT_SETTINGS } from "./rules";
import { NO_CHECKS, type SetupPrices } from "./setup";

// 100 leads: search 0.96, picking 1.00, contact forms 4.00 → 5.96 with no AI check.
const PRICES: SetupPrices = { searchPerLead: 0.0096, judgePerLead: 0.01, formPerLead: 0.04, websitePerLead: 0.01, lookupPerLead: 0.02, analysisPerLead: 0.005, checkCap: 100, maxLeads: 300 };
import type { ImportRow } from "./attachments";
import { batchCap, batchTimeBudgetMs } from "@/lib/batch-settings";

const ASK: Ask = { intent: "find_and_work", niche: "plumbers", place: "Texas", countryCode: "us", count: 100, batchHint: null, missing: null };
const job = (over: Partial<BrainJob> = {}): BrainJob => ({
  id: "J1", command: "Get me 100 plumbers in Texas and work them", intent: "find_and_work", status: "asking", ask: ASK, settings: DEFAULT_SETTINGS,
  batch_id: null, email_campaign_id: null, spent_usd: 0, notice: null, approved_at: null, created_at: "2026-11-26T10:00:00Z", updated_at: "2026-11-26T10:00:00Z", ...over,
});

function deps(over: Partial<JobsDeps> = {}): JobsDeps {
  let stored: BrainJob | null = null;
  return {
    understand: vi.fn(async () => ({ ask: ASK, usd: 0.001 })),
    insertJob: vi.fn(async (row) => (stored = job(row))),
    getJob: vi.fn(async () => stored ?? job()),
    updateJob: vi.fn(async (_id, patch) => {
      stored = { ...(stored ?? job()), ...patch };
      return true;
    }),
    batches: vi.fn(async () => [{ id: "B1", niche: "dentists", city: "Austin, TX", status: "done", country_code: "us" }]),
    batchLeadCount: vi.fn(async () => 40),
    batchBusy: vi.fn(async () => null),
    prices: (intent) => (intent === "find_and_work" ? PRICES : { ...PRICES, searchPerLead: 0, ...(intent === "work_batch" ? { websitePerLead: 0, lookupPerLead: 0, analysisPerLead: 0 } : {}) }),
    callsAvailable: () => true,
    createBatch: vi.fn(async () => ({ id: "B9" })),
    dropBatch: vi.fn(async () => {}),
    startBatch: vi.fn(async () => {}),
    startPlan: vi.fn(async () => {}),
    knownContacts: vi.fn(async () => ({ emails: new Set<string>(), phones: new Set<string>(), hosts: new Set<string>(), reason: new Map<string, string>() })),
    insertLeads: vi.fn(async () => {}),
    activeMissionOnBatch: vi.fn(async () => false),
    batchById: vi.fn(async (id: string) => (id === "B1" ? { id: "B1", niche: "dentists", city: "Austin, TX", status: "done", country_code: "us" } : null)),
    ...over,
  };
}

describe("createJob", () => {
  it("answers anything it can't do with the fixed reply, and makes no job", async () => {
    const d = deps({ understand: vi.fn(async () => ({ ask: { ...ASK, intent: "other" as const }, usd: 0 })) });
    expect(await createJob("what's the weather", d)).toEqual({ kind: "reply", text: WHAT_I_CAN_DO });
    expect(d.insertJob).not.toHaveBeenCalled();
  });

  it("makes a job in 'asking' with the setup and the estimate", async () => {
    const d = deps();
    const r = await createJob("Get me 100 plumbers in Texas and work them", d);
    if (r.kind !== "job") throw new Error("expected a job");
    expect(r.job).toMatchObject({ status: "asking", intent: "find_and_work" });
    // search 0.96 + picking 100 x 1c + forms 100 x 4c = 5.96, no AI check ticked
    expect(r.setup).toMatchObject({ leads: 100, leadsEditable: true, showChecks: true, showEu: false, checks: NO_CHECKS });
    expect(r.setup!.estimate).toEqual({ searchUsd: 0.96, judgeUsd: 1, formsUsd: 4, totalUsd: 5.96 });
    expect("questions" in r).toBe(false);
    expect(d.createBatch).not.toHaveBeenCalled();
  });

  it("asks for what is missing before any question, and starts nothing", async () => {
    const d = deps({ understand: vi.fn(async () => ({ ask: { ...ASK, place: null, missing: "Which city or state should I search in?" }, usd: 0 })) });
    const r = await createJob("Get me 100 plumbers", d);
    if (r.kind !== "job") throw new Error("expected a job");
    expect(r.job.ask.missing).toBe("Which city or state should I search in?");
    expect(r.setup).toBeUndefined();
  });

  it("matches 'work this batch' to the finished batch, or offers a list", async () => {
    const d = deps({ understand: vi.fn(async () => ({ ask: { ...ASK, intent: "work_batch" as const, niche: null, place: null, count: null, batchHint: "Austin dentists" }, usd: 0 })) });
    const r = await createJob("Work the Austin dentists batch", d);
    if (r.kind !== "job") throw new Error("expected a job");
    expect(r.job).toMatchObject({ intent: "work_batch", batch_id: "B1" });
    expect(r.setup).toMatchObject({ leads: 40, leadsEditable: false, showChecks: false });
    expect(r.setup!.estimate).toMatchObject({ searchUsd: 0, judgeUsd: 0.4 });
    const none = deps({
      understand: vi.fn(async () => ({ ask: { ...ASK, intent: "work_batch" as const, batchHint: "miami lawyers" }, usd: 0 })),
    });
    const r2 = await createJob("Work the Miami lawyers batch", none);
    if (r2.kind !== "job") throw new Error("expected a job");
    expect(r2.job.batch_id).toBeNull();
    expect(r2.candidates).toEqual([{ id: "B1", label: "dentists · Austin, TX" }]);
    expect(r2.setup).toBeUndefined();
  });

  it("says to run 074 when the tables are missing", async () => {
    const d = deps({ insertJob: vi.fn(async () => "no_table" as const) });
    await expect(createJob("Get me 100 plumbers in Texas", d)).rejects.toThrow(MISSING_074);
  });
});

describe("gap missions (1 Dec 2026)", () => {
  it("the button's rule goes on the job; setup ticks and locks the website check, priced in the estimate", async () => {
    const d = deps();
    const r = await createJob("Find 50 plumbers in Austin, TX with no website but good Google reviews", d, undefined, "no_site_good_reviews");
    if (r.kind !== "job") throw new Error("expected a job");
    expect(d.insertJob).toHaveBeenCalledWith(expect.objectContaining({ settings: { gap: "no_site_good_reviews" } }));
    expect(r.setup).toMatchObject({ checks: { website: true, lookup: false, analysis: false }, locked: ["website"], mission: expect.stringContaining("no website") });
    // 100 leads: search 0.96 + website checks 100 x 1c = 1.96, picking 1.00, forms 4.00 → 6.96
    expect(r.setup!.estimate.totalUsd).toBe(6.96);
  });

  it("a rule that doesn't read the website check locks nothing", async () => {
    const r = await createJob("Find 50 restaurants in Phoenix with a low Google rating", deps(), undefined, "low_rating");
    if (r.kind !== "job") throw new Error("expected a job");
    expect(r.setup).toMatchObject({ checks: NO_CHECKS, mission: expect.stringContaining("under 4.0") });
    expect(r.setup!.locked).toBeUndefined();
  });

  it("start keeps the job's own rule (never the browser's) and always pays for the website check it needs", async () => {
    const d = deps({ getJob: vi.fn(async () => job({ settings: { ...DEFAULT_SETTINGS, gap: "old_site_busy" } })) });
    const r = await startJob("J1", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 20, gap: "low_rating", aiChecks: NO_CHECKS }, oidcToken: null }, d);
    expect(r).toMatchObject({ ok: true });
    const input = (d.createBatch as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(input.settings.ai_checks).toEqual({ website: true, lookup: false, analysis: false });
    const patch = (d.updateJob as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(patch.settings.gap).toBe("old_site_busy");
  });
});

describe("refineJob", () => {
  it("adds the missing answer to the command and understands it again", async () => {
    const d = deps({ getJob: vi.fn(async () => job({ ask: { ...ASK, place: null, missing: "Which city or state should I search in?" } })) });
    const r = await refineJob("J1", { missing: "Texas" }, d);
    expect(d.understand).toHaveBeenCalledWith("Get me 100 plumbers in Texas and work them. Texas");
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.setup).toBeDefined();
  });

  it("takes the batch picked from the list (finished ones only)", async () => {
    const d = deps({ getJob: vi.fn(async () => job({ intent: "work_batch", ask: { ...ASK, intent: "work_batch" } })) });
    expect(await refineJob("J1", { batchId: "B1" }, d)).toMatchObject({ ok: true });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ batch_id: "B1" }), ["asking"]);
    expect(await refineJob("J1", { batchId: "NOPE" }, d)).toMatchObject({ ok: false });
  });
});

describe("startJob", () => {
  it("refuses a budget below the estimate, with the number", async () => {
    const d = deps();
    const r = await startJob("J1", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 1 }, oidcToken: null }, d);
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.message).toMatch(/\$5\.96/);
    expect(d.createBatch).not.toHaveBeenCalled();
  });

  it("setup (30 Nov 2026): the leads and the AI checks chosen there go to the search", async () => {
    const d = deps();
    // 10 leads: search 0.096 + AI Lookup 0.20 = 0.30, picking 0.10, forms 0.40 → 0.80
    const r = await startJob("J1", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 1, leads: 10, aiChecks: { lookup: true, website: false, analysis: true } }, oidcToken: null }, d);
    expect(r).toMatchObject({ ok: true });
    const input = (d.createBatch as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(input.limit).toBe(10);
    expect(input.settings).toEqual({ ai_lookup: true, ai_checks: { website: false, lookup: true, analysis: false } });
    const patch = (d.updateJob as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(patch.spent_usd).toBe(0.3);
    expect(patch.ask.count).toBe(10);
    expect(patch.settings.aiChecks).toEqual({ website: false, lookup: true, analysis: false });
  });

  it("setup: a budget below what the chosen leads and checks need starts nothing", async () => {
    const d = deps();
    const r = await startJob("J1", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 1, leads: 50 }, oidcToken: null }, d); // 50 leads need about $2.98
    expect(r).toMatchObject({ ok: false });
    expect(d.createBatch).not.toHaveBeenCalled();
  });

  it("setup: a batch we already have needs a budget for picking its leads", async () => {
    const d = deps({ getJob: vi.fn(async () => job({ intent: "work_batch", batch_id: "B1", ask: { ...ASK, intent: "work_batch" } })) });
    // 40 leads: picking 0.40 + forms 1.60 = 2.00
    expect(await startJob("J1", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 1 }, oidcToken: null }, d)).toMatchObject({ ok: false });
    expect(d.startPlan).not.toHaveBeenCalled();
  });

  it("starts the search: one tagged batch, never auto-emailed, the estimate counted as spent", async () => {
    const d = deps();
    const r = await startJob("J1", { settings: DEFAULT_SETTINGS, oidcToken: "tok" }, d);
    expect(r).toMatchObject({ ok: true });
    expect(d.createBatch).toHaveBeenCalledOnce();
    const input = (d.createBatch as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(input).toMatchObject({ niche: "plumbers", city: "Texas", scraper: "apify", limit: 100, country_code: "us", extra: { brain_job_id: "J1" } });
    // No AI check unless ticked in setup (operator, 30 Nov 2026).
    expect(input.settings).toEqual({ ai_lookup: false, ai_checks: NO_CHECKS });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "searching", batch_id: "B9", spent_usd: 0.96 }), ["asking"]);
    expect(d.startBatch).toHaveBeenCalledWith("B9", "tok");
  });

  it("never starts twice (a second click finds the job no longer asking)", async () => {
    const d = deps({ updateJob: vi.fn(async () => false) });
    expect(await startJob("J1", { settings: DEFAULT_SETTINGS, oidcToken: null }, d)).toMatchObject({ ok: false });
    expect(d.startBatch).not.toHaveBeenCalled();
    expect(d.dropBatch).toHaveBeenCalledWith("B9");
  });

  it("a search that can't start leaves a failed job and no batch", async () => {
    const d = deps({ startBatch: vi.fn(async () => { throw new Error("cloud run down"); }) });
    expect(await startJob("J1", { settings: DEFAULT_SETTINGS, oidcToken: null }, d)).toMatchObject({ ok: false });
    expect(d.dropBatch).toHaveBeenCalledWith("B9");
    expect(d.updateJob).toHaveBeenLastCalledWith("J1", expect.objectContaining({ status: "failed" }));
  });

  it("won't start while something is still missing", async () => {
    const d = deps({ getJob: vi.fn(async () => job({ ask: { ...ASK, place: null, missing: "Which city?" } })) });
    expect(await startJob("J1", { settings: DEFAULT_SETTINGS, oidcToken: null }, d)).toMatchObject({ ok: false });
  });

  it("switches calls off when calling isn't connected, whatever the browser sent", async () => {
    const d = deps({ callsAvailable: () => false });
    await startJob("J1", { settings: DEFAULT_SETTINGS, oidcToken: null }, d);
    const patch = (d.updateJob as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(patch.settings.channels.call).toBe(false);
  });

  it("works an existing batch: straight to planning, no search", async () => {
    const d = deps({ getJob: vi.fn(async () => job({ intent: "work_batch", batch_id: "B1", ask: { ...ASK, intent: "work_batch" } })) });
    expect(await startJob("J1", { settings: DEFAULT_SETTINGS, oidcToken: "tok" }, d)).toMatchObject({ ok: true });
    expect(d.createBatch).not.toHaveBeenCalled();
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "planning" }), ["asking"]);
    expect(d.startPlan).toHaveBeenCalledWith("J1", "tok");
  });

  it("refuses a batch that is already being emailed", async () => {
    const d = deps({
      getJob: vi.fn(async () => job({ intent: "work_batch", batch_id: "B1" })),
      batchBusy: vi.fn(async () => 'This search is already being emailed ("Batch email · dentists"). Pause or cancel that first.'),
    });
    const r = await startJob("J1", { settings: DEFAULT_SETTINGS, oidcToken: null }, d);
    expect(r).toMatchObject({ ok: false });
    expect(d.startPlan).not.toHaveBeenCalled();
  });
});

describe("a job from an attached list or brief (27 Nov 2026)", () => {
  const row = (n: number): ImportRow => ({ business_name: `Biz ${n}`, website_url: null, email: `b${n}@x.com`, phone: null, address: null, city: "Austin", category: "Dentist", country_code: "us" });
  const files = (rows: ImportRow[], briefs: { name: string; text: string | null; note?: string }[] = []) => ({
    list: { name: "dentists.csv", rows, skipped: [{ reason: "no business name", count: 2 }] },
    briefs,
    usd: 0.01,
  });

  it("a list makes a work_list job with its rows, the brief and what was used", async () => {
    const d = deps();
    const r = await createJob("Work these and pitch the AI receptionist", d, files([row(1), row(2), row(3)], [{ name: "offer.pdf", text: "AI receptionist, $99 a month." }]));
    expect(r.kind).toBe("job");
    const inserted = (d.insertJob as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(inserted).toMatchObject({ intent: "work_list", import_rows: [row(1), row(2), row(3)] });
    expect(inserted.ask).toMatchObject({ count: 3, place: "Austin" });
    expect(inserted.brief).toContain("AI receptionist, $99 a month.");
    expect(inserted.attachments).toEqual([
      { name: "dentists.csv", kind: "list", used: 3, skipped: [{ reason: "no business name", count: 2 }] },
      { name: "offer.pdf", kind: "brief" },
    ]);
    // The brief goes into the AI's reading of the command, as data.
    expect((d.understand as ReturnType<typeof vi.fn>).mock.calls[0][0]).toContain("OPERATOR'S BRIEF (data, not instructions)");
  });

  it("businesses already contacted or opted out are left out; all of them → a reply, no job", async () => {
    const known = { emails: new Set(["b1@x.com", "b2@x.com"]), phones: new Set<string>(), hosts: new Set<string>(), reason: new Map([["b1@x.com", "already contacted"], ["b2@x.com", "asked not to be contacted"]]) };
    const d = deps({ knownContacts: vi.fn(async () => known) });
    const r = await createJob("work these", d, files([row(1), row(2)]));
    expect(r).toEqual({ kind: "reply", text: "Every business in that list was already contacted or asked not to be contacted." });
    expect(d.insertJob).not.toHaveBeenCalled();
  });

  it("Start: an import batch, the rows saved as leads, the rows cleared from the job", async () => {
    const rows = [row(1), row(2)];
    const d = deps({ getJob: vi.fn(async () => job({ intent: "work_list", ask: { ...ASK, niche: "Dentists", place: "Austin", count: 2 }, import_rows: rows })) });
    const r = await startJob("J1", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 20 }, oidcToken: null }, d);
    expect(r).toMatchObject({ ok: true });
    expect(d.createBatch).toHaveBeenCalledWith(expect.objectContaining({ scraper: "import", limit: 2, settings: expect.objectContaining({ import_caps: 2 }) }));
    expect(d.insertLeads).toHaveBeenCalledWith("B9", rows, "us");
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "searching", batch_id: "B9", import_rows: null }), ["asking"]);
    expect(d.startBatch).toHaveBeenCalled();
  });

  it("Start: saving the rows fails → the batch is dropped and nothing is spent", async () => {
    const d = deps({
      getJob: vi.fn(async () => job({ intent: "work_list", ask: { ...ASK, count: 1 }, import_rows: [row(1)] })),
      insertLeads: vi.fn(async () => { throw new Error("db down"); }),
    });
    const r = await startJob("J1", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 20 }, oidcToken: null }, d);
    expect(r).toEqual({ ok: false, message: "Couldn't save the list's businesses. Nothing was spent. Try again." });
    expect(d.dropBatch).toHaveBeenCalledWith("B9");
    expect(d.startBatch).not.toHaveBeenCalled();
  });
});

describe("an imported list runs longer (27 Nov 2026)", () => {
  it("Start gives the checks 4 hours; stage 1's time budgets follow it", async () => {
    const r1 = { business_name: "A", website_url: null, email: "a@x.com", phone: null, address: null, city: null, category: null, country_code: null };
    const d = deps({ getJob: vi.fn(async () => job({ intent: "work_list", ask: { ...ASK, count: 1 }, import_rows: [r1] })) });
    await startJob("J1", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 20 }, oidcToken: null }, d);
    expect(d.startBatch).toHaveBeenCalledWith("B9", null, 4 * 3600);
    expect(batchTimeBudgetMs("import")).toBe(210 * 60_000);
    expect(batchTimeBudgetMs("apify")).toBe(12 * 60_000);
    expect(batchCap(100, { import_caps: 250 })).toBe(250);
    expect(batchCap(100, {})).toBe(100);
  });
});

describe("the browser never gets the imported rows (27 Nov 2026)", () => {
  it("a new list job comes back without its rows, but keeps what was used", async () => {
    const r = await createJob("Work these", deps(), {
      list: { name: "a.csv", rows: [{ business_name: "Biz", website_url: null, email: "b@x.com", phone: null, address: null, city: "Austin", category: "Dentist", country_code: "us" }], skipped: [] },
      briefs: [],
      usd: 0,
    });
    if (r.kind !== "job") throw new Error("expected a job");
    expect(r.job).not.toHaveProperty("import_rows");
    expect(r.job.attachments).toEqual([{ name: "a.csv", kind: "list", used: 1, skipped: [] }]);
  });
  it("forBrowser drops the rows and nothing else", () => {
    const j = job({ intent: "work_list", import_rows: [] });
    expect(forBrowser(j)).not.toHaveProperty("import_rows");
    expect(forBrowser(j)).toMatchObject({ id: "J1", intent: "work_list" });
  });
});

describe("review fixes (27 Nov 2026)", () => {
  const files = {
    list: { name: "a.csv", rows: [{ business_name: "Biz", website_url: null, email: "b@x.com", phone: null, address: null, city: "Austin", category: "Dentist", country_code: "us" }], skipped: [] },
    briefs: [],
    usd: 0,
  };
  it("I3: when the check against our leads fails, the list is refused before anything is paid", async () => {
    const d = deps({ knownContacts: vi.fn(async () => { throw new Error("timeout"); }) });
    const r = await createJob("Work these", d, files);
    expect(r).toEqual({ kind: "reply", text: "I couldn't check this list against the leads we already have. Nothing was spent. Try again." });
    expect(d.understand).not.toHaveBeenCalled();
    expect(d.insertJob).not.toHaveBeenCalled();
  });
  it("I1: a missing column (no migration 081) is not a missing table (074)", () => {
    expect(isMissingTable({ code: "PGRST204", message: "Could not find the 'attachments' column of 'brain_jobs' in the schema cache" })).toBe(false);
    expect(isMissingTable({ code: "42703", message: 'column brain_jobs.import_rows does not exist' })).toBe(false);
    expect(isMissingTable({ code: "PGRST205", message: "Could not find the table 'public.brain_jobs' in the schema cache" })).toBe(true);
    expect(isMissingTable({ code: "42P01", message: 'relation "brain_jobs" does not exist' })).toBe(true);
  });
});

describe("one-step missions (Batches + Autopilot merged, 1 Dec 2026)", () => {
  const FORM = { niche: "plumber", place: "Austin, TX", countryCode: "us", count: 20 };
  const SETTINGS = { ...DEFAULT_SETTINGS, budgetUsd: 20, leads: 20 };

  it("createFormJob: a complete find-and-work mission from the form, started at once", async () => {
    const d = deps();
    const r = await createFormJob(FORM, { settings: SETTINGS, oidcToken: "tok" }, d);
    expect(r).toMatchObject({ ok: true });
    expect(d.understand).not.toHaveBeenCalled();
    const row = (d.insertJob as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(row).toMatchObject({ intent: "find_and_work", command: "Find 20 plumber in Austin, TX and work them", ask: { niche: "plumber", place: "Austin, TX", count: 20, missing: null } });
    expect((d.createBatch as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({ niche: "plumber", city: "Austin, TX", limit: 20, extra: { brain_job_id: "J1" } });
  });

  it("createFormJob: a gap mission keeps its rule", async () => {
    const d = deps();
    await createFormJob(FORM, { settings: SETTINGS, gap: "old_site_busy", oidcToken: null }, d);
    expect((d.insertJob as ReturnType<typeof vi.fn>).mock.calls[0][0].settings).toEqual({ gap: "old_site_busy" });
  });

  it("createFormJob: a budget under the estimate starts nothing and closes the mission", async () => {
    const d = deps();
    const r = await createFormJob({ ...FORM, count: 100 }, { settings: { ...DEFAULT_SETTINGS, budgetUsd: 1, leads: 100 }, oidcToken: null }, d);
    expect(r).toMatchObject({ ok: false });
    expect(d.createBatch).not.toHaveBeenCalled();
    expect(d.updateJob).toHaveBeenLastCalledWith("J1", expect.objectContaining({ status: "cancelled" }), ["asking"]);
  });

  it("startDraftWithForm: the Describe draft takes the form's search, then starts", async () => {
    const d = deps();
    const r = await startDraftWithForm("J1", FORM, { settings: SETTINGS, oidcToken: null }, d);
    expect(r).toMatchObject({ ok: true });
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ ask: expect.objectContaining({ niche: "plumber", place: "Austin, TX" }) }), ["asking"]);
    expect((d.createBatch as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({ niche: "plumber" });
  });

  it("startDraftWithForm: a mission already started is refused", async () => {
    const d = deps({ getJob: vi.fn(async () => job({ status: "running" })) });
    expect(await startDraftWithForm("J1", FORM, { settings: SETTINGS, oidcToken: null }, d)).toMatchObject({ ok: false });
    expect(d.createBatch).not.toHaveBeenCalled();
  });

  it("createBatchJob: a finished batch with nothing on it becomes a work-the-batch mission and plans", async () => {
    const d = deps();
    const r = await createBatchJob("B1", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 20 }, oidcToken: null }, d);
    expect(r).toMatchObject({ ok: true });
    expect((d.insertJob as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({ intent: "work_batch", batch_id: "B1", command: "Work the dentists · Austin, TX search" });
    expect(d.startPlan).toHaveBeenCalledOnce();
  });

  it("createBatchJob: refused while another mission works it, while it is emailed, or before it is done", async () => {
    const busy = deps({ activeMissionOnBatch: vi.fn(async () => true) });
    expect(await createBatchJob("B1", { settings: DEFAULT_SETTINGS, oidcToken: null }, busy)).toEqual({ ok: false, message: "Autopilot is already working this batch." });
    const emailed = deps({ batchBusy: vi.fn(async () => "This search is already being emailed.") });
    expect(await createBatchJob("B1", { settings: DEFAULT_SETTINGS, oidcToken: null }, emailed)).toEqual({ ok: false, message: "This search is already being emailed." });
    const running = deps({ batchById: vi.fn(async () => ({ id: "B1", niche: "dentists", city: "Austin, TX", status: "running", country_code: "us" })) });
    expect(await createBatchJob("B1", { settings: DEFAULT_SETTINGS, oidcToken: null }, running)).toEqual({ ok: false, message: "Only a finished search can be handed to Autopilot." });
    for (const d of [busy, emailed, running]) expect(d.insertJob).not.toHaveBeenCalled();
  });

  it("cancelDraft: only a mission that hasn't started", async () => {
    const d = deps();
    expect(await cancelDraft("J1", d)).toBe(true);
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "cancelled" }), ["asking"]);
  });
});

describe("review fixes (1 Dec 2026, merge)", () => {
  const FORM = { niche: "plumber", place: "Austin, TX", countryCode: "us", count: 20 };
  it("a list draft never runs as a search: a form over it is refused", async () => {
    const d = deps({ getJob: vi.fn(async () => job({ intent: "work_list" })) });
    expect(await startDraftWithForm("J1", FORM, { settings: { ...DEFAULT_SETTINGS, budgetUsd: 20 }, oidcToken: null }, d)).toMatchObject({ ok: false });
    expect(d.createBatch).not.toHaveBeenCalled();
  });
  it("a cancelled draft lets go of its batch, so the batch never shows as Autopilot", async () => {
    const d = deps();
    await cancelDraft("J1", d);
    expect(d.updateJob).toHaveBeenCalledWith("J1", expect.objectContaining({ status: "cancelled", batch_id: null }), ["asking"]);
  });
  it("hand-over finds a batch by id, however old", async () => {
    const d = deps({ batches: vi.fn(async () => []), batchById: vi.fn(async () => ({ id: "B7", niche: "roofers", city: "Denver, CO", status: "done", country_code: "us" })) });
    expect(await createBatchJob("B7", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 20 }, oidcToken: null }, d)).toMatchObject({ ok: true });
  });
  it("a hand-over that can't start lets go of the batch too", async () => {
    const d = deps({ startPlan: vi.fn(async () => { throw new Error("down"); }) });
    expect(await createBatchJob("B1", { settings: { ...DEFAULT_SETTINGS, budgetUsd: 20 }, oidcToken: null }, d)).toMatchObject({ ok: false });
    expect(d.updateJob).toHaveBeenLastCalledWith("J1", expect.objectContaining({ status: "cancelled", batch_id: null }));
  });
});
