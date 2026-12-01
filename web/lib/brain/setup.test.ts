import { describe, expect, it } from "vitest";
import { NO_CHECKS, initialSetup, keepLocked, withNeeded, withAllChecks, withBudget, withCheck, withLeads, cleanAiChecks, costShort, leadsForBudget, minBudget, setupEstimate, toggleCheck, type AiChecks, type SetupPrices } from "./setup";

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

describe("a gap mission's needed check (1 Dec 2026)", () => {
  it("starts ticked, and stays ticked whatever else changes; the budget follows", () => {
    const s = keepLocked(initialSetup(50, P, withNeeded(NO_CHECKS, ["website"])), ["website"], P);
    expect(s.checks).toEqual({ website: true, lookup: false, analysis: false });
    expect(s.budgetUsd).toBe(minBudget(setupEstimate(50, s.checks, P).totalUsd));
    const off = keepLocked(withCheck(s, "website", false, P), ["website"], P);
    expect(off.checks.website).toBe(true);
    const none = keepLocked(withAllChecks(withAllChecks(s, true, P), false, P), ["website"], P);
    expect(none.checks).toEqual({ website: true, lookup: false, analysis: false });
  });
  it("withNeeded adds only what is missing", () => {
    expect(withNeeded(ALL, ["website"])).toEqual(ALL);
    expect(withNeeded(NO_CHECKS, undefined)).toEqual(NO_CHECKS);
  });
});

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

describe("the setup card's numbers follow each other", () => {
  it("starts at the asked leads with the smallest budget and no AI check", () => {
    expect(initialSetup(10, P)).toEqual({ leads: 10, budgetUsd: 1, checks: NO_CHECKS });
    expect(initialSetup(100, P).budgetUsd).toBe(7);
  });
  it("more leads raise a budget that sat at the minimum; a roomy budget stays", () => {
    expect(withLeads(initialSetup(10, P), 100, P)).toMatchObject({ leads: 100, budgetUsd: 7 });
    expect(withLeads({ leads: 10, budgetUsd: 20, checks: NO_CHECKS }, 100, P)).toMatchObject({ leads: 100, budgetUsd: 20 });
  });
  it("fewer leads lower a budget that sat at the minimum", () => {
    expect(withLeads({ leads: 100, budgetUsd: 7, checks: NO_CHECKS }, 10, P)).toMatchObject({ leads: 10, budgetUsd: 1 });
  });
  it("the leads stay between 1 and the most allowed", () => {
    expect(withLeads(initialSetup(10, P), 0, P).leads).toBe(1);
    expect(withLeads(initialSetup(10, P), 9999, P).leads).toBe(300);
  });
  it("a budget too small for the leads lowers the leads to what it is enough for", () => {
    expect(withBudget({ leads: 100, budgetUsd: 7, checks: NO_CHECKS }, 2, P, true)).toMatchObject({ leads: 31, budgetUsd: 2 });
  });
  it("when the leads are fixed, the budget can't go under the estimate", () => {
    expect(withBudget({ leads: 100, budgetUsd: 7, checks: NO_CHECKS }, 2, P, false)).toMatchObject({ leads: 100, budgetUsd: 7 });
  });
  it("a bigger budget keeps the leads; the budget stays between $1 and $500", () => {
    expect(withBudget({ leads: 10, budgetUsd: 1, checks: NO_CHECKS }, 50, P, true)).toMatchObject({ leads: 10, budgetUsd: 50 });
    expect(withBudget({ leads: 10, budgetUsd: 1, checks: NO_CHECKS }, 9999, P, true).budgetUsd).toBe(500);
    expect(withBudget({ leads: 10, budgetUsd: 5, checks: NO_CHECKS }, 0, P, true)).toMatchObject({ leads: 10, budgetUsd: 1 });
  });
  it("ticking a check raises a budget that is now too small", () => {
    expect(withCheck({ leads: 100, budgetUsd: 7, checks: NO_CHECKS }, "analysis", true, P)).toEqual({ leads: 100, budgetUsd: 10, checks: ALL });
    expect(withCheck({ leads: 100, budgetUsd: 10, checks: ALL }, "lookup", false, P)).toEqual({ leads: 100, budgetUsd: 8, checks: { website: true, lookup: false, analysis: false } });
  });
});

describe("Check all / Uncheck all (30 Nov 2026)", () => {
  it("check all ticks the three AI checks and raises a budget that is now too small", () => {
    expect(withAllChecks({ leads: 100, budgetUsd: 7, checks: NO_CHECKS }, true, P)).toEqual({ leads: 100, budgetUsd: 10, checks: ALL });
  });
  it("uncheck all clears them and lowers a budget that sat on the minimum", () => {
    expect(withAllChecks({ leads: 100, budgetUsd: 10, checks: ALL }, false, P)).toEqual({ leads: 100, budgetUsd: 7, checks: NO_CHECKS });
  });
  it("a roomy budget stays", () => {
    expect(withAllChecks({ leads: 10, budgetUsd: 20, checks: NO_CHECKS }, true, P).budgetUsd).toBe(20);
  });
});
