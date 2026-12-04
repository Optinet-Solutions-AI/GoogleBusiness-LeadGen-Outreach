/**
 * analytics.test.ts — the funnel counts every outreach channel, once per lead, and never widens.
 *
 * Inputs:  made-up leads and events
 * Outputs: vitest assertions on computeAnalytics
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("./analytics/cost-per-reply-load", () => ({ paged: async () => [], chunks: () => [] }));
vi.mock("./test-data", () => ({ realOnly: (q: unknown) => q, testLabelReady: async () => false }));
vi.mock("./safe-db", () => ({ safeDb: async (_fn: unknown, empty: unknown) => empty }));

import { computeAnalytics } from "./analytics";

function lead(id: string, extra: Record<string, unknown> = {}) {
  return { id, qualified: true, lifecycle_stage: null, primary_offer: null, stage: "scraped", reply_category: null, ...extra };
}
const ev = (lead_id: string, kind: string) => ({ lead_id, kind });
const count = (a: ReturnType<typeof computeAnalytics>, key: string) => a.funnel.find((s) => s.key === key)?.count;
const chan = (a: ReturnType<typeof computeAnalytics>, key: string) => a.by_channel.find((c) => c.key === key)?.count;

describe("computeAnalytics funnel", () => {
  it("counts a lead once in Contacted even with two channels", () => {
    const a = computeAnalytics([lead("L1")], [ev("L1", "email_sent"), ev("L1", "call_placed")], 0);
    expect(count(a, "contacted")).toBe(1);
    expect(chan(a, "email")).toBe(1);
    expect(chan(a, "call")).toBe(1);
  });

  it("counts every channel", () => {
    const a = computeAnalytics(
      [lead("L1"), lead("L2"), lead("L3"), lead("L4")],
      [ev("L1", "email_sent"), ev("L2", "contact_form_sent"), ev("L3", "call_placed"), ev("L4", "dm_sent")],
      0,
    );
    expect(count(a, "contacted")).toBe(4);
    expect(a.by_channel.map((c) => c.key)).toEqual(["email", "form", "call", "dm", "sms"]);
    expect(chan(a, "email")).toBe(1);
    expect(chan(a, "form")).toBe(1);
    expect(chan(a, "call")).toBe(1);
    expect(chan(a, "dm")).toBe(1);
    expect(chan(a, "sms")).toBe(0);
  });

  it("a reply labelled interested counts as Interested", () => {
    const a = computeAnalytics([lead("L1", { reply_category: "interested" })], [ev("L1", "email_sent"), ev("L1", "email_reply")], 0);
    expect(count(a, "replied")).toBe(1);
    expect(count(a, "interested")).toBe(1);
    expect(count(a, "won")).toBe(0);
  });

  it("never widens", () => {
    const a = computeAnalytics([lead("L1", { stage: "closed_won" })], [], 0);
    expect(a.funnel.map((s) => s.count)).toEqual([1, 1, 1, 1, 1]);
    expect(a.funnel.map((s) => s.key)).toEqual(["found", "contacted", "replied", "interested", "won"]);
  });

  it("call declined is a reply, not interest", () => {
    const a = computeAnalytics([lead("L1")], [ev("L1", "call_placed"), ev("L1", "call_declined")], 0);
    expect(count(a, "replied")).toBe(1);
    expect(count(a, "interested")).toBe(0);
  });

  it("skips unqualified leads", () => {
    const a = computeAnalytics([lead("L1", { qualified: false })], [ev("L1", "email_sent")], 0);
    expect(count(a, "found")).toBe(0);
    expect(count(a, "contacted")).toBe(0);
    expect(a.is_empty).toBe(true);
  });

  it("rates", () => {
    const leads = Array.from({ length: 10 }, (_, i) => lead(`L${i + 1}`));
    leads[1] = lead("L2", { stage: "closed_won" });
    const events = [
      ev("L1", "email_sent"),
      ev("L2", "email_sent"),
      ev("L3", "email_sent"),
      ev("L4", "email_sent"),
      ev("L3", "email_reply"),
    ];
    const a = computeAnalytics(leads, events, 10);
    // contacted L1-L4 (4), replied L2 (won) + L3 (2), interested L2 (1), won L2 (1)
    expect(a.rates).toEqual({ reply: 50, interested: 50, win: 10 });
  });

  it("a sample site claim counts as Replied and Interested", () => {
    const a = computeAnalytics([lead("L1")], [ev("L1", "sample_claimed")], 0);
    expect(count(a, "contacted")).toBe(1);
    expect(count(a, "replied")).toBe(1);
    expect(count(a, "interested")).toBe(1);
  });

  it("stage replied with no events counts as Contacted and Replied", () => {
    const a = computeAnalytics([lead("L1", { stage: "replied" })], [], 0);
    expect(a.funnel.map((s) => s.count)).toEqual([1, 1, 1, 0, 0]);
  });

  it("splits replied and won by primary offer", () => {
    const a = computeAnalytics(
      [lead("L1", { primary_offer: "build_website", stage: "closed_won" }), lead("L2", { primary_offer: "build_website" }), lead("L3", { primary_offer: "improve_website", stage: "replied" })],
      [ev("L2", "email_sent")],
      0,
    );
    const row = (o: string) => a.by_offer.find((r) => r.offer === o);
    expect(row("build_website")).toMatchObject({ replied: 1, won: 1 });
    expect(row("improve_website")).toMatchObject({ replied: 1, won: 0 });
  });
});
