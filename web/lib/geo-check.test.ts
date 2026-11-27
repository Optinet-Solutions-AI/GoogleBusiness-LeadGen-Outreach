/**
 * geo-check.test.ts — country from an address, and the wrong-country lead check.
 *
 * Inputs:  real address shapes from Apify leads (Italy, US, Spain, Malta)
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { addressCountry, addressState, isWrongCountryLead, isWrongState } from "./geo-check";

describe("addressCountry", () => {
  it("reads the trailing country name, English or local", () => {
    expect(addressCountry("Via Enrico Nannei, 12, 70126 Bari BA, Italy")).toBe("it");
    expect(addressCountry("Calle Mayor 3, 30001 Murcia, España")).toBe("es");
    expect(addressCountry("Triq il-Kbira, Mosta, Malta")).toBe("mt");
  });

  it("recognises a US street address without a country name", () => {
    expect(addressCountry("3 S Division St, Rome, GA 30165")).toBe("us");
    expect(addressCountry("10931 Day Rd, Houston, TX 77043-1234")).toBe("us");
  });

  it("returns null when it can't tell", () => {
    expect(addressCountry("Main Street")).toBeNull();
    expect(addressCountry(null)).toBeNull();
  });
});

describe("isWrongCountryLead", () => {
  it("flags a US shop in an Italy batch and keeps the Italian one", () => {
    expect(isWrongCountryLead({ address: "3 S Division St, Rome, GA 30165", country_code: "it" })).toBe(true);
    expect(isWrongCountryLead({ address: "Via Roma 1, 00100 Roma RM, Italy", country_code: "it" })).toBe(false);
  });

  it("never blocks on an unknown address or country", () => {
    expect(isWrongCountryLead({ address: "Main Street", country_code: "it" })).toBe(false);
    expect(isWrongCountryLead({ address: "3 S Division St, Rome, GA 30165", country_code: null })).toBe(false);
    expect(isWrongCountryLead({ address: "3 S Division St, Rome, GA 30165", country_code: "us" })).toBe(false);
  });
});

describe("isWrongState (QA 27 Nov 2026: 'locksmith in Mobile, AL' returned mobile locksmiths in MA / NY / CT)", () => {
  it("a US lead in another state than a 'City, ST' batch is out", () => {
    expect(isWrongState("12 Main St, Boston, MA 02108", "Mobile, AL", "us")).toBe(true);
    expect(isWrongState("400 Dauphin St, Mobile, AL 36602", "Mobile, AL", "us")).toBe(false);
  });
  it("unknown is never out: no state in the address, no state in the batch, or not a US batch", () => {
    expect(isWrongState("Mobile, Alabama", "Mobile, AL", "us")).toBe(false);
    expect(isWrongState("12 Main St, Boston, MA 02108", "Texas", "us")).toBe(false);
    expect(isWrongState("12 Main St, Boston, MA 02108", "TX", "us")).toBe(false);
    expect(isWrongState("Via Roma 1, 70126 Bari BA, Italy", "Bari, BA", "it")).toBe(false);
    expect(isWrongState(null, "Mobile, AL", "us")).toBe(false);
  });
  it("reads the state from the address tail only", () => {
    expect(addressState("1 Rd, Houston, TX 77043")).toBe("TX");
    expect(addressState("1 Rd, Houston, TX 77043-1234")).toBe("TX");
    expect(addressState("CA Plaza, Reno, NV 89501")).toBe("NV");
    expect(addressState("Somewhere")).toBeNull();
  });
});
