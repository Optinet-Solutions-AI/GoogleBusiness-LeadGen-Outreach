/**
 * samples.test.ts — Autopilot's sample websites: who gets one, which states hold the lead, the demo link line.
 *
 * Inputs:  plain objects
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { awaitingRelease, buildFailText, buildStale, holdsLead, needsSample, sampleBlocks, withDemoLink, releasedEmailBody } from "./samples";

describe("needsSample", () => {
  it("a website offer that will get an email or a form, with no demo yet", () => {
    expect(needsSample({ offer: "website_build", channels: ["email"], demoUrl: null })).toBe(true);
    expect(needsSample({ offer: "website_redesign", channels: ["form", "call"], demoUrl: "" })).toBe(true);
  });
  it("not for other offers, call-only leads, or a lead that already has a demo", () => {
    expect(needsSample({ offer: "ai_booking", channels: ["email"], demoUrl: null })).toBe(false);
    expect(needsSample({ offer: "website_build", channels: ["call"], demoUrl: null })).toBe(false);
    expect(needsSample({ offer: "website_build", channels: ["email"], demoUrl: "https://joe.pages.dev" })).toBe(false);
    expect(needsSample({ offer: null, channels: ["email"], demoUrl: null })).toBe(false);
  });
});

describe("states", () => {
  it("waiting / building / failed hold the lead; built and skipped wait only until released", () => {
    expect(["waiting", "building", "failed"].every((s) => holdsLead(s))).toBe(true);
    expect(holdsLead("built")).toBe(false);
    expect(holdsLead(null)).toBe(false);
    expect(awaitingRelease({ sample_state: "built", first_touch_at: null })).toBe(true);
    expect(awaitingRelease({ sample_state: "skipped", first_touch_at: "2026-12-02T15:00:00Z" })).toBe(false);
    expect(sampleBlocks({ sample_state: null, first_touch_at: null })).toBe(false);
    expect(sampleBlocks({ sample_state: "failed", first_touch_at: null })).toBe(true);
  });
  it("a build stuck on building for 30 minutes is stale", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(buildStale({ sample_state: "building", sample_at: "2026-12-01T11:00:00Z" }, now)).toBe(true);
    expect(buildStale({ sample_state: "building", sample_at: "2026-12-01T11:50:00Z" }, now)).toBe(false);
    expect(buildStale({ sample_state: "waiting", sample_at: "2026-12-01T10:00:00Z" }, now)).toBe(false);
  });
});

describe("buildFailText", () => {
  it("says what went wrong in plain words", () => {
    expect(buildFailText(new Error("Website builder supports only trades, dental"))).toMatch(/no template/);
    expect(buildFailText(new Error("Cloudflare Pages deploy 500"))).toMatch(/online/);
    expect(buildFailText("boom")).toBe("The build failed: boom");
  });
});

describe("withDemoLink", () => {
  it("adds one closing line with the link, once", () => {
    const out = withDemoLink("Hi there,\n\nBest regards,\nGrace", "https://joe.pages.dev");
    expect(out).toBe("Hi there,\n\nBest regards,\nGrace\n\nP.S. Here's the sample website we made for you: https://joe.pages.dev");
    expect(withDemoLink(out, "https://joe.pages.dev")).toBe(out);
    expect(withDemoLink("Hi", null)).toBe("Hi");
  });
});

describe("releasedEmailBody (review fix, 1 Dec 2026)", () => {
  const url = "https://joes.pages.dev";
  it("adds the P.S. link to a released lead's email", () => {
    expect(releasedEmailBody("service:website_build", "Hi\n\nBest regards", url)).toContain(`P.S. Here's the sample website we made for you: ${url}`);
  });
  it("never to the ask-first version, which holds the link back on purpose", () => {
    expect(releasedEmailBody("service:website_build:ask", "Hi\n\nWant me to send it over?", url)).toBe("Hi\n\nWant me to send it over?");
  });
});
