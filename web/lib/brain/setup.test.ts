import { describe, expect, it } from "vitest";
import { NO_CHECKS, cleanAiChecks, costShort, leadsForBudget, minBudget, setupEstimate, toggleCheck, type AiChecks, type SetupPrices } from "./setup";

const ALL: AiChecks = { website: true, lookup: true, analysis: true };
const P: SetupPrices = {
  searchPerLead: 0.004,
  judgePerLead: 0.01,
  formPerLead: 0.05,
  websitePerLead: 0.01,
  lookupPerLead: 0.02,
  analysisPerLead: 0.005,
  checkCap: 100,
  maxLeads: 300,
};

describe("the AI checks", () => {
  it("are all off by default", () => {
    expect(NO_CHECKS).toEqual({ website: false, lookup: false, analysis: false });
    expect(cleanAiChecks(undefined)).toEqual(NO_CHECKS);
    expect(cleanAiChecks("yes")).toEqual(NO_CHECKS);
  });
  it("never keep the analysis without the two checks it reads", () => {
    expect(cleanAiChecks({ analysis: true, lookup: false, website: true })).toEqual({ website: true, lookup: false, analysis: false });
    expect(cleanAiChecks({ analysis: true, lookup: true, website: true })).toEqual(ALL);
  });
  it("ticking the analysis ticks the other two; unticking one of them unticks the analysis", () => {
    expect(toggleCheck(NO_CHECKS, "analysis", true)).toEqual(ALL);
    expect(toggleCheck(ALL, "lookup", false)).toEqual({ website: true, lookup: false, analysis: false });
    expect(toggleCheck(ALL, "website", false)).toEqual({ website: false, lookup: true, analysis: false });
    expect(toggleCheck(NO_CHECKS, "website", true)).toEqual({ website: true, lookup: false, analysis: false });
    expect(toggleCheck(ALL, "analysis", false)).toEqual({ website: true, lookup: true, analysis: false });
  });
});

describe("setupEstimate", () => {
  it("search, picking and contact forms with no AI check", () => {
    expect(setupEstimate(10, NO_CHECKS, P)).toEqual({ searchUsd: 0.04, judgeUsd: 0.1, formsUsd: 0.5, totalUsd: 0.64 });
  });
  it("adds each ticked check", () => {
    expect(setupEstimate(10, ALL, P).totalUsd).toBe(0.99);
    expect(setupEstimate(10, { website: true, lookup: false, analysis: false }, P).searchUsd).toBe(0.14);
  });
  it("a check never runs on more leads than its cap", () => {
    expect(setupEstimate(200, ALL, P).searchUsd).toBe(4.3);
  });
});

describe("budget and leads", () => {
  it("the smallest budget is the estimate rounded up to a whole dollar, at least $1", () => {
    expect(minBudget(0.64)).toBe(1);
    expect(minBudget(4.01)).toBe(5);
    expect(minBudget(7)).toBe(7);
  });
  it("a budget is enough for the most leads whose estimate fits in it", () => {
    expect(leadsForBudget(1, NO_CHECKS, P)).toBe(15);
    expect(leadsForBudget(0.01, NO_CHECKS, P)).toBe(1);
    expect(leadsForBudget(500, NO_CHECKS, P)).toBe(300);
    expect(leadsForBudget(1, ALL, P)).toBe(10);
  });
  it("the cost line is short", () => {
    expect(costShort(0.59, 10)).toBe("≈ $0.59 · stops at $10");
    expect(costShort(12, 12.5)).toBe("≈ $12.00 · stops at $12.50");
  });
});
