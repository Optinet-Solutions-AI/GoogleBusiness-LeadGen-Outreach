/**
 * batch-settings.test.ts — defaults and bounds of the per-batch source settings.
 *
 * Inputs:  raw settings objects
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { BatchSettingsSchema, batchAiCap, batchSiteCap, batchScoreCap, batchJobTimeoutS, stopsNewRowsAtBudget } from "./batch-settings";

describe("review-site settings", () => {
  it("default to 1–3.5 stars and at least 5 reviews", () => {
    expect(BatchSettingsSchema.parse({})).toMatchObject({ min_rating: 1, max_rating: 3.5, min_reviews: 5 });
  });
  it("reject a range that ends below its start, or ratings outside 1–5", () => {
    expect(() => BatchSettingsSchema.parse({ min_rating: 4, max_rating: 3 })).toThrow();
    expect(() => BatchSettingsSchema.parse({ max_rating: 6 })).toThrow();
    expect(() => BatchSettingsSchema.parse({ min_reviews: -1 })).toThrow();
  });
  it("accept a custom range", () => {
    expect(BatchSettingsSchema.parse({ min_rating: 2, max_rating: 4, min_reviews: 20 })).toMatchObject({ min_rating: 2, max_rating: 4, min_reviews: 20 });
  });
});

describe("an imported list's run time (review I4)", () => {
  it("every run of an import batch gets 4 hours (first run, Resume, Re-run); others keep the default", () => {
    expect(batchJobTimeoutS("import")).toBe(4 * 3600);
    expect(batchJobTimeoutS("apify")).toBeUndefined();
  });
  it("an import batch stops starting new rows at its time budget, so it ends done with what it checked", () => {
    expect(stopsNewRowsAtBudget("import")).toBe(true);
    expect(stopsNewRowsAtBudget("apify")).toBe(false);
  });
});

describe("Autopilot's AI checks switch the caps (30 Nov 2026)", () => {
  const off = { ai_checks: { website: false, lookup: false, analysis: false } };
  const on = { ai_checks: { website: true, lookup: true, analysis: true } };
  it("a check that is off runs on no lead", () => {
    expect(batchAiCap(100, off)).toBe(0);
    expect(batchSiteCap(100, off)).toBe(0);
    expect(batchScoreCap(100, off)).toBe(0);
  });
  it("a check that is on keeps its cap", () => {
    expect(batchAiCap(100, on)).toBe(100);
    expect(batchSiteCap(100, on)).toBe(100);
    expect(batchScoreCap(100, on)).toBe(100);
    expect(batchSiteCap(100, { ...on, import_caps: 250 })).toBe(250);
  });
  it("a batch without the setting behaves as before", () => {
    expect(batchAiCap(100, {})).toBe(100);
    expect(batchSiteCap(100, {})).toBe(100);
    expect(batchScoreCap(100, null)).toBe(100);
    expect(batchAiCap(100, { ai_lookup: false })).toBe(0);
    expect(batchSiteCap(100, { ai_lookup: false })).toBe(100);
  });
  it("the schema accepts the setting and leaves it out when absent", () => {
    expect(BatchSettingsSchema.parse({ ai_checks: { website: true, lookup: false, analysis: false } }).ai_checks).toEqual({ website: true, lookup: false, analysis: false });
    expect(BatchSettingsSchema.parse({}).ai_checks).toBeUndefined();
  });
});
