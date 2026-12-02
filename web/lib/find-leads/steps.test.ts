/**
 * find-leads/steps.test.ts — the Find leads form's four screens: when Next is allowed, when Start is refused, and when
 * closing would throw work away.
 *
 * Inputs:  sample form states
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { FL_STEPS, firstStep, searchReady, startRefusal, wouldLoseWork } from "./steps";

describe("FL_STEPS", () => {
  it("four screens, in order", () => {
    expect(FL_STEPS.map((s) => s.label)).toEqual(["Source", "Search", "AI & next step", "Start"]);
  });
});

describe("firstStep", () => {
  it("a fresh form opens on Source; a form filled in from words or a list opens on Search, to check what was read", () => {
    expect(firstStep(false)).toBe(0);
    expect(firstStep(true)).toBe(1);
  });
});

describe("searchReady", () => {
  it("local businesses need a niche (a typed one counts; blank or spaces don't)", () => {
    expect(searchReady({ source: "local", niche: "plumber" })).toBe(true);
    expect(searchReady({ source: "local", niche: "   " })).toBe(false);
    expect(searchReady({ source: "local", niche: "" })).toBe(false);
  });

  it("my own list needs a file read, and not while it is still being read", () => {
    expect(searchReady({ source: "list", niche: "", list: { ready: false, uploading: false } })).toBe(false);
    expect(searchReady({ source: "list", niche: "", list: { ready: true, uploading: true } })).toBe(false);
    expect(searchReady({ source: "list", niche: "", list: { ready: true, uploading: false } })).toBe(true);
  });

  it("review sites: Trustpilot needs a category, TripAdvisor a city, and the lowest rating can't be above the highest", () => {
    const base = { minRating: 1, maxRating: 3.5, category: "car_dealer", city: "" };
    expect(searchReady({ source: "reviews", niche: "", reviews: { ...base, site: "trustpilot" } })).toBe(true);
    expect(searchReady({ source: "reviews", niche: "", reviews: { ...base, site: "trustpilot", category: " " } })).toBe(false);
    expect(searchReady({ source: "reviews", niche: "", reviews: { ...base, site: "tripadvisor" } })).toBe(false);
    expect(searchReady({ source: "reviews", niche: "", reviews: { ...base, site: "tripadvisor", city: "Austin" } })).toBe(true);
    expect(searchReady({ source: "reviews", niche: "", reviews: { ...base, site: "trustpilot", minRating: 4, maxRating: 3 } })).toBe(false);
  });

  it("closing businesses and conference exhibitors are always ready (their fields have defaults)", () => {
    expect(searchReady({ source: "closing", niche: "" })).toBe(true);
    expect(searchReady({ source: "exhibitors", niche: "" })).toBe(true);
  });
});

describe("startRefusal", () => {
  it("working them yourself never refuses here", () => {
    expect(startRefusal({ autopilot: false, list: false, anyNiche: true, city: "" })).toBeNull();
  });
  it("Autopilot needs one kind of business and a city; a list needs neither", () => {
    expect(startRefusal({ autopilot: true, list: false, anyNiche: true, city: "Austin, TX" })).toBe("Autopilot needs one kind of business. Pick a niche on Search.");
    expect(startRefusal({ autopilot: true, list: false, anyNiche: false, city: "  " })).toBe("Autopilot needs a city. Add one on Search.");
    expect(startRefusal({ autopilot: true, list: false, anyNiche: false, city: "Austin, TX" })).toBeNull();
    expect(startRefusal({ autopilot: true, list: true, anyNiche: false, city: "" })).toBeNull();
    expect(startRefusal({ autopilot: false, list: false, anyNiche: false, city: " ", needsCity: "Yelp" })).toBe("Yelp needs a city. Add one on Search.");
    expect(startRefusal({ autopilot: false, list: false, anyNiche: false, city: "Knoxville, TN", needsCity: "Yelp" })).toBeNull();
  });
});

describe("wouldLoseWork", () => {
  it("nothing changed and nothing read: closing loses nothing", () => {
    expect(wouldLoseWork({ changed: false, prefilled: false, listRead: false })).toBe(false);
  });
  it("anything picked or typed, a form filled in from words, or a list read: ask first", () => {
    expect(wouldLoseWork({ changed: true, prefilled: false, listRead: false })).toBe(true);
    expect(wouldLoseWork({ changed: false, prefilled: true, listRead: false })).toBe(true);
    expect(wouldLoseWork({ changed: false, prefilled: false, listRead: true })).toBe(true);
  });
});
