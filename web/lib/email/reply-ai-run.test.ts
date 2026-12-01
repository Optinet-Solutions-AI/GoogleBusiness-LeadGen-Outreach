import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/services/openai-brain", () => ({
  brainJson: vi.fn(),
  BrainError: class BrainError extends Error {
    constructor(readonly code: string, message: string) {
      super(message);
    }
  },
}));

import { BrainError } from "@/lib/services/openai-brain";
import { draftMessage, draftPending, redraftLatest, RedraftTooSoonError, type DraftContext, type DraftDeps } from "./reply-ai-run";

const NOW = new Date("2026-12-01T10:00:00Z");
const ctx = (over: Partial<DraftContext> = {}): DraftContext => ({
  messageId: "M1",
  leadId: "L1",
  reply: "Yes please, how much is it?\n\nOn Tue Grace wrote:\n> Hi Joe",
  attempts: 0,
  lead: { business_name: "Joe's Plumbing", category: "Plumber", city: "Austin", next_follow_up_at: null, lifecycle_stage: null, segmentLead: { call_segment: "no_website" } },
  ourLast: { subject: "A website for Joe's", body: "We build modern websites." },
  isLatest: true,
  sender: "Grace",
  offerKey: "website_build",
  ...over,
});

function deps(answer: unknown, over: Partial<DraftDeps> = {}) {
  const save = vi.fn(async () => {});
  const applyLead = vi.fn(async () => {});
  const ask = vi.fn(async () => ({ data: answer, usd: 0.008 }));
  const d: DraftDeps = { load: async () => ctx(), claim: async () => true, ask: ask as unknown as DraftDeps["ask"], save, applyLead, now: () => NOW, ...over };
  return { d, save, applyLead, ask };
}

describe("draftMessage", () => {
  it("drafts and saves an interested reply, and tells the lead its category", async () => {
    const { d, save, applyLead, ask } = deps({ category: "interested", summary: "Wants a price", body: "Hi Joe,\n\nThanks!\n\nBest regards,\nGrace", referral: null });
    const r = await draftMessage("M1", d);
    expect(r).toMatchObject({ ok: true, draft: { category: "interested", summary: "Wants a price" } });
    const input = (ask.mock.calls[0] as unknown[])[0] as { input: string; name: string };
    expect(input.name).toBe("reply_draft");
    expect(input.input).toContain("how much is it?");
    expect(input.input).not.toContain("> Hi Joe"); // their words only
    expect(save).toHaveBeenCalledWith("M1", expect.objectContaining({ ai_state: "done", ai_category: "interested", ai_draft_body: expect.stringContaining("Best regards"), ai_error: null }));
    expect(applyLead).toHaveBeenCalledWith("L1", expect.objectContaining({ leadPatch: { reply_category: "interested" }, unsubscribe: false, inboxStatus: "needs_reply" }), expect.anything());
  });

  it("a stop reply is unsubscribed with no draft body", async () => {
    const { d, save, applyLead } = deps({ category: "stop", summary: "Remove me", body: "ok", referral: null });
    await draftMessage("M1", d);
    expect(save).toHaveBeenCalledWith("M1", expect.objectContaining({ ai_category: "stop", ai_draft_body: "" }));
    expect(applyLead).toHaveBeenCalledWith("L1", expect.objectContaining({ unsubscribe: true, inboxStatus: "closed" }), expect.anything());
  });

  it("a failed try is counted; the third failure gives up", async () => {
    const bad = deps({ category: "nonsense", summary: "x", body: "y", referral: null });
    expect(await draftMessage("M1", bad.d)).toMatchObject({ ok: false });
    expect(bad.save).toHaveBeenCalledWith("M1", expect.objectContaining({ ai_attempts: 1, ai_state: "pending" }));
    expect(bad.applyLead).not.toHaveBeenCalled();
    const third = deps(null, { load: async () => ctx({ attempts: 2 }), ask: vi.fn(async () => { throw new Error("timeout"); }) as unknown as DraftDeps["ask"] });
    await draftMessage("M1", third.d);
    expect(third.save).toHaveBeenCalledWith("M1", expect.objectContaining({ ai_attempts: 3, ai_state: "failed", ai_error: expect.stringContaining("timeout") }));
  });
});

