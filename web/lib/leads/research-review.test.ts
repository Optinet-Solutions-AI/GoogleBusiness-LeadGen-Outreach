/**
 * research-review.test.ts — research findings as Verify / Remove lines; a replaced email / phone is never lost.
 *
 * Inputs:  sample research + lead contact fields
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { reviewRows, swapIn, samePhone, sameEmailValue, verifyAllKeys, sameSite, sameAddress, type ResearchView } from "./research-review";

const R: ResearchView = {
  summary: "Plumbers.",
  what_they_do: "Plumbing",
  owner_name: "Dana Smith",
  owner_role: "Owner",
  people: [],
  emails: ["info@joes.com", "dana@joes.com"],
  phones: ["+1 512 555 0123"],
  website: "https://joes.com",
  contact_url: "https://joes.com/contact",
  address: null,
  hours: null,
  socials: [],
  services: [],
  founded: null,
  size: null,
  reviews: null,
  sources: ["https://joes.com"],
  decisions: {},
};
const LEAD = { email: "info@joes.com", phone: "(512) 555-0123", contact_owner_name: null, contact_page_url: null };

describe("reviewRows", () => {
  it("marks what the lead already uses, and the rest as new", () => {
    const rows = reviewRows(R, LEAD);
    const state = Object.fromEntries(rows.map((r) => [r.key, r.state]));
    expect(state["email:info@joes.com"]).toBe("in_use");
    expect(state["email:dana@joes.com"]).toBe("new");
    expect(state["phone:15125550123"]).toBe("in_use");
    expect(state.owner).toBe("new");
    expect(state.contact_url).toBe("new");
    expect(state.what_they_do).toBe("new");
  });
  it("shows verified details as checked and leaves removed ones out", () => {
    const rows = reviewRows({ ...R, decisions: { what_they_do: "verified", "email:dana@joes.com": "removed" } }, LEAD);
    expect(rows.find((r) => r.key === "what_they_do")?.state).toBe("verified");
    expect(rows.some((r) => r.key === "email:dana@joes.com")).toBe(false);
  });
});

describe("swapIn", () => {
  const now = "2026-11-15T10:00:00.000Z";
  it("keeps the old main email on top and takes the new one out of the list", () => {
    const list = [{ value: "dana@joes.com", source: "research", added_at: "x" }];
    expect(swapIn(list, "info@joes.com", "dana@joes.com", sameEmailValue, now)).toEqual([
      { value: "info@joes.com", source: "replaced", added_at: now },
    ]);
  });
  it("never adds an empty or identical main value, and drops duplicates", () => {
    expect(swapIn(null, null, "a@x.com", sameEmailValue, now)).toEqual([]);
    expect(swapIn(null, "A@X.com", "a@x.com", sameEmailValue, now)).toEqual([]);
    const list = [{ value: "+1 512 000 1111", source: "replaced", added_at: "x" }];
    expect(swapIn(list, "(512) 000-1111", "+1 512 555 0123", samePhone, now)).toHaveLength(1);
  });
});

describe("samePhone", () => {
  it("matches the same number written differently", () => {
    expect(samePhone("+1 512 555 0123", "(512) 555-0123")).toBe(true);
    expect(samePhone("+1 512 555 0123", "+1 512 555 9999")).toBe(false);
    expect(samePhone(null, "")).toBe(false);
  });
});

describe("reviewRows website (QA 20 Nov 2026)", () => {
  it("an old result with a social homepage or business.site shows no Website line", () => {
    expect(reviewRows({ ...R, website: "https://www.facebook.com" }, LEAD).some((r) => r.key === "website")).toBe(false);
    expect(reviewRows({ ...R, website: "https://renuka.business.site" }, LEAD).some((r) => r.key === "website")).toBe(false);
    expect(reviewRows(R, LEAD).some((r) => r.key === "website")).toBe(true);
  });
});

describe("reviewRows email notes", () => {
  it("shows who each email reaches", () => {
    const rows = reviewRows({ ...R, emails: ["press@sony.com"], email_notes: { "press@sony.com": "PlayStation press team" } }, LEAD);
    expect(rows.find((r) => r.kind === "email")?.text).toBe("press@sony.com — PlayStation press team");
  });
});

describe("matches", () => {
  const state = (rows: ReturnType<typeof reviewRows>, key: string) => rows.find((r) => r.key === key);
  it("website matches the lead's site", () => {
    const rows = reviewRows({ ...R, website: "https://www.joes.example/home" }, { ...LEAD, website_url: "https://joes.example" });
    expect(state(rows, "website")?.state).toBe("matches");
  });
  it("homepage as contact page matches when we have a contact page", () => {
    const rows = reviewRows({ ...R, contact_url: "https://joes.example/" }, { ...LEAD, contact_page_url: "https://joes.example/contact" });
    expect(state(rows, "contact_url")?.state).toBe("matches");
  });
  it("address matches across abbreviations", () => {
    const rows = reviewRows(
      { ...R, address: "12 Smith Street, Brisbane QLD 4000, Australia" },
      { ...LEAD, address: "12 Smith St, Brisbane QLD 4000" },
    );
    expect(state(rows, "address")).toMatchObject({ state: "matches", label: "Address" });
  });
  it("area-only address is a service area", () => {
    const rows = reviewRows({ ...R, address: "Greater Brisbane, QLD" }, LEAD);
    expect(state(rows, "address")).toMatchObject({ state: "new", label: "Service area" });
  });
  it("reviews match the review count", () => {
    const rows = reviewRows({ ...R, reviews: "4.8 stars from 1,204 Google reviews" }, { ...LEAD, review_count: 1204 });
    expect(state(rows, "reviews")?.state).toBe("matches");
  });
});

describe("verifyAllKeys", () => {
  const P: ResearchView = { ...R, website: "https://other.example", services: ["Drains"], hours: "Mon-Fri 8-5" };
  it("skips emails, phones, website and filled fields", () => {
    const lead = { ...LEAD, contact_owner_name: "Dana Smith", contact_page_url: "https://joes.com/contact" };
    const keys = verifyAllKeys(reviewRows({ ...P, what_they_do: null, contact_url: null }, lead), lead);
    expect(keys).toEqual(["hours", "services"]);
  });
  it("fills an empty owner", () => {
    const keys = verifyAllKeys(reviewRows({ ...P, what_they_do: null, contact_url: null }, LEAD), LEAD);
    expect(keys).toContain("owner");
  });
});

describe("matching negatives and fixes", () => {
  const row = (rows: ReturnType<typeof reviewRows>, key: string) => rows.find((r) => r.key === key);
  it("a rating decimal is not a review count", () => {
    const rows = reviewRows({ ...R, reviews: "4.8 stars from 120 reviews" }, { ...LEAD, review_count: 4 });
    expect(row(rows, "reviews")?.state).toBe("new");
  });
  it("matches the number before 'Google reviews'", () => {
    const rows = reviewRows({ ...R, reviews: "4.8 stars from 1,204 Google reviews" }, { ...LEAD, review_count: 1204 });
    expect(row(rows, "reviews")?.state).toBe("matches");
  });
  it("a name that only starts with a keyword is still an address", () => {
    const rows = reviewRows({ ...R, address: "Metrotown Mall, 4700 Kingsway" }, LEAD);
    expect(row(rows, "address")?.label).toBe("Address");
  });
  it("sameSite is false for a different host", () => {
    expect(sameSite("https://joes.example", "https://other.example")).toBe(false);
  });
  it("sameAddress is false for another city", () => {
    expect(sameAddress("100 Main St, Austin", "100 Main St, Dallas")).toBe(false);
  });
  it("a deep contact URL on another host stays new", () => {
    const rows = reviewRows({ ...R, contact_url: "https://other.example/contact" }, { ...LEAD, contact_page_url: "https://joes.example/contact", website_url: "https://joes.example" });
    expect(row(rows, "contact_url")?.state).toBe("new");
  });
  it("verifyAllKeys leaves a matches row out", () => {
    const lead = { ...LEAD, address: "12 Smith St, Brisbane QLD 4000" };
    const rows = reviewRows({ ...R, what_they_do: null, address: "12 Smith Street, Brisbane QLD 4000", contact_url: null, owner_name: null, website: null }, lead);
    expect(row(rows, "address")?.state).toBe("matches");
    expect(verifyAllKeys(rows, lead)).not.toContain("address");
  });
});

describe("service area prefixes", () => {
  const label = (address: string) => reviewRows({ ...R, address }, LEAD).find((r) => r.key === "address")?.label;
  it("Metro Plaza with a street number is an address", () => expect(label("Metro Plaza, 12 Main St")).toBe("Address"));
  it("Greater Brisbane with only a postcode is a service area", () => expect(label("Greater Brisbane, QLD 4000")).toBe("Service area"));
});
