/**
 * lead-hours.test.ts — our own calling hours for AI calls (29 Nov 2026): Mon–Fri 9–17 in the lead's local time.
 *
 * Inputs:  sample leads and times
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { callOpen, leadTimezone } from "./lead-hours";

const H = { start: 9, end: 17 };
const la = { address: "123 Main St, Los Angeles, CA 90001", country_code: "us" };

describe("leadTimezone", () => {
  it("a US lead by its state; otherwise its country", () => {
    expect(leadTimezone(la)).toBe("America/Los_Angeles");
    expect(leadTimezone({ address: "1 Rd, Austin, TX 78701", country_code: "us" })).toBe("America/Chicago");
    expect(leadTimezone({ address: "10 High St, London", country_code: "gb" })).toBe("Europe/London");
  });
});

describe("callOpen", () => {
  it("8:30 Monday in Los Angeles is closed until 9:00 their time; 9:30 is open", () => {
    expect(callOpen(la, new Date("2026-11-30T16:30:00Z"), H)).toEqual({ open: false, nextAt: "2026-11-30T17:00:00.000Z" });
    expect(callOpen(la, new Date("2026-11-30T17:30:00Z"), H)).toEqual({ open: true });
  });
  it("a Saturday waits for Monday 9:00 their time; after 17:00 waits for the next morning", () => {
    expect(callOpen(la, new Date("2026-12-05T18:00:00Z"), H)).toEqual({ open: false, nextAt: "2026-12-07T17:00:00.000Z" });
    expect(callOpen(la, new Date("2026-12-01T02:00:00Z"), H)).toEqual({ open: false, nextAt: "2026-12-01T17:00:00.000Z" });
  });
});
