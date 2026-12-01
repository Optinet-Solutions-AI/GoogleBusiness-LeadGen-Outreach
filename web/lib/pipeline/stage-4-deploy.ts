/**
 * stage-4-deploy.ts — Push a built site to Cloudflare Pages.
 *
 * Inputs:  lead row at stage='generated' (expects dist/ at .tmp/generated-sites/<slug>/dist)
 * Outputs: lead.demo_url set, lead.stage='deployed'; the sample carries the "made for you" bar and, when the lead has
 *          a website check with a screenshot, a compare page (lib/pipeline/sample-publish.ts)
 * Used by: lib/pipeline/build-lead.ts, lib/pipeline/improve.ts (bar: false), app/api/leads/[id]/regenerate,
 *          scripts/cloud-run-job.ts (MODE=regenerate)
 */

import path from "node:path";
import { getDb } from "../db";
import { getLogger } from "../logger";
import { slugify } from "../slugify";
import { publishSample } from "./sample-publish";

const log = getLogger("stage-4");

const REPO_ROOT = path.resolve(process.cwd(), "..");
const OUTPUT_ROOT = path.join(REPO_ROOT, ".tmp", "generated-sites");

export interface Lead {
  id: string;
  business_name: string;
}

/** `bar: false` = no "made for you" bar / compare page (an Improve rebuild: the site is becoming theirs). */
export async function run(lead: Lead, opts: { bar?: boolean } = {}): Promise<string> {
  const slug = slugify(lead.business_name);
  const distDir = path.join(OUTPUT_ROOT, slug, "dist");

  log.info({ lead_id: lead.id, slug }, "stage_4.start");
  const liveUrl = await publishSample({ leadId: lead.id, slug, distDir, bar: opts.bar });

  const { error } = await getDb()
    .from("leads")
    .update({ demo_url: liveUrl, stage: "deployed" })
    .eq("id", lead.id);
  if (error) throw new Error(`stage_4.persist.error: ${error.message}`);

  log.info({ lead_id: lead.id, url: liveUrl }, "stage_4.done");
  return liveUrl;
}
