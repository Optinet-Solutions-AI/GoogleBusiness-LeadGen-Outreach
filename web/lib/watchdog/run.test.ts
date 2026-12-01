/**
 * watchdog/run.test.ts — one run of the watchdog: finds, stops, reports once, stays quiet in Test mode.
 *
 * Inputs:  fake activity, a fake AI, a fake stop switch
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ info: () => {}, warn: () => {}, error: () => {} }) }));
vi.mock("@/lib/config", () => ({ env: { WATCHDOG_AI_MAX_PER_RUN: 8, VOIZO_MAX_ATTEMPTS: 3, OPENAI_WATCHDOG_MODEL: "m", TEAM_ALERT_EMAIL: "" } }));
vi.mock("@/lib/outreach-stop", () => ({ getOutreachStop: vi.fn(), stopOutreach: vi.fn() }));
vi.mock("@/lib/test-mode", () => ({ getTestMode: vi.fn() }));
vi.mock("@/lib/services/email-sender", () => ({ getRampedDailyCap: () => 40, getSenderAccount: vi.fn() }));
vi.mock("@/lib/services/openai-brain", () => ({ brainJson: vi.fn(), isBrainConfigured: () => true }));
vi.mock("@/lib/services/telegram", () => ({ sendTelegram: vi.fn() }));
vi.mock("@/lib/services/ongage", () => ({ isOngageConfigured: () => false, sendEmailOngage: vi.fn() }));

import { parseWatchdogState, runWatchdog, windowStart, type Loaded, type WatchdogDeps, type WatchdogState } from "./run";

const NOW = new Date("2026-12-01T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
const EMPTY_INPUT: Loaded["input"] = { messages: [], sends: [], events: [], optOuts: [], forms: [], calls: [], dailyCapTotal: 120, maxCallAttempts: 3 };
const GOOD = { id: "M1", kind: "email" as const, leadId: "L1", business: "Joe's Plumbing", hasSample: false, subject: "Quick question", body: "Hi there, I noticed Joe's Plumbing has no website. Want a free sample? Best regards, Grace", at: ago(5) };

function deps(over: Partial<WatchdogDeps> = {}, start: Partial<WatchdogState> = {}) {
  let state: WatchdogState = { lastRunAt: null, aiCheckedUntil: null, seenKeys: [], findings: [], ...start };
  const d: WatchdogDeps = {
    now: () => NOW,
    stop: async () => ({ on: false, resumedAt: null }),
    testMode: async () => false,
    readState: async () => state,
    saveState: vi.fn(async (s) => {
      state = s;
    }),
    load: vi.fn(async () => ({ input: EMPTY_INPUT, review: [] })),
    ask: vi.fn(async () => ({ messages: [] })),
    pressStop: vi.fn(async () => true),
    alert: vi.fn(async () => undefined),
    ...over,
  };
  return { d, state: () => state };
}

describe("runWatchdog", () => {
  it("a quiet run: nothing found, nothing stopped, the AI isn't asked when nothing new went out", async () => {
    const { d, state } = deps();
    expect(await runWatchdog({}, d)).toEqual({ ran: true, findings: 0, stopped: false, reviewed: 0 });
    expect(d.ask).not.toHaveBeenCalled();
    expect(d.pressStop).not.toHaveBeenCalled();
    expect(state().lastRunAt).toBe(NOW.toISOString());
  });

  it("already stopped: it doesn't run; ran under 10 minutes ago: it waits (unless forced)", async () => {
    const stopped = deps({ stop: async () => ({ on: true, resumedAt: null }) });
    expect(await runWatchdog({}, stopped.d)).toEqual({ ran: false, skipped: "stopped" });
    const recent = deps({}, { lastRunAt: ago(4) });
    expect(await runWatchdog({}, recent.d)).toEqual({ ran: false, skipped: "recent" });
    expect(recent.d.load).not.toHaveBeenCalled();
    expect((await runWatchdog({ force: true }, recent.d)).ran).toBe(true);
  });

  it("a rule finding presses the stop with its reason, saves it and alerts", async () => {
    const { d, state } = deps({ load: async () => ({ input: { ...EMPTY_INPUT, sends: [{ leadId: "L1", at: ago(10) }, { leadId: "L1", at: ago(60) }] }, review: [] }) });
    const r = await runWatchdog({}, d);
    expect(r).toMatchObject({ ran: true, findings: 1, stopped: true });
    expect(d.pressStop).toHaveBeenCalledWith("1 business was emailed twice within 12 hours");
    expect(state().findings[0]).toMatchObject({ code: "duplicate_email", severity: "stop", stopped: true, testMode: false, leadIds: ["L1"] });
    expect(state().seenKeys).toEqual(["duplicate_email:L1"]);
    expect(d.alert).toHaveBeenCalledWith("Outreach was stopped by the watchdog", expect.arrayContaining([expect.stringContaining("emailed twice")]));
  });

  it("the same evidence on the next run is not reported or stopped for again", async () => {
    const load = async () => ({ input: { ...EMPTY_INPUT, sends: [{ leadId: "L1", at: ago(10) }, { leadId: "L1", at: ago(60) }] }, review: [] });
    const { d, state } = deps({ load }, { seenKeys: ["duplicate_email:L1"], findings: [] });
    expect(await runWatchdog({}, d)).toMatchObject({ findings: 0, stopped: false });
    expect(d.pressStop).not.toHaveBeenCalled();
    expect(state().findings).toEqual([]);
  });

  it("the AI finds a real mistake (its quote is in the email): stopped, and that email is marked as read", async () => {
    const bad = { ...GOOD, body: "Hi there, I built a sample site for Bell Creek Plumbing. Best regards, Grace" };
    const { d, state } = deps({
      load: async () => ({ input: EMPTY_INPUT, review: [bad] }),
      ask: vi.fn(async () => ({ messages: [{ n: 1, serious: true, problem: "Written to a different business", quote: "sample site for Bell Creek Plumbing" }] })),
    });
    expect(await runWatchdog({}, d)).toMatchObject({ findings: 1, stopped: true, reviewed: 1 });
    expect(d.pressStop).toHaveBeenCalledWith("A mistake in the email to Joe's Plumbing: Written to a different business");
    expect(state().aiCheckedUntil).toBe(bad.at);
  });

  it("the AI's claim without a real quote only warns: nothing is stopped", async () => {
    const { d, state } = deps({
      load: async () => ({ input: EMPTY_INPUT, review: [GOOD] }),
      ask: vi.fn(async () => ({ messages: [{ n: 1, serious: true, problem: "Guarantee", quote: "guaranteed #1 on Google" }] })),
    });
    expect(await runWatchdog({}, d)).toMatchObject({ findings: 1, stopped: false });
    expect(d.pressStop).not.toHaveBeenCalled();
    expect(state().findings[0]).toMatchObject({ code: "ai_unsure", severity: "warn", stopped: false });
  });

  it("the AI failing never stops anything and is tried again: a warning once a day, the messages stay unread", async () => {
    const { d, state } = deps({
      load: async () => ({ input: EMPTY_INPUT, review: [GOOD] }),
      ask: vi.fn(async () => {
        throw new Error("openai 500");
      }),
    });
    expect(await runWatchdog({}, d)).toMatchObject({ findings: 1, stopped: false });
    expect(state().findings[0].code).toBe("ai_unavailable");
    expect(state().aiCheckedUntil).toBeNull();
  });

  it("the AI not set up (null answer): rules only, the messages stay unread", async () => {
    const { d, state } = deps({ load: async () => ({ input: EMPTY_INPUT, review: [GOOD] }), ask: vi.fn(async () => null) });
    expect(await runWatchdog({}, d)).toMatchObject({ findings: 0, stopped: false });
    expect(state().aiCheckedUntil).toBeNull();
  });

  it("Test mode: the finding is recorded as found in Test mode and nothing is stopped", async () => {
    const { d, state } = deps({ testMode: async () => true, load: async () => ({ input: { ...EMPTY_INPUT, messages: [{ id: "M1", leadId: "L1", subject: "Hi {{business}}", body: "A proper body with enough words in it to count as one." }] }, review: [] }) });
    expect(await runWatchdog({}, d)).toMatchObject({ findings: 1, stopped: false });
    expect(d.pressStop).not.toHaveBeenCalled();
    expect(d.alert).not.toHaveBeenCalled();
    expect(state().findings[0]).toMatchObject({ code: "leftover_text", severity: "stop", stopped: false, testMode: true });
  });

  it("the stop couldn't be saved: the finding is kept but not marked as having stopped", async () => {
    const { d, state } = deps({ pressStop: vi.fn(async () => false), load: async () => ({ input: { ...EMPTY_INPUT, sends: [{ leadId: "L1", at: ago(10) }, { leadId: "L1", at: ago(60) }] }, review: [] }) });
    expect(await runWatchdog({}, d)).toMatchObject({ stopped: false });
    expect(state().findings[0].stopped).toBe(false);
    expect(d.alert).not.toHaveBeenCalled();
  });
});

describe("windowStart", () => {
  it("the last 24 hours, or since the last Resume when that is later", () => {
    expect(windowStart(NOW, null).toISOString()).toBe("2026-11-30T12:00:00.000Z");
    expect(windowStart(NOW, ago(90)).toISOString()).toBe(ago(90));
    expect(windowStart(NOW, ago(3 * 24 * 60)).toISOString()).toBe("2026-11-30T12:00:00.000Z");
  });
});

describe("parseWatchdogState", () => {
  it("nothing saved, or junk: empty; broken findings are dropped", () => {
    expect(parseWatchdogState(null)).toEqual({ lastRunAt: null, aiCheckedUntil: null, seenKeys: [], findings: [] });
    const s = parseWatchdogState({ lastRunAt: "2026-12-01T10:00:00Z", seenKeys: ["a", 3], findings: [{ at: "2026-12-01T10:00:00Z", title: "x", severity: "stop", stopped: true }, { title: "no time" }, null] });
    expect(s.seenKeys).toEqual(["a"]);
    expect(s.findings).toHaveLength(1);
    expect(s.findings[0]).toMatchObject({ title: "x", stopped: true, testMode: false, code: "unknown", leadIds: [] });
  });
});
