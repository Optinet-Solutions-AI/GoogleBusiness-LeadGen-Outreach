/**
 * yelp.test.ts — Yelp robot rows become ordinary leads (fixture = the 2 Dec 2026 test run, HVAC in Knoxville, TN).
 *
 * Inputs:  __fixtures__/yelp-sample.json + a fake robot runner
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";
import sample from "./__fixtures__/yelp-sample.json";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("../config", () => ({ env: { APIFY_TOKEN: "tok" } }));
vi.mock("../logger", () => ({ getLogger: () => ({ info: () => {}, warn: () => {} }) }));
const runActor = vi.fn();
vi.mock("./apify-run", () => ({ runActor: (...a: unknown[]) => runActor(...a), ApifyRunError: class extends Error {} }));

import { mapYelpItem, searchYelp, yelpAddress } from "./yelp";

describe("mapYelpItem", () => {
  it("maps a listing with its street, trade, website and rating", () => {
    const l = mapYelpItem(sample[1])!;
    expect(l).toMatchObject({
      business_name: "Ontime HVAC & Refrigeration Inc",
      phone: "(865) 466-4494",
      address: "4315 Kingston Pike Ste 210, Knoxville, TN 37919",
      category: "Heating & Air Conditioning",
      website: "https://ontimehvacr.com",
      has_website: true,
      rating: 5,
      review_count: 3,
      is_service_area_only: false,
      place_id: "yelp:/biz/ontime-hvac-and-refrigeration-inc-knoxville-3",
      country_code: "US",
      email: null,
    });
    expect(l.signal).toBeUndefined(); // an ordinary lead, pitched like a Google Maps one
    expect(l.photos[0].url).toMatch(/^https:\/\/s3-media0\.fl\.yelpcdn\.com\//);
  });

  it("a listing with no street is a service-area business without a website", () => {
    const l = mapYelpItem(sample[0])!;
    expect(l.address).toBe("Knoxville, TN 37918");
    expect(l.is_service_area_only).toBe(true);
    expect(l.has_website).toBe(false);
    expect(l.website_kind).toBe("none");
  });

  it("drops a row without a name or listing link", () => {
    expect(mapYelpItem({ name: "x" })).toBeNull();
    expect(mapYelpItem({ directUrl: "https://www.yelp.com/biz/x" })).toBeNull();
  });
});

describe("yelpAddress", () => {
  it("is null for nothing", () => expect(yelpAddress(null)).toBeNull());
});

describe("searchYelp", () => {
  it("asks the robot for the limit with no photos pages, and keeps that many", async () => {
    runActor.mockResolvedValueOnce({ items: sample, usageUsd: 0.02, cutShort: false, status: "SUCCEEDED" });
    const r = await searchYelp({ terms: ["HVAC"], city: "Knoxville, TN", limit: 2, maxChargeUsd: 0.05 });
    expect(runActor.mock.calls[0][0]).toMatchObject({
      actor: "tri_angle~yelp-scraper",
      input: { searchTerms: ["HVAC"], locations: ["Knoxville, TN"], searchLimit: 2, maxImages: 0 },
      maxChargeUsd: 0.05,
    });
    expect(r.leads).toHaveLength(2);
    expect(r.found).toBe(3);
  });

  it("says so when the robot returns rows but none is a business", async () => {
    runActor.mockResolvedValueOnce({ items: [{ error: "blocked" }], usageUsd: 0, cutShort: false, status: "SUCCEEDED" });
    await expect(searchYelp({ terms: ["HVAC"], city: "Knoxville, TN", limit: 5, maxChargeUsd: 0.05 })).rejects.toThrow(/Yelp search failed/);
  });
});
