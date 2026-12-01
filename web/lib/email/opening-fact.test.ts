/**
 * opening-fact.test.ts — the one measured fact a first email opens with.
 *
 * Inputs:  sample lead facts (Google reviews, the website check's measurements)
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { factsFromLead, openingFact, type LeadFacts, type SiteChecks } from "./opening-fact";

const NOW = new Date("2026-12-01T12:00:00.000Z");
const GOOD_CHECKS: SiteChecks = { https: true, mobile_meta: true, load_seconds: 2, copyright_year: 2026, has_booking: true };
const site = (checks: Partial<SiteChecks>, checkedAt = "2026-11-28T10:00:00.000Z"): LeadFacts => ({
  googleRating: null,
  googleReviews: null,
  site: { checks: { ...GOOD_CHECKS, ...checks }, checkedAt },
});

describe("openingFact", () => {
  it("new website: quotes the Google reviews from 5 up, with the rating", () => {
    const f = openingFact("website_build", { googleRating: 4.8, googleReviews: 52, site: null }, NOW);
    expect(f).toMatchObject({ kind: "google_reviews", label: "52 Google reviews (4.8★)" });
    expect(f?.text).toBe("52 reviews on Google (4.8★)");
    expect(openingFact("website_build", { googleRating: null, googleReviews: 12, site: null }, NOW)?.text).toBe("12 reviews on Google");
    expect(openingFact("website_build", { googleRating: 5, googleReviews: 4, site: null }, NOW)).toBeNull();
  });

  it("redesign: the first problem found, in a fixed order", () => {
    expect(openingFact("website_redesign", site({ mobile_meta: false, https: false }), NOW)?.kind).toBe("not_mobile");
    expect(openingFact("website_redesign", site({ https: false, load_seconds: 9 }), NOW)?.kind).toBe("not_secure");
    expect(openingFact("website_redesign", site({ load_seconds: 7.4, copyright_year: 2017 }), NOW)).toMatchObject({
      kind: "slow",
      text: "it took about 7 seconds to load when I opened it",
    });
    expect(openingFact("website_redesign", site({ copyright_year: 2017, has_booking: false }), NOW)).toMatchObject({
      kind: "old_year",
      text: "the most recent year I could find on it is 2017",
    });
    expect(openingFact("website_redesign", site({ has_booking: false }), NOW)?.kind).toBe("no_booking");
  });

  it("redesign: nothing found, nothing quoted (the email stays as it is)", () => {
    expect(openingFact("website_redesign", site({}), NOW)).toBeNull();
    // A load just over the "slow" line or a year two back is not worth quoting.
    expect(openingFact("website_redesign", site({ load_seconds: 5.5, copyright_year: 2024 }), NOW)).toBeNull();
    expect(openingFact("website_redesign", site({ load_seconds: null, copyright_year: null }), NOW)).toBeNull();
  });

  it("AI booking: only when the homepage has no booking", () => {
    expect(openingFact("ai_booking", site({ has_booking: false }), NOW)).toMatchObject({ kind: "no_booking" });
    expect(openingFact("ai_booking", site({ has_booking: true, mobile_meta: false }), NOW)).toBeNull();
  });

  it("never uses a check older than 90 days, and says when it was checked", () => {
    expect(openingFact("website_redesign", site({ mobile_meta: false }, "2026-08-01T00:00:00.000Z"), NOW)).toBeNull();
    expect(openingFact("website_redesign", site({ mobile_meta: false }), NOW)?.checkedAt).toBe("2026-11-28T10:00:00.000Z");
  });

  it("Google Maps optimization: the same Google reviews fact as a new website (1 Dec 2026)", () => {
    expect(openingFact("google_maps", { googleRating: 4.8, googleReviews: 52, site: null }, NOW)?.text).toBe("52 reviews on Google (4.8★)");
    expect(openingFact("google_maps", { googleRating: 5, googleReviews: 4, site: null }, NOW)).toBeNull();
  });
  it("other offers get no fact", () => {
    const all = { googleRating: 4.8, googleReviews: 52, site: site({ mobile_meta: false, has_booking: false }).site };
    for (const k of ["ai_receptionist", "seo", "buy_inventory", "booth_build", "reputation_mgmt", "custom"] as const) {
      expect(openingFact(k, all, NOW), k).toBeNull();
    }
  });
});

describe("factsFromLead", () => {
  it("reads the lead row and the saved website check", () => {
    const f = factsFromLead({
      rating: 4.6,
      review_count: 31,
      website_review: { checked_at: "2026-11-28T10:00:00.000Z", checks: { https: false, mobile_meta: true, load_seconds: 3, copyright_year: 2020, has_booking: false } },
    });
    expect(f).toEqual({
      googleRating: 4.6,
      googleReviews: 31,
      site: { checkedAt: "2026-11-28T10:00:00.000Z", checks: { https: false, mobile_meta: true, load_seconds: 3, copyright_year: 2020, has_booking: false } },
    });
  });

  it("a missing, half-written or re-checking review gives no site facts", () => {
    expect(factsFromLead({ rating: null, review_count: null, website_review: null }).site).toBeNull();
    expect(factsFromLead({ website_review: { pending_at: "2026-11-30T00:00:00Z" } }).site).toBeNull();
    expect(factsFromLead({ website_review: { checked_at: "2026-11-28T10:00:00Z", checks: { https: "yes" } } }).site).toBeNull();
    expect(factsFromLead({ rating: "4.5" as unknown as number, review_count: 10 }).googleRating).toBe(4.5);
  });
});

describe("no real website found (review fix, 1 Dec 2026)", () => {
  it("never quotes a page the check said isn't their site", () => {
    const f = { googleRating: null, googleReviews: null, site: { checks: { https: false, mobile_meta: false, load_seconds: 9, copyright_year: 2015, has_booking: false }, checkedAt: "2026-11-28T10:00:00.000Z", verdict: "no_website" } };
    expect(openingFact("website_redesign", f, NOW)).toBeNull();
    expect(openingFact("ai_booking", f, NOW)).toBeNull();
  });
  it("factsFromLead keeps the verdict", () => {
    expect(factsFromLead({ website_review: { verdict: "no_website", checked_at: "2026-11-28T10:00:00Z", checks: { https: true, mobile_meta: true, has_booking: false } } }).site?.verdict).toBe("no_website");
  });
});
