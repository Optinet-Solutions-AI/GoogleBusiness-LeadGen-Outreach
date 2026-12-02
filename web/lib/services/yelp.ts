/**
 * yelp.ts — find local businesses on Yelp through the Apify robot tri_angle~yelp-scraper (2 Dec 2026; a paid test run
 * of 10 HVAC companies in Knoxville returned real businesses whose phones matched Google: 96% of its 25,000 runs in 30
 * days succeeded, about $5 per 1,000).
 *
 * Yelp leads are ordinary local businesses (no signal): they get the same checks and pitches as Google Maps leads.
 *
 * Inputs:  search terms (the niche, or every niche of an "Any" search), city ("Knoxville, TN"), lead limit, spending cap, stop check
 * Outputs: { leads: NormalizedLead[], usageUsd, found, cutShort }
 * Used by: lib/pipeline/stage-1-scrape.ts (scraper "yelp"); workflows/find_leads_on_directories.md
 */
import "@/lib/server-guard";
import { classifyWebsite } from "../filters";
import { getLogger } from "../logger";
import { YELP_MAX_PER_QUERY } from "../pricing";
import { runActor } from "./apify-run";
import type { NormalizedLead } from "./types";

const log = getLogger("yelp");
export const YELP_ACTOR = "tri_angle~yelp-scraper";

type Item = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Yelp's broad parent groups, never the business's own trade. */
const GENERIC = new Set(["Home Services", "Local Services", "Restaurants", "Food", "Shopping", "Professional Services", "Automotive", "Health & Medical", "Beauty & Spas"]);

/** "4315 Kingston Pike Ste 210, Knoxville, TN 37919" — the shape the state / country checks read. Pure. */
export function yelpAddress(a: unknown): string | null {
  if (!a || typeof a !== "object") return null;
  const o = a as Record<string, unknown>;
  const street = [o.addressLine1, o.addressLine2, o.addressLine3].map(str).filter(Boolean).join(" ");
  const city = str(o.city);
  const region = [str(o.regionCode), str(o.postalCode)].filter(Boolean).join(" ");
  const parts = [street, city, region].filter((p) => p && p.length > 0);
  return parts.length ? parts.join(", ") : null;
}

/** Yelp's "/biz/<slug>" path: the stable id of a listing (a re-found listing matches). Pure. */
export function yelpPlaceId(url: string): string {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    path = url.split(/[?#]/)[0];
  }
  return `yelp:${path}`;
}

/** One robot row → a lead; null for rows without a name or listing link. Pure. */
export function mapYelpItem(item: Item): NormalizedLead | null {
  const name = str(item.name);
  const url = str(item.directUrl);
  if (!name || !url) return null;
  const website = str(item.website);
  const cats = Array.isArray(item.categories) ? item.categories.map(str).filter((c): c is string => !!c) : [];
  const own = cats.filter((c) => !GENERIC.has(c));
  const addr = item.address && typeof item.address === "object" ? (item.address as Record<string, unknown>) : null;
  const photos = [str(item.primaryPhoto), ...(Array.isArray(item.images) ? item.images.map((i) => (typeof i === "string" ? i : str((i as Item)?.url))) : [])]
    .filter((u): u is string => !!u && /^https?:\/\//.test(u))
    .slice(0, 10)
    .map((url) => ({ url }));
  return {
    business_name: name,
    phone: str(item.phone),
    address: yelpAddress(addr),
    category: (own.length ? own : cats).join(", ") || null,
    rating: num(item.aggregatedRating),
    review_count: num(item.reviewCount),
    has_website: Boolean(website),
    website,
    website_kind: classifyWebsite(website),
    email: null,
    business_status: null,
    // No street = a service-area business (Yelp shows only the city / ZIP).
    is_service_area_only: !str(addr?.addressLine1),
    photos,
    reviews: [],
    place_id: yelpPlaceId(url),
    latitude: null,
    longitude: null,
    country_code: str(addr?.country),
    raw: { source: "yelp", url, bizId: item.bizId ?? null, claimed: item.claimed ?? null },
  };
}

export async function searchYelp(opts: {
  /** One trade, or every trade of an "Any" search (one robot run; the limit is shared). */
  terms: string[];
  city: string;
  limit: number;
  maxChargeUsd: number;
  shouldStop?: () => boolean;
}): Promise<{ leads: NormalizedLead[]; usageUsd: number | null; found: number; cutShort: boolean }> {
  const ask = Math.min(Math.max(1, opts.limit), YELP_MAX_PER_QUERY);
  const { items, usageUsd, cutShort } = await runActor<Item>({
    actor: YELP_ACTOR,
    input: { searchTerms: opts.terms, locations: [opts.city], searchLimit: ask, maxImages: 0 },
    maxChargeUsd: opts.maxChargeUsd,
    shouldStop: opts.shouldStop,
  });
  const leads = items.map(mapYelpItem).filter((l): l is NormalizedLead => l !== null).slice(0, ask);
  if (items.length > 0 && leads.length === 0) throw new Error("Yelp search failed: the robot returned no usable businesses");
  log.info({ found: items.length, kept: leads.length, usage_usd: usageUsd }, "yelp.search.done");
  return { leads, usageUsd, found: items.length, cutShort: Boolean(cutShort) };
}
