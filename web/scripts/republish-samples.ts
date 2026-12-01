/**
 * scripts/republish-samples.ts — give samples that are already live the "made for you" bar + compare page.
 *
 * Inputs:  --yes (actually deploy; without it: a dry run that only lists the samples) · --lead=<uuid> (one sample) ·
 *          --limit=N (default 25, newest first); repo-root .env (Supabase, Cloudflare; wrangler on PATH)
 * Outputs: each listed sample copied from its live address, the bar added, deployed back to the same address;
 *          a printed summary. No Gemini / paid call.
 * Used by: the operator, once after this feature ships (workflows/track_sample_sites.md); the same code runs on the
 *          Cloud Run job as MODE=republish-samples [LEAD_ID] [REPUBLISH_LIMIT].
 *
 * Usage (from web/):
 *   npx tsx scripts/republish-samples.ts                 # dry run: what would be republished
 *   npx tsx scripts/republish-samples.ts --lead=<id> --yes
 *   npx tsx scripts/republish-samples.ts --limit=200 --yes
 */
import { config as loadEnv } from "dotenv";
import path from "node:path";
loadEnv({ path: path.resolve(process.cwd(), "..", ".env") });

import { runRepublish } from "@/lib/pipeline/republish-samples";

function arg(name: string): string | undefined {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes("=") ? hit.slice(hit.indexOf("=") + 1) : "true";
}

async function main() {
  const dryRun = arg("yes") !== "true";
  const leadId = arg("lead");
  const limit = Number(arg("limit") ?? 25);
  if (!Number.isFinite(limit) || limit < 1) throw new Error("--limit must be a positive number");

  const s = await runRepublish({ leadId, limit, dryRun });
  console.log(`${s.candidates.length} sample(s) ${dryRun ? "would be" : "were picked to be"} republished:`);
  for (const c of s.candidates) console.log(`  ${c.demo_url}  (${c.business_name}, lead ${c.id})`);
  if (dryRun) {
    console.log("\nDry run: nothing was deployed. Add --yes to republish them.");
    return;
  }
  console.log(`\nDone: ${s.done}, failed: ${s.failed}`);
  for (const e of s.errors) console.log(`  lead ${e.id}: ${e.error}`);
  if (s.failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(String(err));
  process.exit(1);
});
