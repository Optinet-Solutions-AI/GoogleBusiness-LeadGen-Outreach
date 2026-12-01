/**
 * offer-menu.test.ts — the Send email / Call with AI offer list puts this lead's recommended offers on top
 * (operator, 1 Dec 2026: "put the recommendation on top so it gets the priority").
 *
 * Inputs:  a segment + the lead's default offer
 * Outputs: assertions only
 * Used by: vitest
 */
import { describe, expect, it } from "vitest";
import { callOfferMenu, offerMenu, rowOffer } from "./offer-menu";

describe("offerMenu", () => {
  it("a lead with a good website: its fitting offers first (default first), then the rest, Write my own last", () => {
    const m = offerMenu("has_website", "ai_receptionist");
    expect(m.recommended).toEqual(["ai_receptionist", "ai_booking", "seo", "google_maps"]);
    expect(m.others[m.others.length - 1]).toBe("custom");
    expect(m.others).toContain("website_build");
    expect(m.others).not.toContain("seo");
  });
  it("no website: the new website first, Google Maps next", () => {
    expect(offerMenu("no_website", "website_build").recommended.slice(0, 2)).toEqual(["website_build", "google_maps"]);
  });
  it("the default offer always leads, even when the segment lists it later", () => {
    expect(offerMenu("old_website", "seo").recommended[0]).toBe("seo");
  });
  it("an unknown segment: just the default offer is recommended", () => {
    expect(offerMenu(null, "website_build").recommended).toEqual(["website_build"]);
  });
  it("every offer shows up exactly once", () => {
    const m = offerMenu("has_website", "ai_receptionist");
    const all = [...m.recommended, ...m.others];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("callOfferMenu (Call with AI: only offers that have a calling script)", () => {
  it("recommended first, then the other offers that can be called, nothing without a script", () => {
    const withScript = ["website_build", "ai_receptionist", "seo", "booth_build"];
    expect(callOfferMenu(withScript, "has_website", "ai_receptionist")).toEqual([
      { key: "ai_receptionist", recommended: true },
      { key: "seo", recommended: true },
      { key: "website_build", recommended: false },
      { key: "booth_build", recommended: false },
    ]);
  });
  it("no scripts: nothing to pick", () => {
    expect(callOfferMenu([], "no_website", "website_build")).toEqual([]);
  });
});

describe("rowOffer (Leads list: what Send email will offer, 1 Dec 2026)", () => {
  it("names the lead's recommended offer in short words", () => {
    expect(rowOffer({ call_segment: "has_website" })).toEqual({ key: "ai_receptionist", label: "AI voice agent" });
    expect(rowOffer({ call_segment: "no_website" })).toEqual({ key: "website_build", label: "New website" });
    expect(rowOffer({ call_segment: "exhibitor" })).toEqual({ key: "booth_build", label: "Exhibition stand" });
  });
  it("works it out from the website when the segment isn't saved", () => {
    expect(rowOffer({ call_segment: null, has_website: true, needs_improvement: true }).key).toBe("website_redesign");
  });
});
