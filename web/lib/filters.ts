/**
 * filters.ts — Lead qualification rules. Pure functions, no I/O.
 *
 * Inputs:  raw lead object from a scraper
 * Outputs: { passes: boolean, reason: string | null, detail?: string }
 * Used by: lib/pipeline/stage-1-scrape.ts before persisting a lead
 *
 * Rules (all must pass):
 *   - rating >= MIN_RATING (3.0) when the business HAS a rating; no reviews = no rating yet = kept
 *   - no minimum number of reviews (removed 1 Dec 2026, operator: 0–2 reviews are customers too; was 3 since 29 Apr)
 *   - phone present (so the operator can follow up)
 *   - niche relevance check: at least ONE niche keyword (≥3 chars, after
 *     stripping filler words like "company"/"service"/"mobile" and light
 *     morphological stemming) must appear in Google's category string OR the
 *     business name. The stem step bridges agent/gerund variants — niche
 *     "roofer" → stem "roof" matches Google's category "Roofing contractor"
 *     ("roofing" doesn't literally *contain* "roofer"). Without it, valid
 *     leads were wrongly badged "Category?" in the dashboard.
 *
 * No upper bound on review_count — we target both small operators AND
 * larger established businesses.
 *
 * NOTE on websites: this qualifier NO LONGER rejects leads that already have
 * a real website. The funnel keeps all three segments — no-website (→ build_website),
 * old-website (→ improve_website), and healthy-website (→ has_website, the
 * discovery/menu call). See lib/offers.ts (routeOffer) + lib/segment.ts.
 */

export const MIN_RATING = 3.0;
/** No longer a filter (1 Dec 2026); kept only for the label of batches rejected for it before. */
export const MIN_REVIEWS = 3;

/**
 * Words we drop from the niche before matching. They're either too
 * generic (company, service) or describe HOW the business operates
 * rather than WHAT they do (mobile, independent, personal,
 * professional). Including them in the match would either over-reject
 * (almost no Google category contains "company") or always pass
 * (every business has "service" in its description).
 */
const FILLER_WORDS = new Set([
  "company", "companies", "service", "services",
  "for", "hire", "the", "and", "in", "a", "of", "to", "with",
  "independent", "mobile", "personal", "professional",
]);

import type { WebsiteKind } from "./services/types";

/**
 * Each entry maps a (sub)host pattern to the WebsiteKind enum value.
 * If a hostname matches none of these, the URL is classified as 'real'.
 * Order matters: more-specific patterns FIRST (we walk top-down).
 */
const HOST_TO_KIND: Array<{ host: string; kind: WebsiteKind }> = [
  // social platforms
  { host: "facebook.com", kind: "facebook" },
  { host: "fb.com", kind: "facebook" },
  { host: "instagram.com", kind: "instagram" },
  { host: "twitter.com", kind: "twitter" },
  { host: "x.com", kind: "twitter" },
  { host: "linkedin.com", kind: "linkedin" },
  { host: "tiktok.com", kind: "tiktok" },
  { host: "pinterest.com", kind: "pinterest" },
  { host: "youtube.com", kind: "youtube" },
  // listing / aggregator platforms
  { host: "yelp.com", kind: "yelp" },
  { host: "yellowpages.com", kind: "yellowpages" },
  { host: "foursquare.com", kind: "foursquare" },
  { host: "nextdoor.com", kind: "nextdoor" },
  { host: "thumbtack.com", kind: "thumbtack" },
  { host: "angi.com", kind: "angi" },
  { host: "angieslist.com", kind: "angi" },
  { host: "homeadvisor.com", kind: "other_aggregator" },
  { host: "bbb.org", kind: "bbb" },
  // link-aggregator one-pagers
  { host: "linktr.ee", kind: "linktree" },
  { host: "beacons.ai", kind: "beacons" },
  { host: "about.me", kind: "about_me" },
  { host: "carrd.co", kind: "carrd" },
  // free site-builder placeholder hosts
  { host: "sites.google.com", kind: "sites_google" },
  { host: "google.com/maps", kind: "other_aggregator" },
  { host: "wix.com/home", kind: "wix_free" },
  { host: "wixsite.com", kind: "wix_free" }, // free-tier subdomain
  { host: "weebly.com", kind: "weebly" },
  { host: "webnode.com", kind: "webnode" },
  { host: "blogspot.com", kind: "blogspot" },
  { host: "wordpress.com", kind: "wordpress" },
  // Google's free Business Profile sites — shut down in 2024, the links are dead (QA 20 Nov 2026)
  { host: "business.site", kind: "other_free_host" },
];

