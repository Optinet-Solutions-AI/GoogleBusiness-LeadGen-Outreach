/**
 * api/brain/jobs/[id]/route.ts — one Brain job: read it, answer what it asked, or start it.
 *
 * Inputs:  GET   params.id
 *          PATCH params.id + { action: "refine", missing? | batchId? } (the missing answer / the batch picked)
 *                          | { action: "start", settings } (budget, channels, per-day numbers, follow-ups, EU/UK)
 * Outputs: GET   { job, questions?, estimate?, candidates?, rows, samples? } (rows = the plan, once judged, with each
 *                lead's facts for its reason labels and steps; samples = sample websites at Approve are on (084))
 *          PATCH refine → { job, questions?, estimate?, candidates? } · start → { job } (the search or the planning has
 *                started on Cloud Run); 409 + plain reason when refused, 503 when migration 074 / OpenAI is missing
 * Used by: components/brain/JobView.tsx (polls GET while the job is searching / planning / running)
 *
 * Thin: zod → lib/brain/jobs.ts. Start is the only paid step here (the search), and only after the budget check.
 */
import { getTestMode } from "@/lib/test-mode";
import { planOffers } from "@/lib/brain/compose-load";
import { env } from "@/lib/config";
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { isCloudRunConfigured } from "@/lib/services/cloud-run";
import { BrainError } from "@/lib/services/openai-brain";
import { MISSING_074, cancelDraft, forBrowser, getJob, jobAsk, refineJob, startDraftWithForm, startJob } from "@/lib/brain/jobs";
import { loadPlan } from "@/lib/brain/plan";
import { getDb } from "@/lib/db";
import { brainProgress, type Progress } from "@/lib/progress";
import { patchBody } from "@/lib/brain/request";
import { samplesReady } from "@/lib/brain/samples-run";

export const maxDuration = 60;

const missing074 = (err: unknown) => err instanceof Error && err.message === MISSING_074;

export const GET = withApi(async (_req, { params }) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  try {
    const job = await getJob(params.id);
    if (!job) return fail("Job not found", 404);
    // (The per-row "Test → address" mark was removed on 30 Nov 2026: operator, "it is common sense in Test mode".)
    const rows = job.status === "asking" || job.status === "searching" ? [] : await loadPlan(job.id);
    // Live progress (migration 079): while searching it's the batch's, while judging the job's own.
    // Without 079 the job row has no progress column at all: the page then keeps its older one-line status.
    let missing = !("progress" in (job as object));
    let batchProgress: Progress | null = null;
    let batchStatus: string | null = null;
    // When the work started, for the running clock: a search / list batch is made at Start.
    let workingSince: string | null = null;
    if (job.status === "searching" && job.batch_id && !missing) {
      const { data, error } = await getDb().from("batches").select("progress,status,created_at").eq("id", job.batch_id).maybeSingle();
      if (error) missing = /progress/.test(error.message);
      const b = data as { progress?: Progress | null; status?: string | null; created_at?: string | null } | null;
      batchProgress = (b?.progress ?? null) as Progress | null;
      batchStatus = b?.status ?? null;
      workingSince = b?.created_at ?? null;
    }
    const own = ((job as unknown as { progress?: Progress | null }).progress ?? null) as Progress | null;
    const progress = brainProgress(job.status, batchProgress, own, new Date(), { batchStatus, missing });
    // Test mode on: the plan says every send goes to the test list (28 Nov 2026).
    const testMode = (await getTestMode().catch(() => ({ on: true }))).on;
    // The Offer box's lists (the same as Send email's), only while the plan is being reviewed.
    const offers = job.status === "review" ? await planOffers() : undefined;
    // Sample websites at Approve (migration 084): the plan says which leads get one first.
    const samples = job.status === "review" ? await samplesReady().catch(() => false) : undefined;
    return ok({
      ...(await jobAsk(job)),
      rows,
      progress,
      workingSince,
      testMode,
      testCap: env.TEST_INBOX_DAILY_CAP,
      ...(offers ? { offers } : {}),
      ...(samples !== undefined ? { samples } : {}),
    });
  } catch (err) {
    if (missing074(err)) return fail(MISSING_074, 503);
    throw err;
  }
});

export const PATCH = withApi(async (req, { params }) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  const parsed = patchBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid body", 400);
  const body = parsed.data;
  try {
    if (body.action === "refine") {
      const r = await refineJob(params.id, body);
      if (!r.ok) return fail(r.message, 409);
      const { ok: _ok, ...data } = r;
      void _ok;
      return ok(data);
    }
    if (body.action === "cancel_draft") return ok({ cancelled: await cancelDraft(params.id) });
    if (!isCloudRunConfigured()) return fail("Autopilot needs the Cloud Run worker (not available locally).", 503);
    const oidcToken = req.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN || null;
    const s =
      body.action === "form"
        ? await startDraftWithForm(params.id, body.form, { settings: body.settings, oidcToken })
        : await startJob(params.id, { settings: body.settings, oidcToken });
    return s.ok ? ok({ job: forBrowser(s.job) }, { status: 202 }) : fail(s.message, 409);
  } catch (err) {
    if (missing074(err)) return fail(MISSING_074, 503);
    if (err instanceof BrainError) return fail("I couldn't read that just now (OpenAI). Try again in a moment.", 503);
    throw err;
  }
});
