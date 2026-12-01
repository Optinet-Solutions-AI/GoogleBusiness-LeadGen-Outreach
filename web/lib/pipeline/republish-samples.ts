/**
 * republish-samples.ts — give samples that are already live the "made for you" bar (and compare page) without
 * generating them again: copy the live site as served, add the bar, deploy it to the same Pages project.
 *
 * Inputs:  { leadId?, limit, dryRun }; leads with a demo_url on <slug>.pages.dev
 * Outputs: { candidates[], done, failed, errors[] }; each sample redeployed (same address, same content + the bar);
 *          leads.website_review.compare_url set when a compare page was added. demo_url / stage are not touched.
 * Used by: web/scripts/republish-samples.ts (CLI, dry run by default), scripts/cloud-run-job.ts MODE=republish-samples
 *
 * No Gemini, no paid call: the pages are read from Cloudflare (free) and deployed back (free; each deploy counts towards
 * that project's 500 a month). One sample at a time. Skips samples that became their real site (barAllowed).
 * Workflow: workflows/track_sample_sites.md.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { getDb } from "../db";
import { getLogger } from "../logger";
import { mirrorSite } from "../services/sample-mirror";
import { barAllowed } from "../sample-site/bar";
import { sampleSlug } from "../sample-site/mirror-rules";
import { publishSample } from "./sample-publish";

const log = getLogger("republish-samples");

const REPO_ROOT = path.resolve(process.cwd(), "..");
const WORK_ROOT = path.join(REPO_ROOT, ".tmp", "republish");

export interface RepublishCandidate {
  id: string;
  business_name: string;
  demo_url: string;
  slug: string;
}

export interface RepublishSummary {
  candidates: RepublishCandidate[];
  done: number;
  failed: number;
  errors: { id: string; error: string }[];
}

/** The samples that would be republished (no network besides the DB read). */
export async function listCandidates(o: { leadId?: string; limit: number }): Promise<RepublishCandidate[]> {
  let q = getDb().from("leads").select("id,business_name,demo_url,custom_domain,stage").not("demo_url", "is", null);
  if (o.leadId) q = q.eq("id", o.leadId);
  const { data, error } = await q.order("updated_at", { ascending: false }).limit(Math.max(1, Math.min(o.limit, 2000)));
  if (error) throw new Error(error.message);
  const out: RepublishCandidate[] = [];
  for (const r of (data ?? []) as { id: string; business_name: string; demo_url: string; custom_domain: string | null; stage: string | null }[]) {
    const slug = sampleSlug(r.demo_url);
    if (slug && barAllowed(r)) out.push({ id: r.id, business_name: r.business_name, demo_url: r.demo_url, slug });
  }
  return out;
}

async function republishOne(c: RepublishCandidate): Promise<void> {
  const work = path.join(WORK_ROOT, c.slug);
  const dist = path.join(work, "dist");
  await fs.rm(work, { recursive: true, force: true });
  await fs.mkdir(dist, { recursive: true });
  try {
    const copied = await mirrorSite(c.demo_url, dist);
    log.info({ lead_id: c.id, slug: c.slug, ...copied }, "republish.copied");
    await publishSample({ leadId: c.id, slug: c.slug, distDir: dist });
  } finally {
    await fs.rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function runRepublish(o: { leadId?: string; limit: number; dryRun: boolean }): Promise<RepublishSummary> {
  const candidates = await listCandidates(o);
  const summary: RepublishSummary = { candidates, done: 0, failed: 0, errors: [] };
  if (o.dryRun) return summary;
  for (const c of candidates) {
    try {
      await republishOne(c);
      summary.done++;
      log.info({ lead_id: c.id, url: c.demo_url }, "republish.done");
    } catch (err) {
      summary.failed++;
      summary.errors.push({ id: c.id, error: String(err).slice(0, 300) });
      log.warn({ lead_id: c.id, err: String(err).slice(0, 300) }, "republish.failed");
    }
  }
  return summary;
}