/** Set of kinds that mean "not a real owned website" — used by hasRealWebsite. */
const NOT_REAL_KINDS: ReadonlySet<WebsiteKind> = new Set([
  "facebook", "instagram", "twitter", "linkedin", "tiktok", "pinterest", "youtube",
  "yelp", "yellowpages", "foursquare", "nextdoor", "thumbtack", "angi", "bbb",
  "linktree", "beacons", "about_me", "carrd",
  "sites_google", "wix_free", "weebly", "webnode", "blogspot", "wordpress",
  "other_social", "other_aggregator", "other_free_host",
]);

/**
 * Classify a URL into a WebsiteKind.
 * - null/blank → 'none'
 * - unparseable → 'none'
 * - matches a known social/aggregator/free-host → that platform's kind
 * - otherwise → 'real' (an owned domain)
 */
export function classifyWebsite(url: string | null | undefined): WebsiteKind {
  if (!url) return "none";
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "none";
  }
  for (const { host: pattern, kind } of HOST_TO_KIND) {
    if (host === pattern || host.endsWith("." + pattern)) return kind;
  }
  return "real";
}

/**
 * Returns true ONLY if the URL points at a real, owned website.
 * `null` / blank → false (no website at all)
 * Social/listing/aggregator URL → false (we treat these as "no real site")
 * `https://joesplumbing.com` → true
 */
export function hasRealWebsite(url: string | null | undefined): boolean {
  const kind = classifyWebsite(url);
  if (kind === "none") return false;
  return !NOT_REAL_KINDS.has(kind);
}

export interface RawLead {
  has_website?: boolean;
  rating?: number | null;
  review_count?: number | null;
  phone?: string | null;
  category?: string | null;
  business_name?: string | null;
  /**
   * Google's businessStatus. CLOSED_PERMANENTLY is a hard-reject (the small,
   * obvious dead-end). CLOSED_TEMPORARILY is intentionally NOT rejected — it
   * stays a flag so the operator can decide.
   */
  business_status?: "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY" | null;
  /** Review-site leads: the robot's email, so a lead with only an email still counts as reachable. */
  email?: string | null;
}

export interface QualifyResult {
  passes: boolean;
  reason: string | null;
  /** Optional human-readable extra context (e.g. "got: store"). */
  detail?: string;
  /** True when Google's category/name didn't contain a niche keyword. NOT a
   *  rejection — the lead still passes; this is a soft flag for the operator
   *  (Google already ranked it relevant to the search). */
  category_off_niche?: boolean;
}

/**
 * Crude morphological stem so a niche search term matches Google's category
 * wording across agent/gerund forms: "roofer"/"roofing" → "roof",
 * "plumber"/"plumbing" → "plumb", "landscaper"/"landscaping" → "landscap".
 * Strips ONE common suffix and only when the remaining stem is ≥4 chars
 * (shorter stems over-match). The stem is a prefix of every inflected form, so
 * we substring-match it against the raw (un-stemmed) haystack. Deliberately
 * minimal — not a full Porter stemmer.
 */
function stem(word: string): string {
  for (const suf of ["ing", "ers", "er", "ed", "s"]) {
    if (word.endsWith(suf) && word.length - suf.length >= 4) {
      return word.slice(0, -suf.length);
    }
  }
  return word;
}

