/**
 * search-stop.test.ts — the note a mission gets when its search stopped, in plain words (QA AP13, 30 Nov 2026).
 *
 * Inputs:  the batch's status + last_error
 * Outputs: assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { searchStopReason, searchStoppedNotice } from "./search-stop";

const APIFY_401 = 'Error: apify.run.error 401: {\n  "error": {\n    "type": "user-or-token-not-found",\n    "message": "User was not found or authentication token is not valid"\n  }\n}';

describe("searchStopReason", () => {
  it("a refused Apify key is said in plain words", () => {
    expect(searchStopReason(APIFY_401)).toBe("the Google Maps search service (Apify) refused our key, so it needs a new one");
  });
  it("an Apify account out of credit is said in plain words", () => {
    expect(searchStopReason("Error: apify.run.error 402: Monthly usage hard limit exceeded")).toBe("the Google Maps search service (Apify) is out of credit");
  });
  it("a key that was never set", () => {
    expect(searchStopReason("Error: APIFY_TOKEN missing")).toBe("the Google Maps search key isn't set up");
  });
  it("anything else has no plain reason", () => {
    expect(searchStopReason("TypeError: fetch failed")).toBeNull();
    expect(searchStopReason(null)).toBeNull();
  });
});

describe("searchStoppedNotice", () => {
  it("a failed search says why when we know, and that nothing was contacted", () => {
    expect(searchStoppedNotice("failed", APIFY_401)).toBe(
      "The search couldn't run: the Google Maps search service (Apify) refused our key, so it needs a new one. Nothing was contacted. Give me the mission again once that's fixed.",
    );
  });
  it("a failed search with no known reason", () => {
    expect(searchStoppedNotice("failed", "TypeError: fetch failed")).toBe("The search didn't finish. Nothing was contacted. Give me the mission again.");
  });
  it("a cancelled search, and a batch that is gone", () => {
    expect(searchStoppedNotice("cancelled", null)).toBe("The search was cancelled before it finished. Nothing was contacted. Give me the mission again.");
    expect(searchStoppedNotice(null)).toBe("The search didn't finish (its batch is gone). Nothing was contacted. Give me the mission again.");
  });
});
