/**
 * alerts/notify.test.ts — the team alert goes out once per event, on the channels that are set up, and never throws.
 *
 * Inputs:  fake channels and event store
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/services/telegram", () => ({ sendTelegram: vi.fn() }));
vi.mock("@/lib/services/ongage", () => ({ isOngageConfigured: () => false, sendEmailOngage: vi.fn() }));
vi.mock("@/lib/services/email-sender", () => ({ getSenderAccount: vi.fn() }));

import { notifyTeam, type NotifyDeps } from "./notify";
import type { TeamAlert } from "./rules";

const A: TeamAlert = { reason: "reply_interested", leadId: "L1", business: "Joe's", summary: "Yes please", draft: "Hi", link: "https://x/inbox/L1", test: false, sourceId: "M1" };

function deps(over: Partial<NotifyDeps> = {}) {
  const d: NotifyDeps = {
    alreadySent: vi.fn(async () => false),
    telegram: vi.fn(async () => ({ sent: true })),
    email: vi.fn(async () => ({ sent: true })),
    record: vi.fn(async () => {}),
    now: () => new Date("2026-12-01T12:00:00Z"),
    ...over,
  };
  return d;
}

describe("notifyTeam", () => {
  it("sends on both channels and records the event with its key", async () => {
    const d = deps();
    expect(await notifyTeam(A, d)).toEqual({ sent: ["telegram", "email"] });
    expect(d.record).toHaveBeenCalledWith("L1", expect.objectContaining({ reason: "reply_interested", key: "reply_interested:M1", channels: ["telegram", "email"] }));
  });
  it("a second alert for the same event is not sent", async () => {
    const d = deps({ alreadySent: vi.fn(async () => true) });
    expect(await notifyTeam(A, d)).toEqual({ sent: [], skipped: "duplicate" });
    expect(d.telegram).not.toHaveBeenCalled();
    expect(d.email).not.toHaveBeenCalled();
  });
  it("a channel that isn't set up is skipped and noted; the event is still recorded", async () => {
    const d = deps({ telegram: vi.fn(async () => ({ sent: false, reason: "not_configured" })) });
    expect(await notifyTeam(A, d)).toEqual({ sent: ["email"] });
    expect(d.record).toHaveBeenCalledWith("L1", expect.objectContaining({ channels: ["email"], telegram_skipped: "not_configured" }));
  });
  it("never throws, whatever fails", async () => {
    const d = deps({ telegram: vi.fn(async () => { throw new Error("down"); }), record: vi.fn(async () => { throw new Error("db"); }) });
    await expect(notifyTeam(A, d)).resolves.toEqual({ sent: [] });
  });
});
