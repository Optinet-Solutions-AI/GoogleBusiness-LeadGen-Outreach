/**
 * call-brief-run.test.ts — writing the call back brief with a mocked AI (no paid calls), the worker's never-throw path
 * with its per-run cap, and the "Write the brief" button (cooldown, fetching a missing transcript).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ info: () => {}, warn: () => {} }) }));
vi.mock("@/lib/config", () => ({ env: { OPENAI_CALL_BRIEF_MODEL: "gpt-5.4-mini", CALL_BRIEF_MAX_PER_RUN: 2 } }));
vi.mock("@/lib/services/openai-brain", () => ({ brainJson: vi.fn(), isBrainConfigured: vi.fn(() => true) }));
vi.mock("@/lib/services/voizo", () => ({ getCall: vi.fn() }));
vi.mock("@/lib/lead-signal-data", () => ({ fetchSignals: vi.fn() }));
vi.mock("./talking-points-load", () => ({ offerOfVoizoCampaign: vi.fn() }));

import { isBrainConfigured } from "@/lib/services/openai-brain";
import { briefBeforeAlert, BriefTooSoonError, loadLeadCallBrief, NoTranscriptError, requestCallBrief, resetBriefRun, writeCallBrief, type BriefCall, type BriefDeps } from "./call-brief-run";

const NOW = new Date("2026-12-01T10:00:00Z");
const TRANSCRIPT = "AI: Would a free sample help?\nUser: Yes, that would be great. How much is it after?";
const ANSWER = { quote: "Yes, that would be great.", questions: ["How much is it after?"], openers: ["a", "b", "c"] };

const CALL: BriefCall & { created_at: string } = {
  id: "A1",
  lead_id: "L1",
  provider_call_id: "V1",
  offer_pitched: "build_website",
  transcript: TRANSCRIPT,
  meta: { phone: "+15125550100", voizo_campaign_id: null },
  created_at: "2026-12-01T09:00:00Z",
};

function deps(over: Partial<BriefDeps> = {}) {
  const patchMeta = vi.fn(async () => {});
  const ask = vi.fn(async () => ({ data: ANSWER as unknown, usd: 0.009 }));
  const saveTranscript = vi.fn(async () => {});
  const d: BriefDeps = {
    loadCall: async () => CALL,
    loadLead: async () => ({
      business_name: "Joe's Plumbing", category: "Plumber", contact_owner_name: null, demo_url: null, call_segment: "no_website",
      has_website: false, website_kind: "none", needs_improvement: null, signal_type: null, signal_meta: null, city: "Austin, TX",
    }),
    offerOf: async () => null,
    ask: ask as unknown as BriefDeps["ask"],
    patchMeta,
    fetchTranscript: async () => null,
    saveTranscript,
    latestInterested: async () => CALL,
    now: () => NOW,
    ...over,
  };
  return { d, patchMeta, ask, saveTranscript };
}

beforeEach(() => {
  resetBriefRun();
  vi.mocked(isBrainConfigured).mockReturnValue(true);
});

describe("writeCallBrief", () => {
  it("asks once with the transcript and the offer's facts, and saves the brief on the call", async () => {
    const { d, patchMeta, ask } = deps();
    const b = await writeCallBrief("A1", { source: "auto" }, d);
    expect(b).toMatchObject({ quote: "Yes, that would be great.", questions: ["How much is it after?"], openers: ["a", "b", "c"], usd: 0.009, source: "auto" });
    expect(ask).toHaveBeenCalledTimes(1);
    const arg = (ask.mock.calls[0] as unknown[])[0] as { model: string; input: string };
    expect(arg.model).toBe("gpt-5.4-mini");
    expect(arg.input).toContain("OFFER WE PITCHED: New website");
    expect(arg.input).toContain("Joe's Plumbing on Google in Austin");
    expect(patchMeta).toHaveBeenCalledWith("A1", expect.objectContaining({ brief: b, brief_error: null }));
  });
  it("the picked agent's offer wins over the one saved on the call", async () => {
    const { d, ask } = deps({ offerOf: async () => "ai_receptionist", loadCall: async () => ({ ...CALL, meta: { voizo_campaign_id: "C9" } }) });
    await writeCallBrief("A1", { source: "auto" }, d);
    expect(((ask.mock.calls[0] as unknown[])[0] as { input: string }).input).toContain("OFFER WE PITCHED: AI voice agent");
  });
  it("an unusable answer saves an error, not a brief", async () => {
    const { d, patchMeta } = deps({ ask: (async () => ({ data: { quote: null, questions: [], openers: [] }, usd: 0.008 })) as unknown as BriefDeps["ask"] });
    expect(await writeCallBrief("A1", { source: "auto" }, d)).toBeNull();
    expect(patchMeta).toHaveBeenCalledWith("A1", expect.objectContaining({ brief_error: expect.any(String) }));
  });
  it("no transcript → refused before any paid call", async () => {
    const { d, ask } = deps({ loadCall: async () => ({ ...CALL, transcript: null }) });
    await expect(writeCallBrief("A1", { source: "auto" }, d)).rejects.toThrow("no transcript");
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("briefBeforeAlert (the call worker)", () => {
  it("never throws: an AI failure is saved as an error and returns null", async () => {
    const { d, patchMeta } = deps({ ask: (async () => { throw new Error("openai down"); }) as unknown as BriefDeps["ask"] });
    expect(await briefBeforeAlert("A1", TRANSCRIPT, d)).toBeNull();
    expect(patchMeta).toHaveBeenCalledWith("A1", expect.objectContaining({ brief_error: expect.any(String) }));
  });
  it("even a failing save never throws", async () => {
    const { d } = deps({ ask: (async () => { throw new Error("x"); }) as unknown as BriefDeps["ask"], patchMeta: async () => { throw new Error("db down"); } });
    expect(await briefBeforeAlert("A1", TRANSCRIPT, d)).toBeNull();
  });
  it("skips without a transcript, an attempt id or an OpenAI key (nothing paid)", async () => {
    const { d, ask } = deps();
    expect(await briefBeforeAlert("A1", "  ", d)).toBeNull();
    expect(await briefBeforeAlert(null, TRANSCRIPT, d)).toBeNull();
    vi.mocked(isBrainConfigured).mockReturnValue(false);
    expect(await briefBeforeAlert("A1", TRANSCRIPT, d)).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });
  it("stops at CALL_BRIEF_MAX_PER_RUN per run (2 here), counting from zero each tick", async () => {
    const { d, ask } = deps();
    await briefBeforeAlert("A1", TRANSCRIPT, d);
    await briefBeforeAlert("A2", TRANSCRIPT, d);
    expect(await briefBeforeAlert("A3", TRANSCRIPT, d)).toBeNull();
    expect(ask).toHaveBeenCalledTimes(2);
    resetBriefRun();
    await briefBeforeAlert("A4", TRANSCRIPT, d);
    expect(ask).toHaveBeenCalledTimes(3);
  });
});

describe("requestCallBrief (Write the brief)", () => {
  it("refused within 2 minutes of the last try, before any paid call", async () => {
    const { d, ask } = deps({ latestInterested: async () => ({ ...CALL, meta: { brief_tried_at: "2026-12-01T09:59:00Z" } }) });
    await expect(requestCallBrief("L1", d)).rejects.toBeInstanceOf(BriefTooSoonError);
    expect(ask).not.toHaveBeenCalled();
  });
  it("fetches a transcript we never saved from Voizo (free), keeps it, then writes the brief", async () => {
    const { d, saveTranscript, ask } = deps({
      latestInterested: async () => ({ ...CALL, transcript: null }),
      loadCall: async () => ({ ...CALL, transcript: null }),
      fetchTranscript: async () => TRANSCRIPT,
    });
    const b = await requestCallBrief("L1", d);
    expect(saveTranscript).toHaveBeenCalledWith("A1", TRANSCRIPT);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(b.source).toBe("button");
  });
  it("no transcript anywhere → a plain refusal, nothing paid", async () => {
    const { d, ask } = deps({ latestInterested: async () => ({ ...CALL, transcript: null }) });
    await expect(requestCallBrief("L1", d)).rejects.toBeInstanceOf(NoTranscriptError);
    expect(ask).not.toHaveBeenCalled();
  });
  it("no interested call on the lead", async () => {
    const { d } = deps({ latestInterested: async () => null });
    await expect(requestCallBrief("L1", d)).rejects.toThrow("no call");
  });
});

describe("loadLeadCallBrief", () => {
  it("the newest interested call, its brief and the wait", async () => {
    const brief = { quote: null, questions: [], openers: ["a"], model: "m", usd: 0.01, at: "2026-12-01T09:59:30Z", source: "auto" };
    const { d } = deps({ latestInterested: async () => ({ ...CALL, meta: { brief, brief_tried_at: "2026-12-01T09:59:30Z" } }) });
    expect(await loadLeadCallBrief("L1", d)).toEqual({ attemptId: "A1", callAt: CALL.created_at, brief, waitSeconds: 90, error: null });
  });
  it("null when the lead has no interested call", async () => {
    const { d } = deps({ latestInterested: async () => null });
    expect(await loadLeadCallBrief("L1", d)).toBeNull();
  });
});
