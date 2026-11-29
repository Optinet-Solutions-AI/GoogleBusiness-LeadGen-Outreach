/**
 * api/batches/route.ts — Create / list batches.
 *
 * POST /api/batches  body: { niche, city, country_code, scraper, limit }
 *   → creates row with status='queued'; returns { id, estimated_cost_usd, ... }
 *   `template_slug` is derived from the niche server-side (see
 *   templateForNiche). Power users can still override it via the body.
 *
 * GET /api/batches → list, most recent 50
 */

import { z } from "zod";
import { withApi } from "@/lib/api-wrap";
import { isDbConfigured } from "@/lib/safe-db";
import { getDb } from "@/lib/db";
import { estimate, SCRAPERS } from "@/lib/pricing";
import { env } from "@/lib/config";
import { batchAiCap } from "@/lib/batch-settings";
import { BatchSettingsSchema } from "@/lib/batch-settings";
import { createBatch } from "@/lib/pipeline/orchestrator";
import { templateForNiche } from "@/lib/data/niches";
import { fail, ok } from "@/lib/response";
import { isValidDesign } from "@/lib/templates/registry";

const Body = z.object({
  niche: z.string().min(1),
  // Optional: blank = search the whole country (WARN: all US states).
  city: z.string().trim().default(""),
  // ISO 3166-1 alpha-2, lowercase. Used as Places `regionCode` /
  // Outscraper `region` to bias the scrape to that country.
  country_code: z.string().toLowerCase().regex(/^[a-z]{2}$/).default("us"),
  // Optional. The dashboard no longer exposes a template picker — the
  // server derives the slug from the niche. Kept here as an escape hatch
  // for the CLI / tests / power users.
  template_slug: z.string().min(1).optional(),
  // Optional design variant for this batch (e.g. "ironworks-auto"). Validated
  // server-side against the registry; an invalid/foreign slug is silently
  // dropped and the registry default is used at build time.
  template_variant: z.string().min(1).optional(),
  // "import" batches are made by the Brain from an attached list, never from this form.
  scraper: z.enum(SCRAPERS).refine((s) => s !== "import", "Imported lists are made from the Autopilot page.").default("apify"),
  limit: z.number().int().min(1).max(500).default(100),
  // Per-batch source options (WARN: window_days, min_employees). Optional.
  settings: BatchSettingsSchema.optional(),
});

export const POST = withApi(async (req: Request) => {
  if (!isDbConfigured()) {
    return fail("Supabase not configured. Set SUPABASE_URL + SUPABASE_SERVICE_KEY in Vercel.", 503);
  }

  const json = await req.json().catch(() => null);
  const parsed = Body.safeParse(json);
  if (!parsed.success) return fail(parsed.error.message, 422);

  // A source label ("Conference exhibitors — …", "Closing businesses — WARN notices") is not a Google Maps search
  // term: refuse it on a Maps scraper instead of paying for a junk search.
  if (["apify", "google_places", "outscraper"].includes(parsed.data.scraper) && /\s—\s.*(companies with a stand|WARN notices|SEC filings)/i.test(parsed.data.niche)) {
    return fail(`"${parsed.data.niche}" is a lead source, not a Google Maps niche — pick its own source button instead of ${parsed.data.scraper}.`, 422);
  }

  const template_slug = parsed.data.template_slug ?? templateForNiche(parsed.data.niche);

  // Validate the requested design variant against the registry. An unrecognised
  // or foreign slug is dropped silently; buildLead() will use the registry
  // default at build time, so no build is blocked by a bad client value.
  const template_variant =
    parsed.data.template_variant && isValidDesign(template_slug, parsed.data.template_variant)
      ? parsed.data.template_variant
      : null;

  const est = estimate(parsed.data.scraper, parsed.data.limit, { aiCap: batchAiCap(env.CONTACT_AI_MAX_PER_BATCH, parsed.data.settings), siteCap: env.WEBSITE_AI_MAX_PER_BATCH, scoreCap: env.LEAD_SCORE_MAX_PER_BATCH });
  const { id, estimated_cost_usd } = await createBatch({ ...parsed.data, template_slug, template_variant });

  return ok({
    id,
    status: "queued",
    scraper: parsed.data.scraper,
    estimated_cost_usd,
    effective_limit: est.effective_limit,
    warnings: est.warnings,
  });
});

export const GET = withApi(async () => {
  if (!isDbConfigured()) {
    return ok([]);
  }
  const { data, error } = await getDb()
    .from("batches")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return fail(error.message, 500);
  return ok(data ?? []);
});
