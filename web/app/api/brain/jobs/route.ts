/**
 * api/brain/jobs/route.ts — the Brain: list the jobs, or give it a new one in plain words.
 *
 * Inputs:  GET  —
 *          POST { form, settings, gap? } JSON (the Find leads form: made + started, 1 Dec 2026), or
 *          POST { command, gap? } (3–500 characters) as JSON, or multipart/form-data: command (+ gap) + up to 5 files
 *          (≤ 4 MB in total): one list (.csv / .xlsx) and / or briefs (.pdf / .docx / .txt / .md / images), 27 Nov
 *          2026; gap = a gap mission's keep-only rule (1 Dec 2026, lib/brain/gaps.ts)
 * Outputs: GET  { jobs, missing } (missing = migration 074 not applied)
 *          POST { kind: "reply", text } (something it can't do: nothing happens) or
 *               { kind: "job", job, questions?, estimate?, candidates? } (a job in "asking"; nothing is searched or sent)
 *          503 + plain reason when the OpenAI key or migration 074 is missing
 * Used by: components/brain/BrainClient.tsx
 *
 * Thin: zod / checkFiles → lib/brain/read-files.ts → lib/brain/jobs.ts. One small OpenAI call (under 1 cent) reads
 * the command; a PDF / image brief is read once by OpenAI (~1¢). 400 + plain reason for files it can't take, 503 when
 * migration 081 is missing and files were attached.
 */
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { BrainError } from "@/lib/services/openai-brain";
import { MISSING_074, MISSING_081, brainFilesReady, createFormJob, createJob, forBrowser, listJobs, type JobFiles } from "@/lib/brain/jobs";
import { createBody, formCreateBody } from "@/lib/brain/request";
import { isCloudRunConfigured } from "@/lib/services/cloud-run";
import { checkFiles } from "@/lib/brain/attachments";
import { readUploads } from "@/lib/brain/read-files";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The command and the files of a multipart message (JSON keeps working, without files). */
async function readMessage(req: Request): Promise<{ command: unknown; gap: unknown; files: File[] }> {
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await req.formData();
    const files = form.getAll("files").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
    return { command: form.get("command"), gap: form.get("gap") || null, files };
  }
  const body = (await req.json().catch(() => null)) as { command?: unknown; gap?: unknown } | null;
  return { command: body?.command, gap: body?.gap ?? null, files: [] };
}

export const GET = withApi(async () => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  return ok(await listJobs());
});

export const POST = withApi(async (req) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  // The Find leads form with "Autopilot works them" (1 Dec 2026): JSON { form, settings, gap? } → made and started.
  if (!(req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const raw = (await req.clone().json().catch(() => null)) as { form?: unknown } | null;
    if (raw && raw.form !== undefined) {
      const f = formCreateBody.safeParse(raw);
      if (!f.success) return fail(f.error.issues[0]?.message ?? "Invalid body", 400);
      if (!isCloudRunConfigured()) return fail("Autopilot needs the Cloud Run worker (not available locally).", 503);
      const oidcToken = req.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN || null;
      try {
        const s = await createFormJob(f.data.form, { settings: f.data.settings, gap: f.data.gap ?? null, oidcToken });
        return s.ok ? ok({ job: forBrowser(s.job) }, { status: 202 }) : fail(s.message, 409);
      } catch (err) {
        if (err instanceof Error && err.message === MISSING_074) return fail(MISSING_074, 503);
        throw err;
      }
    }
  }
  const msg = await readMessage(req).catch(() => null);
  if (!msg) return fail("Couldn't read the message. Try again.", 400);
  // With files, a short or empty message is fine: the files say what to do.
  const typed = typeof msg.command === "string" ? msg.command.trim() : "";
  const command = msg.files.length && typed.length < 3 ? "Work the attached list (or use the attached brief)." : typed;
  const parsed = createBody.safeParse({ command, gap: msg.gap });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid body", 400);

  let files: JobFiles | undefined;
  if (msg.files.length) {
    const check = checkFiles(msg.files.map((f) => ({ name: f.name, size: f.size })));
    if (!check.ok) return fail(check.message, 400);
    // Before anything is read (a PDF / image costs an OpenAI call): files need migration 081.
    if (!(await brainFilesReady())) return fail(MISSING_081, 503);
    const uploads = await Promise.all(msg.files.map(async (f) => ({ name: f.name, type: f.type, data: Buffer.from(await f.arrayBuffer()) })));
    const read = await readUploads(uploads);
    if ("refused" in read) return fail(read.refused, 400);
    files = read;
  }
  try {
    return ok(await createJob(parsed.data.command, undefined, files, parsed.data.gap ?? null));
  } catch (err) {
    if (err instanceof BrainError) {
      return fail(
        err.code === "not_configured"
          ? "Autopilot isn't switched on (the OpenAI key is missing). Ask the admin."
          : err.code === "no_credit"
            ? "The OpenAI account is out of credit, so I can't read the job. Ask the admin."
            : err.code === "key_invalid"
              ? "OpenAI refused our key, so I can't read the job. Ask the admin."
              : "I couldn't read that just now. Try again in a moment.",
        503,
      );
    }
    if (err instanceof Error && err.message === MISSING_074) return fail(MISSING_074, 503);
    // Files attached but migration 081 (brief / attachments / import_rows) not applied.
    if (files && err instanceof Error && /import_rows|attachments|brief/.test(err.message)) return fail(MISSING_081, 503);
    throw err;
  }
});
