/**
 * sample-publish.ts — publish a built sample site: add the "made for you" bar to every page, add the compare page when
 * the lead has one, deploy to Cloudflare Pages, and remember the compare page's link.
 *
 * Inputs:  lead id, the Pages project slug, the built dist/ folder; the lead row (business name, custom_domain,
 *          seq_sender_email, screenshot_url, website_review), the first active email_accounts address
 * Outputs: the dist/ files rewritten in place (bar in every .html, compare.html added or removed); the live URL;
 *          leads.website_review.compare_url / compare_published_at set (or cleared)
 * Used by: lib/pipeline/stage-4-deploy.ts (every build / rebuild), lib/pipeline/republish-samples.ts (existing samples)
 *
 * One place for every niche template (single-file HTML and Astro alike). The bar and the compare page never fail a
 * deploy: when anything about them goes wrong the sample is deployed as built and the problem is logged.
 * No bar (and no compare page) on a sample that became their real site (custom domain attached) or on an Improve
 * rebuild (`bar: false`). See workflows/track_sample_sites.md.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../config";
import { getDb } from "../db";
import { getLogger } from "../logger";
import * as cloudflare from "../services/cloudflare-pages";
import { appAddressUsable, barAllowed, injectSampleBar, pageKind, replyAddress, sampleBarSnippet, stripSampleBar, type BarConfig } from "../sample-site/bar";
import { COMPARE_FILE, COMPARE_PATH, compareInput, comparePageHtml, isOurComparePage } from "../sample-site/compare";
import { beaconSecret } from "../sample-site/secret";
import { sampleToken } from "../sample-site/token";

const log = getLogger("sample-publish");

interface PublishLead {
  id: string;
  business_name: string;
  custom_domain?: string | null;
  stage?: string | null;
  seq_sender_email?: string | null;
  screenshot_url?: string | null;
  website_review?: unknown;
}

/** Every .html file under dir, as paths relative to it. */
async function htmlFiles(dir: string, rel = ""): Promise<string[]> {
  const out: string[] = [];
  for (const e of await fs.readdir(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? path.join(rel, e.name) : e.name;
    if (e.isDirectory()) out.push(...(await htmlFiles(dir, r)));
    else if (e.isFile() && /\.html?$/i.test(e.name)) out.push(r);
  }
  return out;
}

async function firstActiveMailbox(): Promise<string | null> {
  const { data } = await getDb().from("email_accounts").select("email").eq("status", "active").order("created_at", { ascending: true }).limit(1);
  return ((data ?? []) as { email: string }[])[0]?.email ?? null;
}

async function exists(p: string): Promise<boolean> {
  return fs.access(p).then(
    () => true,
    () => false,
  );
}

/** Rewrite dist/ in place. Returns whether a compare page is in it (our own, just written). */
export async function prepareSampleDist(
  leadId: string,
  distDir: string,
  liveUrl: string,
  opts: { bar?: boolean } = {},
): Promise<{ bar: boolean; compare: boolean }> {
  // select("*"): tolerant of columns a migration hasn't added yet (website_review = 069).
  const { data, error } = await getDb().from("leads").select("*").eq("id", leadId).maybeSingle();
  if (error || !data) throw new Error(`lead not readable: ${error?.message ?? leadId}`);
  const lead = data as PublishLead;
  const files = await htmlFiles(distDir);
  const comparePath = path.join(distDir, COMPARE_FILE);
  const theirsAlready = (await exists(comparePath)) && !isOurComparePage(await fs.readFile(comparePath, "utf-8"));

  // No public https address for the app (PUBLIC_BASE_URL unset on the worker): no bar, rather than one that calls localhost.
  const reachable = appAddressUsable(env.PUBLIC_BASE_URL);
  if (!reachable) log.warn({ lead_id: leadId }, "sample_publish.no_public_app_address");
  if (opts.bar === false || !barAllowed(lead) || !reachable) {
    // A rebuild of a site that is (becoming) theirs: take out a bar / compare page an earlier publish put in.
    for (const f of files) {
      const p = path.join(distDir, f);
      const html = await fs.readFile(p, "utf-8");
      const clean = stripSampleBar(html);
      if (clean !== html) await fs.writeFile(p, clean, "utf-8");
    }
    if (!theirsAlready && (await exists(comparePath))) await fs.rm(comparePath, { force: true });
    return { bar: false, compare: false };
  }

  const base: Omit<BarConfig, "page"> = {
    leadId: lead.id,
    token: sampleToken(lead.id, beaconSecret()),
    business: lead.business_name,
    apiBase: env.PUBLIC_BASE_URL,
    replyEmail: replyAddress(lead.seq_sender_email, null) ?? replyAddress(null, await firstActiveMailbox().catch(() => null)),
  };

  // The compare page (its own page on the sample's address), with the bar like every other page.
  let compare = false;
  if (!theirsAlready) {
    const input = compareInput({ business_name: lead.business_name, demo_url: liveUrl, screenshot_url: lead.screenshot_url ?? null, website_review: lead.website_review ?? null });
    if (input) {
      await fs.writeFile(comparePath, comparePageHtml(input), "utf-8");
      if (!files.includes(COMPARE_FILE)) files.push(COMPARE_FILE);
      compare = true;
    } else if (await exists(comparePath)) {
      await fs.rm(comparePath, { force: true });
      const at = files.indexOf(COMPARE_FILE);
      if (at !== -1) files.splice(at, 1);
    }
  }

  for (const f of files) {
    const p = path.join(distDir, f);
    const html = await fs.readFile(p, "utf-8");
    await fs.writeFile(p, injectSampleBar(html, sampleBarSnippet({ ...base, page: pageKind(f) })), "utf-8");
  }
  log.info({ lead_id: lead.id, pages: files.length, compare }, "sample_publish.prepared");
  return { bar: true, compare };
}

/** Remember (or forget) the compare page's link on the website check it was made from. */
export async function recordCompareUrl(leadId: string, url: string | null): Promise<void> {
  const db = getDb();
  const { data, error } = await db.from("leads").select("website_review").eq("id", leadId).maybeSingle();
  if (error) return void log.warn({ lead_id: leadId, err: error.message }, "sample_publish.compare_read_failed");
  const review = (data as { website_review: Record<string, unknown> | null } | null)?.website_review;
  if (!review || typeof review !== "object") return;
  if (!url && !review.compare_url) return;
  const next = { ...review };
  if (url) {
    next.compare_url = url;
    next.compare_published_at = new Date().toISOString();
  } else {
    delete next.compare_url;
    delete next.compare_published_at;
  }
  const { error: upErr } = await db.from("leads").update({ website_review: next }).eq("id", leadId);
  if (upErr) log.warn({ lead_id: leadId, err: upErr.message }, "sample_publish.compare_save_failed");
}

/** Add the bar (+ compare page), deploy, remember the compare link. Returns the live URL. */
export async function publishSample(o: { leadId: string; slug: string; distDir: string; bar?: boolean }): Promise<string> {
  const planned = `https://${o.slug}.pages.dev`;
  const prepared = await prepareSampleDist(o.leadId, o.distDir, planned, { bar: o.bar }).catch((err) => {
    log.warn({ lead_id: o.leadId, err: String(err).slice(0, 300) }, "sample_publish.prepare_failed (deployed as built)");
    return null;
  });
  const liveUrl = await cloudflare.deploy(o.slug, o.distDir);
  if (prepared) {
    await recordCompareUrl(o.leadId, prepared.compare ? `${liveUrl.replace(/\/+$/, "")}${COMPARE_PATH}` : null).catch((err) =>
      log.warn({ lead_id: o.leadId, err: String(err).slice(0, 200) }, "sample_publish.compare_save_failed"),
    );
  }
  return liveUrl;
}