/** Tokenize a niche into matchable keyword stems (≥3 chars, no filler). */
function nicheTokens(niche: string): string[] {
  return niche
    .toLowerCase()
    .split(/[\s,/-]+/)
    .filter((t) => t.length >= 3 && !FILLER_WORDS.has(t))
    .map(stem);
}

/**
 * Curated synonym phrases the crude stemmer CANNOT bridge — different word
 * roots (dentist↔dental) or trade synonyms (hvac↔heating) that Google uses in
 * its category strings. Keyed by a niche substring; values are full lowercase
 * phrases we substring-match against the category/name haystack.
 *
 * Why full phrases, not tokens: short alias tokens cause false NEGATIVES
 * (e.g. "air" from "air conditioning" hides inside "Car rep<air>"). Matching
 * the whole phrase keeps the hint precise. Skewed toward over-matching on
 * purpose — `category_off_niche` is a soft operator hint, never a reject, so a
 * missed flag is cheaper than a wrong one. Add a niche here when its Google
 * category legitimately uses words your search term doesn't contain.
 */
const NICHE_ALIASES: Record<string, string[]> = {
  dentist: ["dental"],
  dental: ["dentist"],
  chiropractor: ["chiropractic"],
  chiropractic: ["chiropractor"],
  hvac: ["heating", "air conditioning", "furnace", "cooling"],
  lawyer: ["attorney", "law firm", "legal"],
  attorney: ["lawyer", "law firm", "legal"],
  electrician: ["electrical"],
  realtor: ["real estate", "realty"],
  optometrist: ["optometry", "eye care", "optical", "vision"],
  veterinarian: ["veterinary"],
  mechanic: ["auto repair", "car repair", "automotive"],
};

/** Synonym phrases to also accept for a niche (see NICHE_ALIASES). */
function nicheAliases(niche: string): string[] {
  const lower = niche.toLowerCase();
  const out: string[] = [];
  for (const [key, phrases] of Object.entries(NICHE_ALIASES)) {
    if (lower.includes(key)) out.push(...phrases);
  }
  return out;
}

/**
 * SOFT relevance signal: true when neither the searched niche's keyword stems
 * NOR any curated synonym phrase (see NICHE_ALIASES) appear in Google's category
 * OR the business name. Not a reject — see the call site in qualifies(). Exported
 * so the backfill script recomputes the stored `category_off_niche` column with
 * the EXACT same rule (no logic drift).
 */
export function isCategoryOffNiche(
  targetNiche: string | null | undefined,
  category: string | null | undefined,
  businessName: string | null | undefined,
): boolean {
  if (!targetNiche) return false;
  const tokens = nicheTokens(targetNiche);
  // Nothing left to match after stripping filler (e.g. "personal company").
  if (tokens.length === 0) return false;
  const haystack = [category ?? "", businessName ?? ""].join(" ").toLowerCase();
  // Direct stem hit (roofer→roof in "Roofing contractor")…
  if (tokens.some((t) => haystack.includes(t))) return false;
  // …or a curated synonym phrase (dentist→"dental", hvac→"heating").
  return !nicheAliases(targetNiche).some((a) => haystack.includes(a));
}

/** Max age of a closure signal before it is considered stale. */
export const MAX_SIGNAL_AGE_DAYS = 30;

/** Fields a signal lead (WARN closure etc.) carries; Google leads omit them. */
export interface SignalFields {
  signal_type?: string | null;
  /** ISO date (YYYY-MM-DD). */
  signal_date?: string | null;
  signal_meta?: { employees_affected?: number | null } | null;
}

export interface QualifyOpts {
  minEmployees?: number;
  now?: Date;
}

