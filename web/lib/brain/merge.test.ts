/**
 * brain/merge.test.ts — the rules of one Find leads place (Batches + Autopilot merged, 1 Dec 2026).
 *
 * Inputs:  sample forms, asks, statuses, batches
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { ACTIVE_MISSION, brainRedirect, formToAsk, handOverRefusal, missionStage, needsOperator, prefillFromAsk } from "./merge";
import { MAX_COUNT, type JobStatus } from "./rules";

const ALL: JobStatus[] = ["asking", "searching", "planning", "review", "running", "paused", "done", "cancelled", "failed"];

describe("formToAsk", () => {
  it("a complete find-and-work ask from the form, trimmed", () => {
    expect(formToAsk({ niche: " plumber ", place: " Austin, TX ", countryCode: "US", count: 50 })).toEqual({
      intent: "find_and_work", niche: "plumber", place: "Austin, TX", countryCode: "us", count: 50, batchHint: null, missing: null,
    });
  });
  it("how many stays between 1 and the search cap", () => {
    expect(formToAsk({ niche: "a", place: "b", countryCode: "us", count: 0 }).count).toBe(1);
    expect(formToAsk({ niche: "a", place: "b", countryCode: "us", count: 999 }).count).toBe(MAX_COUNT);
  });
});

describe("prefillFromAsk", () => {
  const known = ["plumber", "electrician", "dentist"];
  const ask = (o: Partial<Parameters<typeof prefillFromAsk>[0]>) => ({ intent: "find_and_work" as const, niche: null, place: null, countryCode: null, count: null, batchHint: null, missing: null, ...o });
  it("a trade in the list is picked as is", () => {
    expect(prefillFromAsk(ask({ niche: "Plumber", place: "Austin, TX", countryCode: "us", count: 50 }), known)).toEqual({ niche: "plumber", custom: false, place: "Austin, TX", countryCode: "us", count: 50 });
  });
  it("a trade not in the list goes in Custom, a state stays as typed, a missing country is the US", () => {
    expect(prefillFromAsk(ask({ niche: "pool cleaner", place: "Texas" }), known)).toEqual({ niche: "pool cleaner", custom: true, place: "Texas", countryCode: "us", count: null });
  });
  it("nothing read = empty fields to fill", () => {
    expect(prefillFromAsk(ask({}), known)).toEqual({ niche: "", custom: false, place: "", countryCode: "us", count: null });
  });
});

describe("missionStage", () => {
  it("every status has a stage word, in the mission pill's words", () => {
    for (const s of ALL) expect(missionStage(s).label, s).toBeTruthy();
    expect(missionStage("asking").label).toBe("Setting up");
    expect(missionStage("searching").label).toBe("Finding businesses");
    expect(missionStage("planning").label).toBe("Picking the best leads");
    expect(missionStage("review")).toEqual({ label: "Ready for you", tone: "act" });
    expect(missionStage("running")).toEqual({ label: "Running", tone: "pos" });
    expect(missionStage("paused").tone).toBe("warn");
    expect(missionStage("failed")).toEqual({ label: "Stopped", tone: "urg" });
  });
  it("active missions and the ones that need a person", () => {
    expect(ACTIVE_MISSION).toEqual(["asking", "searching", "planning", "review", "running", "paused"]);
    expect(needsOperator("review")).toBe(true);
    expect(needsOperator("paused")).toBe(true);
    expect(needsOperator("running")).toBe(false);
  });
});

describe("handOverRefusal", () => {
  const ok = { batchStatus: "done", activeMission: false, emailBusy: null };
  it("a finished batch with nothing else on it can be handed over", () => expect(handOverRefusal(ok)).toBeNull());
  it("refusals, in order: not finished, Autopilot already on it, an email running", () => {
    expect(handOverRefusal({ ...ok, batchStatus: "running", activeMission: true })).toBe("Only a finished search can be handed to Autopilot.");
    expect(handOverRefusal({ ...ok, activeMission: true, emailBusy: "busy" })).toBe("Autopilot is already working this batch.");
    expect(handOverRefusal({ ...ok, emailBusy: "This search is already being emailed." })).toBe("This search is already being emailed.");
  });
});

describe("brainRedirect", () => {
  it("a mission with a batch opens its Autopilot tab", () => expect(brainRedirect({ id: "J", batch_id: "B1" })).toEqual({ to: "/batches/B1?tab=autopilot", note: null }));
  it("a mission that never found anyone lands on Batches with a note", () =>
    expect(brainRedirect({ id: "J", batch_id: null })).toEqual({ to: "/batches?note=stopped", note: "That mission stopped before it found any businesses." }));
  it("no mission: Batches", () => expect(brainRedirect(null)).toEqual({ to: "/batches", note: null }));
});
