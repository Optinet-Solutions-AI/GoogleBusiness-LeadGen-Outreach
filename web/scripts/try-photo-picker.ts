/**
 * try-photo-picker.ts — run the sample-site photo picker on leads that already have a site, print what it keeps,
 * drops and puts on top. Saves nothing (one free-tier Gemini call per lead).
 *
 * Inputs:  lead ids (args) or every lead with a demo_url
 * Outputs: console report only
 * Used by: operator / Claude, before rebuilding sample sites
 */
import { config as loadEnv } from "dotenv";
import path from "node:path";
loadEnv({ path: path.resolve(process.cwd(), "..", ".env") });

import { getDb } from "@/lib/db";
import { selectPhotos } from "@/lib/services/photo-selector";
import { classifyNiche } from "@/lib/niche";

async function main() {
  const ids = process.argv.slice(2);
  let q = getDb().from("leads").select("id,business_name,category,photos,logo_url").not("demo_url", "is", null);
  if (ids.length) q = q.in("id", ids);
  const { data, error } = await q;
  if (error) throw error;
  for (const l of data ?? []) {
    const urls = ((l.photos ?? []) as Array<string | { url?: string }>)
      .map((p) => (typeof p === "string" ? p : p?.url ?? ""))
      .filter((u) => /^https?:\/\//.test(u));
    const sel = await selectPhotos({
      lead: { id: l.id, business_name: l.business_name, category: l.category },
      niche: classifyNiche(l.category, l.business_name),
      realPhotos: urls,
      stockPool: [],
      logo: l.logo_url,
    });
    console.log(`\n== ${l.business_name}: ${urls.length} pictures → kept ${sel.ordered_photos.length}, top picture: ${sel.hero ? "yes" : "none"}, logo theirs: ${sel.logo_ok}`);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
