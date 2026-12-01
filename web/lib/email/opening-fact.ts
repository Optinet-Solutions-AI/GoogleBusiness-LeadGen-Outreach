/**
 * email/opening-fact.ts — the one thing we measured that a ready-made first email opens with (1 Dec 2026). Pure.
 *
 * Inputs:  the lead's Google reviews (leads.rating / review_count) and the AI website check's measurements
 *          (leads.website_review.checks + checked_at)
 * Outputs: openingFact(offer, facts) → the fact for that offer's first email, or null (the email stays as it was);
 *          factsFromLead(row) → the facts, read safely from a lead row
 * Used by: lib/email/service-templates.ts (fills it in), lib/email/compose-context.ts, components/outreach/useEmailCompose.ts,
 *          lib/campaigns/batch-email.ts (batch email, Autopilot, automatic contact forms)
 *
 * Operator decision (1 Dec 2026, from the competitor review): every first email opens with one fact we measured
 * instead of a line that fits any business. Only measurements, never the AI's opinion of the site; a check older than
 * 90 days is not quoted (sites change); offers we measure nothing new for (AI receptionist, SEO, closures, exhibitors,
 * reputation) get no fact.
 */
import type { ServiceKey } from "@/lib/email/service-templates";

export type OpeningKind = "google_reviews" | "not_mobile" | "not_secure" | "slow" | "old_year" | "no_booking";

/** The website check's measurements the facts are taken from (a subset of website-review.ts SiteSignals). */
export interface SiteChecks {
  https: boolean;
  mobile_meta: boolean;
  load_seconds: number | null;
  copyright_year: number | null;
  has_booking: boolean;
}

export interface LeadFacts {
  googleRating: number | null;
  googleReviews: number | null;
  /** verdict: the check's own (no_website = the page isn't really their site: never quoted). */
  site: { checks: SiteChecks; checkedAt: string; verdict?: string | null } | null;
}

export interface OpeningFact {
  kind: OpeningKind;
  /** Words that slot into the email's first sentence ("52 reviews on Google (4.8★)", "it took about 7 seconds …"). */
  text: string;
  /** Shown beside the email in the Send email window ("Opening fact: …"). */
  label: string;
  /** When the website was checked (null for Google reviews, which come from the search). */
  checkedAt: string | null;
}

/** Fewest Google reviews worth quoting ("3 reviews and no website" says little). */
export const MIN_REVIEWS = 5;
/** A check older than this is not quoted. */
export const MAX_CHECK_AGE_DAYS = 90;
/** Slower than this is quoted (the website check's own "slow" line is 4 s; quote only the clearly slow). */
const SLOW_QUOTE_SECONDS = 6;
/** A newest year this many years back or more is quoted. */
const OLD_YEAR_GAP = 3;

/** The fact this offer's first email opens with, or null. */
export function openingFact(offer: ServiceKey, f: LeadFacts, now: Date = new Date()): OpeningFact | null {
  // Google Maps optimization opens with the same measured fact: their Google reviews (1 Dec 2026).
  if (offer === "website_build" || offer === "google_maps") return reviewsFact(f);
  const site = freshSite(f, now);
  if (!site) return null;
  const c = site.checks;
  const at = site.checkedAt;
  if (offer === "ai_booking") return c.has_booking ? null : noBooking(at);
  if (offer !== "website_redesign") return null;

  if (!c.mobile_meta) {
    return { kind: "not_mobile", text: "noticed the page doesn't adjust to a phone screen", label: "page doesn't fit a phone screen", checkedAt: at };
  }
  if (!c.https) {
    return { kind: "not_secure", text: `noticed browsers mark it as "Not secure"`, label: `browsers mark it "Not secure"`, checkedAt: at };
  }
  if (c.load_seconds != null && c.load_seconds > SLOW_QUOTE_SECONDS) {
    const s = Math.round(c.load_seconds);
    return { kind: "slow", text: `it took about ${s} seconds to load when I opened it`, label: `took about ${s} seconds to load`, checkedAt: at };
  }
  if (c.copyright_year != null && now.getUTCFullYear() - c.copyright_year >= OLD_YEAR_GAP) {
    return {
      kind: "old_year",
      text: `the most recent year I could find on it is ${c.copyright_year}`,
      label: `newest year on the site is ${c.copyright_year}`,
      checkedAt: at,
    };
  }
  if (!c.has_booking) return noBooking(at);
  return null;
}

function noBooking(at: string): OpeningFact {
  return { kind: "no_booking", text: "couldn't see a way to book online on your homepage", label: "no online booking on the homepage", checkedAt: at };
}

function reviewsFact(f: LeadFacts): OpeningFact | null {
  const n = f.googleReviews;
  if (n == null || n < MIN_REVIEWS) return null;
  const stars = f.googleRating != null && f.googleRating > 0 ? ` (${f.googleRating}★)` : "";
  return { kind: "google_reviews", text: `${n} reviews on Google${stars}`, label: `${n} Google reviews${stars}`, checkedAt: null };
}

function freshSite(f: LeadFacts, now: Date): LeadFacts["site"] {
  if (!f.site || f.site.verdict === "no_website") return null;
  const t = Date.parse(f.site.checkedAt);
  if (!Number.isFinite(t) || now.getTime() - t > MAX_CHECK_AGE_DAYS * 86_400_000) return null;
  return f.site;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/** The facts from a lead row (rating may come back as text from a numeric column; a half-written review is ignored). */
export function factsFromLead(row: { rating?: unknown; review_count?: unknown; website_review?: unknown }): LeadFacts {
  return { googleRating: num(row.rating), googleReviews: num(row.review_count), site: siteFrom(row.website_review) };
}

function siteFrom(raw: unknown): LeadFacts["site"] {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { checks?: unknown; checked_at?: unknown; verdict?: unknown };
  if (typeof r.checked_at !== "string" || !r.checks || typeof r.checks !== "object") return null;
  const c = r.checks as Record<string, unknown>;
  if (typeof c.https !== "boolean" || typeof c.mobile_meta !== "boolean" || typeof c.has_booking !== "boolean") return null;
  return {
    ...(typeof r.verdict === "string" ? { verdict: r.verdict } : {}),
    checkedAt: r.checked_at,
    checks: {
      https: c.https,
      mobile_meta: c.mobile_meta,
      load_seconds: num(c.load_seconds),
      copyright_year: num(c.copyright_year),
      has_booking: c.has_booking,
    },
  };
}
