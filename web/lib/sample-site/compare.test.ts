import { describe, expect, it } from "vitest";
import { compareInput, comparePageHtml, compareUrlFrom, isOurComparePage, measuredProblems } from "./compare";
import type { SiteSignals } from "@/lib/leads/website-review";

const NOW = new Date("2026-12-01T12:00:00Z");
const GOOD: SiteSignals = {
  final_url: "https://www.joesplumbing.com/",
  https: true,
  mobile_meta: true,
  load_seconds: 2,
  copyright_year: 2026,
  has_contact_form: true,
  has_booking: true,
  platform: "Wix",
  title: "Joe's",
};
const REVIEW = {
  verdict: "old_website",
  summary: "Looks dated and cramped.", // the AI's opinion: never on the page
  reasons: ["Old design"],
  screenshot_url: "https://x.supabase.co/storage/v1/object/public/lead-screenshots/website-reviews/L1.jpg?v=1",
  checks: { ...GOOD, https: false, mobile_meta: false, load_seconds: 7.4, copyright_year: 2019, has_booking: false },
  checked_at: "2026-11-20T10:00:00Z",
};
const LEAD = { business_name: "Joe's Plumbing", demo_url: "https://joes-plumbing.pages.dev", screenshot_url: null, website_review: REVIEW };

describe("measuredProblems", () => {
  it("lists only what we measured as bad, in plain words", () => {
    expect(measuredProblems(REVIEW.checks)).toEqual([
      `Browsers mark it as "Not secure" (no https)`,
      "The page doesn't adjust to a phone screen",
      "It took 7.4 seconds to load",
      "The most recent year on it is 2019",
      "No way to book online on the homepage",
    ]);
  });
  it("a site that passed everything has nothing listed", () => {
    expect(measuredProblems(GOOD)).toEqual([]);
  });
});

describe("compareInput", () => {
  it("needs a demo, a website check with a screenshot, and a check under 90 days old", () => {
    expect(compareInput(LEAD, NOW)).toMatchObject({ business: "Joe's Plumbing", theirHost: "joesplumbing.com", ourShot: null });
    expect(compareInput({ ...LEAD, demo_url: null }, NOW)).toBeNull();
    expect(compareInput({ ...LEAD, website_review: { ...REVIEW, screenshot_url: null } }, NOW)).toBeNull();
    expect(compareInput({ ...LEAD, website_review: { ...REVIEW, checks: undefined } }, NOW)).toBeNull();
    expect(compareInput({ ...LEAD, website_review: { ...REVIEW, checked_at: "2026-07-01T00:00:00Z" } }, NOW)).toBeNull();
    expect(compareInput({ ...LEAD, website_review: null }, NOW)).toBeNull();
  });
  it("uses our demo screenshot when there is one", () => {
    expect(compareInput({ ...LEAD, screenshot_url: "https://x.supabase.co/s/L1.png" }, NOW)?.ourShot).toBe("https://x.supabase.co/s/L1.png");
  });
});

describe("comparePageHtml", () => {
  it("their site left, our sample right, the measured problems below, never the AI's opinion", () => {
    const html = comparePageHtml(compareInput(LEAD, NOW)!);
    expect(html.indexOf("Your website today")).toBeLessThan(html.indexOf("Our sample for you"));
    expect(html).toContain(REVIEW.screenshot_url.replace(/&/g, "&amp;"));
    expect(html).toContain('<iframe src="/"');
    expect(html).toContain("It took 7.4 seconds to load");
    expect(html).toContain("Checked on 20 Nov 2026.");
    expect(html).not.toContain("Looks dated");
    expect(html).not.toContain("Old design");
    expect(html).toContain("@media (max-width:720px){.grid{grid-template-columns:1fr}");
    expect(html).toContain('<meta name="robots" content="noindex">');
  });
  it("carries our mark, so a later publish knows it may replace it", () => {
    expect(isOurComparePage(comparePageHtml(compareInput(LEAD, NOW)!))).toBe(true);
    expect(isOurComparePage("<html><body>The template's own compare page</body></html>")).toBe(false);
  });
  it("no measured problems = no list", () => {
    const html = comparePageHtml({ ...compareInput(LEAD, NOW)!, problems: [] });
    expect(html).not.toContain("What we measured");
  });
  it("escapes the business name", () => {
    expect(comparePageHtml({ ...compareInput(LEAD, NOW)!, business: "<b>x</b>" })).not.toContain("<b>x</b>");
  });
});

describe("compareUrlFrom", () => {
  it("reads the published link from the website check, else null", () => {
    expect(compareUrlFrom({ ...REVIEW, compare_url: "https://joes-plumbing.pages.dev/compare" })).toBe("https://joes-plumbing.pages.dev/compare");
    expect(compareUrlFrom(REVIEW)).toBeNull();
    expect(compareUrlFrom({ compare_url: "javascript:alert(1)" })).toBeNull();
    expect(compareUrlFrom(null)).toBeNull();
  });
});

describe("compareInput: never for a page that isn't really their site (review fix, 1 Dec 2026)", () => {
  it("a check that found no real website (parked, directory, another business) gets no compare page", () => {
    expect(compareInput({ ...LEAD, website_review: { ...REVIEW, verdict: "no_website" } }, NOW)).toBeNull();
    expect(compareInput({ ...LEAD, website_review: { ...REVIEW, verdict: "old_website" } }, NOW)).not.toBeNull();
  });
});