describe("draftPending", () => {
  it("drafts up to the cap", async () => {
    const draftOne = vi.fn(async () => ({ ok: true as const, draft: { usd: 0.01 } as never }));
    const r = await draftPending({ cap: 2 }, { listPending: async (cap) => ["a", "b", "c"].slice(0, cap), draftOne });
    expect(r).toEqual({ drafted: 2, failed: 0, usd: 0.02 });
  });

  it("stops at a dead key", async () => {
    const draftOne = vi.fn(async () => {
      throw new BrainError("no_credit", "x");
    });
    const r = await draftPending({ cap: 10 }, { listPending: async () => ["a", "b", "c"], draftOne });
    expect(draftOne).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ drafted: 0, failed: 1 });
  });

  it("without migration 078 it skips", async () => {
    const r = await draftPending({}, { listPending: async () => { throw new Error("column email_messages.ai_state does not exist"); }, draftOne: vi.fn() });
    expect(r).toEqual({ skipped: "Run database update 078 (AI reply handling)." });
  });
});

describe("redraftLatest", () => {
  it("refused within a minute of the last draft", async () => {
    await expect(
      redraftLatest("L1", NOW, { latest: async () => ({ id: "M1", ai_at: "2026-12-01T09:59:30Z" }), reset: vi.fn(), draftOne: vi.fn() }),
    ).rejects.toBeInstanceOf(RedraftTooSoonError);
  });

  it("redrafts the latest reply", async () => {
    const reset = vi.fn(async () => {});
    const draftOne = vi.fn(async () => ({ ok: true as const, draft: { category: "question" } as never }));
    const r = await redraftLatest("L1", NOW, { latest: async () => ({ id: "M1", ai_at: "2026-12-01T09:50:00Z" }), reset, draftOne });
    expect(reset).toHaveBeenCalledWith("M1");
    expect(r).toMatchObject({ category: "question" });
  });

  it("no reply yet", async () => {
    await expect(redraftLatest("L1", NOW, { latest: async () => null, reset: vi.fn(), draftOne: vi.fn() })).rejects.toThrow("No reply to draft yet.");
  });
});

