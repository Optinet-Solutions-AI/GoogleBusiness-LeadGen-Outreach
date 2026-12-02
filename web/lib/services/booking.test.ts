/**
 * booking.test.ts — Booking.com robot rows become leads, independents only (fixture = the 2 Dec 2026 Knoxville run).
 *
 * Inputs:  __fixtures__/booking-sample.json + a fake robot runner
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";
import sample from "./__fixtures__/booking-sample.json";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("../config", () => ({ env: { APIFY_TOKEN: "tok" } }));
vi.mock("../logger", () => ({ getLogger: () => ({ info: () => {}, warn: () => {} }) }));
const runActor = vi.fn();
vi.mock("./apify-run", () => ({ runActor: (...a: unknown[]) => runActor(...a), ApifyRunError: class extends Error {} }));

import { bookingDestination, mapBookingItem, searchBooking } from "./booking";

describe("mapBookingItem", () => {
  it("leaves out a chain (Marriott) and a management company (Evolve)", () => {
    expect(mapBookingItem(sample[0])).toBeNull();
    expect(mapBookingItem(sample[1])).toBeNull();
  });
  it("maps an independent place with the email and phone it publishes, its score in stars", () => {
    const l = mapBookingItem(sample[2])!;
    expect(l).toMatchObject({
      business_name: "The Oliver Hotel Knoxville, by Oliver",
      email: "hello@fairlanehotel.com",
      phone: "+1615-988-8511",
      category: "hotel",
      has_website: false,
      place_id: "booking:3371308",
      country_code: "US",
    });
    expect(l.address).toMatch(/Knoxville/);
    expect(l.rating).toBeGreaterThan(0);
    expect(l.rating!).toBeLessThanOrEqual(5);
    expect(l.signal).toBeUndefined();
  });
});

describe("bookingDestination", () => {
  it("spells out a US state", () => {
    expect(bookingDestination("Knoxville, TN")).toBe("Knoxville, Tennessee");
    expect(bookingDestination("Lisbon")).toBe("Lisbon");
  });
});

describe("searchBooking", () => {
  it("asks for 3x the limit of one property type with the extra data, keeps independents", async () => {
    runActor.mockResolvedValueOnce({ items: sample, usageUsd: 0.03, cutShort: false, status: "SUCCEEDED" });
    const r = await searchBooking({ type: "Bed and breakfasts", city: "Knoxville, TN", limit: 5, maxChargeUsd: 0.2 });
    expect(runActor.mock.calls[0][0]).toMatchObject({
      actor: "voyager~booking-scraper",
      input: { search: "Knoxville, Tennessee", maxItems: 15, extractAdditionalHotelData: true, propertyType: "Bed and breakfasts" },
    });
    expect(r.leads.map((l) => l.business_name)).toEqual(["The Oliver Hotel Knoxville, by Oliver"]);
    expect(r.found).toBe(3);
  });
});