export function qualifies(
  lead: RawLead & SignalFields,
  targetNiche?: string | null,
  opts: QualifyOpts = {},
): QualifyResult {
  // Signal leads (closures/layoffs) have no Google rating/reviews/phone, so
  // those gates are skipped; freshness + size gates apply instead.
  // Review-site leads (low rating on Trustpilot / TripAdvisor): the rating range was applied by the source, so only
  // check that there is some way to reach them.
  if (lead.signal_type === "review_site") {
    return lead.phone || lead.email || lead.has_website
      ? { passes: true, reason: null, category_off_niche: false }
      : { passes: false, reason: "no_contact", category_off_niche: false };
  }
  if (lead.signal_type) {
    // Exhibitor leads are good for the whole year (a booth at a 2026 show is the signal), so no staleness gate.
    if (lead.signal_date && lead.signal_type !== "exhibitor") {
      const ageMs = (opts.now ?? new Date()).getTime() - new Date(lead.signal_date).getTime();
      if (ageMs > MAX_SIGNAL_AGE_DAYS * 86_400_000) {
        return { passes: false, reason: "stale_signal", detail: lead.signal_date };
      }
    }
    const employees = lead.signal_meta?.employees_affected;
    if (opts.minEmployees != null && employees != null && employees < opts.minEmployees) {
      return { passes: false, reason: "below_min_employees", detail: `${employees} employees` };
    }
    return { passes: true, reason: null, category_off_niche: false };
  }

  // has_website is intentionally NOT a reject here — website-having leads are
  // kept and routed downstream (audit → improve_website, or drop if healthy).

  // Small/obvious dead-end: Google has explicitly marked this listing as
  // permanently closed. CLOSED_TEMPORARILY is NOT rejected — operator
  // decides per the detect-don't-auto-reject policy.
  if (lead.business_status === "CLOSED_PERMANENTLY") {
    return { passes: false, reason: "closed_permanently" };
  }

  // A business with no reviews has no rating yet: that is not a low rating (1 Dec 2026). Only a real rating under
  // MIN_RATING is left out.
  const hasRating = (lead.review_count ?? 0) > 0 && lead.rating != null && lead.rating > 0;
  if (hasRating && (lead.rating as number) < MIN_RATING) {
    return { passes: false, reason: "low_rating", detail: `${(lead.rating as number).toFixed(1)}★` };
  }

  // No minimum number of reviews any more (operator, 1 Dec 2026: "we don't care if it's fewer than 3 reviews, we are
  // looking for customers"). A new business with 0–2 reviews is often the one that needs a website most. The
  // "few_reviews" reason stays in the labels below for batches rejected before this change.

  if (!lead.phone) return { passes: false, reason: "no_phone" };

  // Category relevance is a SOFT FLAG, not a reject. Google already ranked
  // these results for the niche query, so we keep the lead qualified and only
  // flag it for the operator to eyeball. Stemming bridges morphological
  // variants ("roofer" → "roof" hits "Roofing contractor"). (Detect, don't reject.)
  const categoryOffNiche = isCategoryOffNiche(targetNiche, lead.category, lead.business_name);

  return { passes: true, reason: null, category_off_niche: categoryOffNiche };
}

/** Human-friendly labels for the rejection_reasons aggregate on the batch. */
export const REJECTION_REASON_LABEL: Record<string, string> = {
  // 'has_website' kept for legacy rows scraped before the audit/offer split.
  has_website: "Already has a real website",
  good_website: "Has a healthy modern website (no build/improve angle)", // legacy only — not emitted by current pipeline (leads are kept as has_website, not rejected)
  closed_permanently: "Permanently closed (per Google)",
  low_rating: `Rating below ${MIN_RATING.toFixed(1)} stars`,
  few_reviews: `Fewer than ${MIN_REVIEWS} reviews`,
  no_phone: "No phone number",
  category_mismatch: "Doesn't look like the niche you searched",
  stale_signal: `Closure signal older than ${MAX_SIGNAL_AGE_DAYS} days`,
  below_min_employees: "Fewer employees affected than the search minimum",
  duplicate_company: "Re-notice of a company already in this search",
  wrong_country: "Business is in a different country than the search",
  wrong_state: "Business is in a different US state than the search's city",
};
