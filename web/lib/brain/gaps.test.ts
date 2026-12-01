/**
 * gaps.test.ts — the gap missions' keep-only rules: thresholds, "Waiting for the website check", never a new offer.
 *
 * Inputs:  plain lead facts
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { applyGap, cleanGap, gapCheck, gapNeedsWebsiteCheck, type GapLead } from "./gaps";

const noSite = (over: Partial<GapLead> = {}): GapLead => ({ rating: 4.6, review_count: 25, website_kind: "none", website_url: null, website_review: null, call_segment: "no_website", has_website: false, ...over });
const site = (verdict: string, over: Partial<GapLead> = {}): GapLead => ({
  rating: 4.6,
  review_count: 25,
  website_kind: "real",
  website_url: "https://joes.com",
  website_review: { verdict, checks: { has_booking: false } },
  call_segment: verdict === "old_website" ? "old_website" : verdict === "good_website" ? "has_website" : "no_website",
  has_website: verdict !== "no_website",
  ...over,
});

describe("cleanGap / needs the website check", () => {
  it("only known keys", () => {
    expect(cleanGap("low_rating")).toBe("low_rating");
    expect(cleanGap("free_pizza")).toBeNull();
    expect(gapNeedsWebsiteCheck("no_site_good_reviews")).toBe(true);
    expect(gapNeedsWebsiteCheck("low_rating")).toBe(false);
  });
});

describe("No website, good reviews", () => {
  it("keeps 10+ reviews at 4.0★+ with no website", () => {
    expect(gapCheck("no_site_good_reviews", noSite())).toEqual({ keep: true });
    expect(gapCheck("no_site_good_reviews", noSite({ review_count: 10, rating: 4.0 }))).toEqual({ keep: true });
  });
  it("leaves out the rest with a plain reason", () => {
    expect(gapCheck("no_site_good_reviews", noSite({ review_count: 9 }))).toMatchObject({ keep: false, reason: "Only 9 Google reviews (looking for 10+)" });
    expect(gapCheck("no_site_good_reviews", noSite({ rating: 3.9 }))).toMatchObject({ keep: false, reason: "Rated 3.9★ (looking for 4.0★+)" });
    expect(gapCheck("no_site_good_reviews", site("good_website"))).toMatchObject({ keep: false, reason: "Already has a website" });
  });
  it("a real website without an AI verdict is waiting, never kept blindly", () => {
    expect(gapCheck("no_site_good_reviews", site("x", { website_review: null }))).toEqual({ keep: false, reason: "Waiting for the website check", waiting: true });
    expect(gapCheck("no_site_good_reviews", site("x", { website_review: { error: "didn't load" } }))).toMatchObject({ waiting: true, reason: expect.stringContaining("Check website again") });
  });
  it("a closing business is never kept by a website mission", () => {
    expect(gapCheck("no_site_good_reviews", noSite({ signal_type: "closure" }))).toMatchObject({ keep: false });
  });
});

describe("Old website, busy", () => {
  it("keeps an old website with 20+ reviews", () => {
    expect(gapCheck("old_site_busy", site("old_website"))).toEqual({ keep: true });
    expect(gapCheck("old_site_busy", site("old_website", { review_count: 19 }))).toMatchObject({ keep: false, reason: "Only 19 Google reviews (looking for 20+)" });
    expect(gapCheck("old_site_busy", site("good_website"))).toMatchObject({ keep: false, reason: "Its website is fine" });
  });
});

describe("Good website, no online booking", () => {
  it("keeps a good website whose check found no booking", () => {
    expect(gapCheck("good_site_no_booking", site("good_website"))).toEqual({ keep: true });
    expect(gapCheck("good_site_no_booking", site("good_website", { website_review: { verdict: "good_website", checks: { has_booking: true } } }))).toMatchObject({ keep: false, reason: "Already takes bookings online" });
    expect(gapCheck("good_site_no_booking", site("good_website", { website_review: { verdict: "good_website" } }))).toMatchObject({ keep: false, reason: "Couldn't tell if they take bookings online" });
  });
});

describe("Low Google rating", () => {
  it("keeps under 4.0★ with 10+ reviews, no website check needed", () => {
    expect(gapCheck("low_rating", noSite({ rating: 3.4, review_count: 30 }))).toEqual({ keep: true });
    expect(gapCheck("low_rating", site("x", { website_review: null, rating: 3.4 }))).toEqual({ keep: true });
    expect(gapCheck("low_rating", noSite({ rating: 3.4, review_count: 4 }))).toMatchObject({ keep: false });
    expect(gapCheck("low_rating", noSite({ rating: 4.2 }))).toMatchObject({ keep: false, reason: "Rated 4.2★ (looking for under 4.0★)" });
    expect(gapCheck("low_rating", noSite({ rating: null }))).toMatchObject({ keep: false, reason: "No Google rating" });
  });
});

describe("applyGap", () => {
  const moves = { offers: ["ai_receptionist", "ai_booking", "seo"] as ("ai_receptionist" | "ai_booking" | "seo")[], channels: ["email", "form"], skip: null as string | null };
  it("no mission: unchanged", () => {
    expect(applyGap(moves, null, site("good_website"))).toBe(moves);
  });
  it("a lead that doesn't match keeps no channel and gets the reason", () => {
    expect(applyGap(moves, "good_site_no_booking", site("old_website"))).toEqual({ ...moves, channels: [], skip: "Its website is old (not this mission)" });
  });
  it("a match puts the gap's own offer first, never a new one", () => {
    expect(applyGap(moves, "good_site_no_booking", site("good_website")).offers).toEqual(["ai_booking", "ai_receptionist", "seo"]);
    const noBooking = { ...moves, offers: ["ai_receptionist"] as "ai_receptionist"[] };
    expect(applyGap(noBooking, "good_site_no_booking", site("good_website")).offers).toEqual(["ai_receptionist"]);
  });
  it("a skip the rules already made stays as it was", () => {
    const skipped = { ...moves, channels: [], skip: "Already in another Autopilot job" };
    expect(applyGap(skipped, "low_rating", noSite())).toBe(skipped);
  });
});
