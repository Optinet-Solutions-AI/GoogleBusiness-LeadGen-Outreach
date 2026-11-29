/**
 * send-now.test.ts — what "Send now" releases on a running Brain job (29 Nov 2026).
 *
 * Inputs:  plan rows
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { releasePlan, releasedForm, skipWindowActive } from "./send-now";

const NOW = new Date("2026-11-29T16:00:00Z");
const row = (id: string, over: Record<string, unknown> = {}) => ({
  lead_id: id,
  channels: ["email", "form", "call"] as ("email" | "form" | "call")[],
  first_touch_at: "2026-11-30T08:20:00Z",
  call_due_at: "2026-12-02T08:20:00Z",
  form_state: "pending" as string | null,
  call_state: "pending" as string | null,
  outcome: null as string | null,
  ...over,
});

describe("releasePlan", () => {
  it("live: first emails and contact forms still waiting go now; calls keep their slot", () => {
    expect(releasePlan([row("A")], NOW, false)).toEqual({ emails: ["A"], forms: ["A"], calls: [] });
  });
  it("Test mode: the AI call goes now too (it only rings a test phone)", () => {
    expect(releasePlan([row("A")], NOW, true)).toEqual({ emails: ["A"], forms: ["A"], calls: ["A"] });
  });
  it("only what each row has: its channels, a pending form / call; nothing for a lead already done or already touched", () => {
    const rows = [
      row("B", { channels: ["email"] }),
      row("C", { form_state: "sent", call_state: "queued" }),
      row("D", { outcome: "won" }),
      row("E", { first_touch_at: "2026-11-29T10:00:00Z" }),
    ];
    expect(releasePlan(rows, NOW, true)).toEqual({ emails: ["B", "C"], forms: [], calls: [] });
  });
});

describe("releasedForm", () => {
  it("a form whose first touch is at or before Send now skips the sending window", () => {
    expect(releasedForm({ first_touch_at: "2026-11-29T16:00:00Z" }, "2026-11-29T16:00:00Z", new Date("2026-11-29T16:10:00Z"))).toBe(true);
    expect(releasedForm({ first_touch_at: "2026-11-30T08:20:00Z" }, "2026-11-29T16:00:00Z", new Date("2026-11-29T16:10:00Z"))).toBe(false);
    expect(releasedForm({ first_touch_at: "2026-11-29T16:00:00Z" }, null)).toBe(false);
  });
});

describe("Send now wears off after an hour (review fix, 29 Nov 2026)", () => {
  it("a release skips the window only within the hour after the press", () => {
    expect(skipWindowActive("2026-11-29T16:00:00Z", new Date("2026-11-29T16:40:00Z"))).toBe(true);
    expect(skipWindowActive("2026-11-29T16:00:00Z", new Date("2026-11-29T17:30:00Z"))).toBe(false);
    expect(skipWindowActive(null, new Date("2026-11-29T16:40:00Z"))).toBe(false);
  });
  it("a form left over the next day goes back to the sending window", () => {
    expect(releasedForm({ first_touch_at: "2026-11-29T16:00:00Z" }, "2026-11-29T16:00:00Z", new Date("2026-11-30T03:00:00Z"))).toBe(false);
    expect(releasedForm({ first_touch_at: "2026-11-29T16:00:00Z" }, "2026-11-29T16:00:00Z", new Date("2026-11-29T16:20:00Z"))).toBe(true);
  });
});
