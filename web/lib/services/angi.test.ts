/**
 * angi.test.ts — Angi robot rows become ordinary leads (fixture = the 2 Dec 2026 test run, plumbers in Knoxville, TN).
 *
 * Inputs:  __fixtures__/angi-sample.json + a fake robot runner
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";
import sample from "./__fixtures__/angi-sample.json";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("../config", () => ({ env: { APIFY_TOKEN: "tok" } }));
vi.mock("../logger", () => ({ getLogger: () => ({ info: () => {}, warn: () => {} }) }));
const runActor = vi.fn();
vi.mock("./apify-run", () => ({ runActor: (...a: unknown[]) => runActor(...a), ApifyRunError: class extends Error {} }));

import { mapAngiItem, searchAngi, usPhone } from "./angi";

describe("mapAngiItem", () => {
  it("maps a local pro with its phone, street and rating", () => {
    const l = mapAngiItem(sample[0], "plumbing")!;
    expect(l).toMatchObject({
      business_name: "The Plumbing Authority, Inc.",
      phone: "(865) 213-5072",
      address: "1209 Buchanan Ave, Knoxville, TN 37917",
      category: "plumbing",
      has_website: false,
      website: null,
      email: null,
      is_service_area_only: false,
      country_code: "US",
    });
    expect(l.place_id).toMatch(/^angi:/);
    expect(l.rating).toBeGreaterThan(0);
    expect(l.photos[0].url).toMatch(/^https:\/\/cdn\.homeadvisor\.com\//);
    expect(l.signal).toBeUndefined();
  });
  it("leaves out a national corporate account", () => expect(mapAngiItem(sample[1], "plumbing")).toBeNull());
  it("a hidden street (\"Located In:\") is a service-area pro", () => {
    const l = mapAngiItem(sample[2], "plumbing")!;
    expect(l.address).toBe("Knoxville, TN 37938");
    expect(l.is_service_area_only).toBe(true);
  });
});

describe("usPhone", () => {
  it("formats a 10-digit US number", () => {
    expect(usPhone("8652135072")).toBe("(865) 213-5072");
    expect(usPhone("+1 865 213 5072")).toBe("(865) 213-5072");
    expect(usPhone(null)).toBeNull();
  });
});

describe("searchAngi", () => {
  it("asks for the trade in the ZIP codes, a few extra rows, and keeps the limit", async () => {
    runActor.mockResolvedValueOnce({ items: sample, usageUsd: 0.006, cutShort: false, status: "SUCCEEDED" });
    const r = await searchAngi({ trade: "plumbing", zips: ["37919", "37902"], limit: 5, maxChargeUsd: 0.05 });
    expect(runActor.mock.calls[0][0]).toMatchObject({
      actor: "igolaizola~angi-scraper",
      input: { category: "plumbing", zipCodes: ["37919", "37902"], maxItems: 10 },
    });
    expect(r.leads.map((l) => l.business_name)).toEqual(["The Plumbing Authority, Inc.", "SMK Plumbing, Electric, Heating & Cooling"]);
    expect(r.found).toBe(3);
  });
});
