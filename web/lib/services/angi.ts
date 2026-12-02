/**
 * angi.ts — find home-service pros on Angi through the Apify robot igolaizola~angi-scraper (2 Dec 2026; a paid test
 * run of plumbers in ZIP 37919 returned real Knoxville businesses with phone + address: 97% of its runs in 30 days
 * succeeded, about $2 per 1,000). Rejected: solidcode~angi-scraper (no email, website or rating).
 *
 * Angi leads are ordinary local businesses (no signal): same checks and pitches as Google Maps. Angi's national
 * "corporate accounts" (West Shore Home…) are left out. Angi shows no website or email: AI Lookup finds them.
 *
 * Inputs:  Angi trade (lib/angi-trades.ts), ZIP codes (lib/services/zip-codes.ts), lead limit, spending cap, stop check
 * Outputs: { leads: NormalizedLead[], usageUsd, found, cutShort }
 * Used by: lib/pipeline/stage-1-scrape.ts (scraper "angi"); workflows/find_leads_on_directories.md
 */
import "@/lib/server-guard";
import type { AngiTrade } from "../angi-trades";
import { getLogger } from "../logger";
import { ANGI_MAX_PER_QUERY } from "../pricing";
import { runActor } from "./apify-run";
import type { NormalizedLead } from "./types";

const log = getLogger("angi");
export const ANGI_ACTOR = "igolaizola~angi-scraper";

type Item = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** "8652135072" → "(865) 213-5072"; anything else as given. Pure. */
export function usPhone(raw: string | null): string | null {
  if (!raw) return null;
  const d = raw.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : raw;
}

/** One robot row → a lead; null without a name or profile, or for a national corporate account. Pure. */
export function mapAngiItem(item: Item, trade: string): NormalizedLead | null {
  const info = obj(item.businessInfo);
  const contact = obj(item.contactInfo);
  const a = obj(contact.address);
  const name = str(info.businessName);
  const profile = str(item.profileUrl);
  if (!name || !profile || item.isCorporateAccount === true) return null;
  // "Located In:" = Angi hides the street (a service-area pro).
  const street = [str(a.street1), str(a.street2)].filter((s): s is string => !!s && !/^located in:?$/i.test(s)).join(" ");
  const region = [str(a.state), str(a.postalCode)].filter(Boolean).join(" ");
  const address = [street, str(a.city), region].filter((p) => p && p.length > 0).join(", ") || null;
  const rating = obj(item.rating);
  const photos = (Array.isArray(item.proSuppliedPhotos) ? item.proSuppliedPhotos : [])
    .map((p) => str(obj(p).urlLarge))
    .filter((u): u is string => !!u && /^https?:\/\//.test(u))
    .slice(0, 10)
    .map((url) => ({ url }));
  const avg = num(rating.averageOverallRating);
  return {
    business_name: name,
    phone: usPhone(str(contact.phoneNumber)),
    address,
    category: trade.replace(/-/g, " "),
    rating: avg === null ? null : Math.round(avg * 10) / 10,
    review_count: num(rating.reviewCount),
    // Angi doesn't show a website: AI Lookup / the website check decide later (unknown ≠ none).
    has_website: false,
    website: null,
    website_kind: "none",
    email: null,
    business_status: null,
    is_service_area_only: !street,
    photos,
    reviews: [],
    place_id: `angi:${String(item.id ?? profile)}`,
    latitude: null,
    longitude: null,
    country_code: str(a.country),
    raw: { source: "angi", url: profile, sponsored: item.isSponsored ?? null, years: info.yearsInBusiness ?? null },
  };
}

export async function searchAngi(opts: {
  trade: AngiTrade;
  zips: string[];
  limit: number;
  maxChargeUsd: number;
  shouldStop?: () => boolean;
}): Promise<{ leads: NormalizedLead[]; usageUsd: number | null; found: number; cutShort: boolean }> {
  const ask = Math.min(Math.max(1, opts.limit), ANGI_MAX_PER_QUERY);
  const { items, usageUsd, cutShort } = await runActor<Item>({
    actor: ANGI_ACTOR,
    // A few extra rows: corporate accounts are dropped.
    input: { category: opts.trade, zipCodes: opts.zips, maxItems: Math.min(ask + 5, ANGI_MAX_PER_QUERY) },
    maxChargeUsd: opts.maxChargeUsd,
    shouldStop: opts.shouldStop,
  });
  const leads = items.map((i) => mapAngiItem(i, opts.trade)).filter((l): l is NormalizedLead => l !== null).slice(0, ask);
  if (items.length > 0 && leads.length === 0 && !items.some((i) => obj(i).isCorporateAccount === true)) {
    throw new Error("Angi search failed: the robot returned no usable businesses");
  }
  log.info({ found: items.length, kept: leads.length, usage_usd: usageUsd }, "angi.search.done");
  return { leads, usageUsd, found: items.length, cutShort: Boolean(cutShort) };
}
