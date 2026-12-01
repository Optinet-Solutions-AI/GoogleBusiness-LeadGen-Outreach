/**
 * outreach-stop-rules.test.ts — the emergency stop's state: stop, resume, the history and the strip's sentence.
 *
 * Inputs:  sample saved values
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { RUNNING, UNREADABLE, ago, applyResume, applyStop, parseStop, stopLine } from "./outreach-stop-rules";

const NOW = new Date("2026-12-01T12:00:00Z");

describe("parseStop", () => {
  it("nothing saved yet, or junk: outreach is running", () => {
    expect(parseStop(null)).toEqual(RUNNING);
    expect(parseStop("yes")).toEqual(RUNNING);
    expect(parseStop({ on: "true" }).on).toBe(false);
  });
  it("reads a saved stop and drops broken history entries", () => {
    const s = parseStop({ on: true, at: "2026-12-01T11:00:00Z", by: "watchdog", reason: "Bounce storm", history: [{ at: "2026-12-01T11:00:00Z", action: "stop", by: "watchdog", reason: "Bounce storm" }, { action: "stop" }, 7] });
    expect(s).toMatchObject({ on: true, by: "watchdog", reason: "Bounce storm" });
    expect(s.history).toHaveLength(1);
  });
  it("a switch that can't be read is treated as stopped", () => {
    expect(UNREADABLE.on).toBe(true);
  });
});

describe("applyStop / applyResume", () => {
  it("stop records who, when and why; the reason is tidied and capped", () => {
    const s = applyStop(RUNNING, { by: "operator", reason: "  wrong   offer\nwent out ", now: NOW });
    expect(s).toMatchObject({ on: true, at: NOW.toISOString(), by: "operator", reason: "wrong offer went out" });
    expect(s.history[0]).toEqual({ at: NOW.toISOString(), action: "stop", by: "operator", reason: "wrong offer went out" });
    expect(applyStop(RUNNING, { by: "operator", reason: "x".repeat(900), now: NOW }).reason).toHaveLength(300);
    expect(applyStop(RUNNING, { by: "operator", reason: "   ", now: NOW }).reason).toBeNull();
  });
  it("stopping twice keeps the first stop (its reason is the one that explains it)", () => {
    const first = applyStop(RUNNING, { by: "watchdog", reason: "Bounce storm", now: NOW });
    expect(applyStop(first, { by: "operator", reason: "me too", now: new Date(NOW.getTime() + 60_000) })).toBe(first);
  });
  it("resume clears the stop, remembers when, and keeps the history newest first", () => {
    const stopped = applyStop(RUNNING, { by: "watchdog", reason: "Bounce storm", now: NOW });
    const later = new Date(NOW.getTime() + 3_600_000);
    const r = applyResume(stopped, { by: "operator", now: later });
    expect(r).toMatchObject({ on: false, at: null, by: null, reason: null, resumedAt: later.toISOString() });
    expect(r.history.map((h) => h.action)).toEqual(["resume", "stop"]);
    expect(applyResume(RUNNING, { by: "operator", now: NOW })).toBe(RUNNING);
  });
  it("the history holds the last 20 changes", () => {
    let s = RUNNING;
    for (let i = 0; i < 15; i++) {
      s = applyStop(s, { by: "operator", reason: `r${i}`, now: new Date(NOW.getTime() + i * 2000) });
      s = applyResume(s, { by: "operator", now: new Date(NOW.getTime() + i * 2000 + 1000) });
    }
    expect(s.history).toHaveLength(20);
    expect(s.history[0].action).toBe("resume");
  });
});

describe("the strip's sentence", () => {
  it("says who, how long ago and why", () => {
    const s = applyStop(RUNNING, { by: "watchdog", reason: "Leftover template text in 2 emails", now: new Date(NOW.getTime() - 12 * 60_000) });
    expect(stopLine(s, NOW)).toBe("The watchdog stopped all outreach 12 minutes ago: Leftover template text in 2 emails.");
    const hand = applyStop(RUNNING, { by: "operator", now: new Date(NOW.getTime() - 3 * 3_600_000) });
    expect(stopLine(hand, NOW)).toBe("All outreach was stopped by hand 3 hours ago.");
    expect(stopLine(UNREADABLE, NOW)).toBe("All outreach is stopped: The stop switch can't be read right now, so nothing is sent.");
  });
  it("ago", () => {
    expect(ago(NOW.toISOString(), NOW)).toBe("just now");
    expect(ago(new Date(NOW.getTime() - 60_000).toISOString(), NOW)).toBe("1 minute ago");
    expect(ago(new Date(NOW.getTime() - 49 * 3_600_000).toISOString(), NOW)).toBe("2 days ago");
    expect(ago(null, NOW)).toBe("");
  });
});
