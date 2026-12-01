/**
 * leads/lead-tags.test.ts — the three labels on a lead row: the gap, how to reach them, and why this lead.
 *
 * Inputs:  sample leads
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { gapTag, leadTags, reachTag, whyLine, type TagLead } from "./lead-tags";

const lead = (over: Partial<TagLead> = {}): TagLead => ({
  rating: 4.8,
  review_count: 52,
  email: null,
  verification_status: null,
  phone: "+1 512 555 0100",
  website_url: null,
  website_kind: null,
  has_website: false,
  contact_page_url: null,
  social_page: null,
  signal_type: null,
  verdict: null,
  has_booking: null,
  site_reason: null,
  ...over,
});

describe("gapTag", () => {
  it("no website: from the AI check, or with no real website when it hasn't run", () => {
    expect(gapTag(lead({ verdict: "no_website" }))).toEqual({ key: "no_website", label: "No website" });
    expect(gapTag(lead({ has_website: false }))).toEqual({ key: "no_website", label: "No website" });
    // A Facebook page is not a website.
    expect(gapTag(lead({ has_website: true, website_url: "https://facebook.com/joes", website_kind: "facebook" }))).toEqual({ key: "no_website", label: "No website" });
  });
  it("old website, and a good website with no online booking", () => {
    expect(gapTag(lead({ has_website: true, website_url: "https://joes.com", verdict: "old_website" }))).toEqual({ key: "old_website", label: "Old website" });
    expect(gapTag(lead({ has_website: true, website_url: "https://joes.com", verdict: "good_website", has_booking: false }))).toEqual({ key: "no_booking", label: "No online booking" });
  });
  it("a good website with booking: the rating gap if there is one, else none", () => {
    expect(gapTag(lead({ has_website: true, website_url: "https://joes.com", verdict: "good_website", has_booking: true, rating: 3.6, review_count: 25 }))).toEqual({ key: "low_rating", label: "Low rating" });
    expect(gapTag(lead({ has_website: true, website_url: "https://joes.com", verdict: "good_website", has_booking: true }))).toBeNull();
  });
  it("a website not checked yet: nothing claimed", () => {
    expect(gapTag(lead({ has_website: true, website_url: "https://joes.com" }))).toBeNull();
  });
  it("low rating needs 10+ reviews (3 bad reviews say little)", () => {
    expect(gapTag(lead({ has_website: true, website_url: "https://x.com", verdict: "good_website", has_booking: true, rating: 3.2, review_count: 4 }))).toBeNull();
  });
  it("leads from other sources say what they are", () => {
    expect(gapTag(lead({ signal_type: "review_site" }))).toEqual({ key: "low_rating", label: "Low rating" });
    expect(gapTag(lead({ signal_type: "closure" }))).toEqual({ key: "closing", label: "Closing down" });
    expect(gapTag(lead({ signal_type: "bankruptcy" }))).toEqual({ key: "closing", label: "Closing down" });
    expect(gapTag(lead({ signal_type: "exhibitor" }))).toEqual({ key: "exhibitor", label: "Exhibitor" });
  });
});

describe("reachTag", () => {
  it("an email that passed the checks is ready; one not checked yet says so", () => {
    expect(reachTag(lead({ email: "joe@joes.com", verification_status: "valid" }))).toEqual({ key: "email", label: "Email ready" });
    expect(reachTag(lead({ email: "joe@joes.com", verification_status: "likely" }))).toEqual({ key: "email", label: "Email ready" });
    expect(reachTag(lead({ email: "joe@joes.com", verification_status: "catch-all" }))).toEqual({ key: "email", label: "Email ready" });
    expect(reachTag(lead({ email: "joe@joes.com", verification_status: null }))).toEqual({ key: "email_unchecked", label: "Email not checked" });
  });
  it("no usable email: their own contact form, then phone, then Facebook / Instagram", () => {
    expect(reachTag(lead({ email: "bad@x", verification_status: "invalid", has_website: true, website_url: "https://joes.com" }))).toEqual({ key: "form", label: "Contact form" });
    expect(reachTag(lead({ contact_page_url: "https://joes.com/contact" }))).toEqual({ key: "form", label: "Contact form" });
    expect(reachTag(lead())).toEqual({ key: "phone", label: "Phone only" });
    expect(reachTag(lead({ phone: null, social_page: "Facebook" }))).toEqual({ key: "social", label: "Facebook only" });
    expect(reachTag(lead({ phone: null }))).toEqual({ key: "none", label: "No way to reach" });
  });
  it("a social page as the website is not a contact form", () => {
    expect(reachTag(lead({ phone: null, has_website: true, website_url: "https://instagram.com/joes", website_kind: "instagram", social_page: "Instagram" }))).toEqual({ key: "social", label: "Instagram only" });
  });
});

describe("whyLine", () => {
  it("no website: their reviews", () => {
    expect(whyLine(lead({ verdict: "no_website" }))).toBe("No website · 52 reviews at 4.8★");
    expect(whyLine(lead({ verdict: "no_website", review_count: 1, rating: 5 }))).toBe("No website · 1 review at 5.0★");
    expect(whyLine(lead({ verdict: "no_website", review_count: 0, rating: null }))).toBe("No website · no Google reviews yet");
  });
  it("old website: the check's first finding, then reviews", () => {
    expect(whyLine(lead({ has_website: true, website_url: "https://joes.com", verdict: "old_website", site_reason: "No mobile layout" }))).toBe("No mobile layout · 52 reviews at 4.8★");
  });
  it("a long finding is shortened", () => {
    const w = whyLine(lead({ has_website: true, website_url: "https://joes.com", verdict: "old_website", site_reason: "The site still uses a 2014 template with tables for layout and no phone version at all" }));
    expect(w.length).toBeLessThanOrEqual(90);
    expect(w).toContain("…");
  });
  it("good website without booking, and low rating", () => {
    expect(whyLine(lead({ has_website: true, website_url: "https://joes.com", verdict: "good_website", has_booking: false }))).toBe("Good website, no online booking · 52 reviews at 4.8★");
    expect(whyLine(lead({ has_website: true, website_url: "https://joes.com", verdict: "good_website", has_booking: true, rating: 3.6, review_count: 25 }))).toBe("Rated 3.6★ over 25 reviews");
  });
  it("nothing to say: empty", () => {
    expect(whyLine(lead({ has_website: true, website_url: "https://joes.com", rating: null, review_count: null }))).toBe("");
  });
});

describe("leadTags", () => {
  it("all three at once", () => {
    expect(leadTags(lead({ verdict: "no_website", email: "joe@joes.com", verification_status: "valid" }))).toEqual({
      gap: { key: "no_website", label: "No website" },
      reach: { key: "email", label: "Email ready" },
      why: "No website · 52 reviews at 4.8★",
    });
  });
});