describe("final review fixes (27 Nov 2026)", () => {
  const ok = { category: "stop", summary: "Remove me", body: "", referral: null };

  it("the lead is updated BEFORE the reply is marked done; a failed update is a try, never a lost opt-out", async () => {
    const order: string[] = [];
    const { d, save } = deps(ok, {
      applyLead: vi.fn(async () => { order.push("lead"); throw new Error("db down"); }),
      save: vi.fn(async (_id: string, patch: Record<string, unknown>) => { order.push(String(patch.ai_state)); }),
    });
    expect(await draftMessage("M1", d)).toMatchObject({ ok: false });
    expect(order).toEqual(["lead", "pending"]);
    expect(save).not.toHaveBeenCalledWith("M1", expect.objectContaining({ ai_state: "done" }));
  });

  it("a reply another run is already drafting is skipped, nothing is paid", async () => {
    const { d, ask } = deps(ok, { claim: async () => false });
    expect(await draftMessage("M1", d)).toEqual({ ok: false, error: "busy" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("an older reply finished late doesn't overwrite the lead's latest label, but an opt-out still counts", async () => {
    const late = deps({ category: "interested", summary: "Sure", body: "Hi", referral: null }, { load: async () => ctx({ isLatest: false }) });
    await draftMessage("M1", late.d);
    expect(late.applyLead).toHaveBeenCalledWith("L1", expect.objectContaining({ leadPatch: {}, unsubscribe: false }), expect.anything());
    const lateStop = deps(ok, { load: async () => ctx({ isLatest: false }) });
    await draftMessage("M1", lateStop.d);
    expect(lateStop.applyLead).toHaveBeenCalledWith("L1", expect.objectContaining({ leadPatch: { lifecycle_stage: "unsubscribed" }, unsubscribe: true }), expect.anything());
  });
});

describe("small fixes (27 Nov 2026)", () => {
  it("a Redraft never reopens the Inbox status", async () => {
    const { d, applyLead } = deps({ category: "interested", summary: "Sure", body: "Hi", referral: null });
    await draftMessage("M1", d, { redraft: true });
    expect(applyLead).toHaveBeenCalledWith("L1", expect.objectContaining({ inboxStatus: null }), expect.anything());
  });
  it("the Redraft cooldown also counts a try that failed (no paid retries in a loop)", async () => {
    await expect(
      redraftLatest("L1", NOW, { latest: async () => ({ id: "M1", ai_at: null, ai_claimed_at: "2026-12-01T09:59:40Z" }), reset: vi.fn(), draftOne: vi.fn() }),
    ).rejects.toBeInstanceOf(RedraftTooSoonError);
  });
});

describe("a reply read after the lead opted out (QA A02, 27 Nov 2026)", () => {
  it("keeps the draft on the reply but never relabels the lead or books a follow-up", async () => {
    const { d, save, applyLead } = deps(
      { category: "not_now", summary: "Maybe next month", body: "Thanks, I'll follow up next month.", referral: null },
      { load: async () => ctx({ lead: { ...ctx().lead, lifecycle_stage: "unsubscribed" } }) },
    );
    await draftMessage("M1", d);
    expect(applyLead).toHaveBeenCalledWith("L1", { leadPatch: {}, unsubscribe: false, inboxStatus: null }, expect.anything());
    expect(save).toHaveBeenCalledWith("M1", expect.objectContaining({ ai_state: "done", ai_category: "not_now" }));
  });
});

describe("a stop from a test inbox (Test mode redirect, 28 Nov 2026)", () => {
  it("is labelled and closed, never an unsubscribe of the real business", async () => {
    const { d, applyLead } = deps({ category: "stop", summary: "Remove me", body: "", referral: null }, { load: async () => ctx({ testSender: true }) });
    await draftMessage("M1", d);
    const effects = (applyLead.mock.calls[0] as unknown[])[1] as { leadPatch: Record<string, unknown>; unsubscribe: boolean };
    expect(effects.unsubscribe).toBe(false);
    expect(effects.leadPatch).not.toHaveProperty("lifecycle_stage");
    expect(effects.leadPatch).toMatchObject({ reply_category: "stop" });
  });
});

describe("the team alert (1 Dec 2026)", () => {
  const yes = { category: "interested", summary: "Wants a price", body: "Hi Joe,\n\nThanks!\n\nBest regards,\nGrace", referral: null };
  it("an Interested reply alerts the team with the summary, the draft and the Inbox link", async () => {
    const alert = vi.fn(async () => {});
    const { d } = deps(yes, { alert });
    await draftMessage("M1", d);
    expect(alert).toHaveBeenCalledWith(expect.objectContaining({ reason: "reply_interested", leadId: "L1", business: "Joe's Plumbing", summary: "Wants a price", sourceId: "M1", test: false }));
    expect((alert.mock.calls[0] as unknown as [{ link: string }])[0].link).toMatch(/\/inbox\/L1$/);
  });
  it("a Question reply alerts too; a not-interested reply doesn't", async () => {
    const q = vi.fn(async () => {});
    await draftMessage("M1", deps({ ...yes, category: "question" }, { alert: q }).d);
    expect(q).toHaveBeenCalledWith(expect.objectContaining({ reason: "reply_question" }));
    const no = vi.fn(async () => {});
    await draftMessage("M1", deps({ ...yes, category: "not_interested" }, { alert: no }).d);
    expect(no).not.toHaveBeenCalled();
  });
  it("a Redraft never alerts again", async () => {
    const alert = vi.fn(async () => {});
    await draftMessage("M1", deps(yes, { alert }).d, { redraft: true });
    expect(alert).not.toHaveBeenCalled();
  });
  it("a tester's reply alerts marked as a test", async () => {
    const alert = vi.fn(async () => {});
    await draftMessage("M1", deps(yes, { alert, load: async () => ctx({ testSender: true }) }).d);
    expect(alert).toHaveBeenCalledWith(expect.objectContaining({ test: true }));
  });
});
