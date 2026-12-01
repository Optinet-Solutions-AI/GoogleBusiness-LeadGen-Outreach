/**
 * samples-run.test.ts — Autopilot's sample websites on the worker: claimed once, built within the budget, a failure
 * holds the lead, a built one is released into the email schedule with its day 0; a stuck build fails.
 *
 * Inputs:  fake deps (no db, no build, no email campaign)
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";
import { releaseRow, runSamples, type SampleDeps, type SampleRow } from "./samples-run";
import type { BrainJob } from "./jobs";
import { DEFAULT_SETTINGS } from "./rules";

const NOW = Date.parse("2026-12-01T15:00:00Z"); // a Tuesday, 10:00 in Chicago
const job = (over: Partial<BrainJob> = {}): BrainJob => ({
  id: "J1", command: "Find 50 plumbers in Austin", intent: "find_and_work", status: "running",
  ask: { intent: "find_and_work", niche: "plumbers", place: "Austin, TX", countryCode: "us", count: 3, batchHint: null, missing: null },
  settings: DEFAULT_SETTINGS, batch_id: "B1", email_campaign_id: "C1", spent_usd: 1, notice: null, approved_at: "2026-12-01T14:00:00Z", created_at: "", updated_at: "", ...over,
});
const row = (lead_id: string, over: Partial<SampleRow> = {}): SampleRow => ({
  job_id: "J1", lead_id, offer: "website_build", channels: ["email", "form", "call"], approved: true, first_touch_at: null, call_due_at: null,
  form_state: "pending", call_state: "pending", outcome: null, sample_state: "waiting", sample_at: "2026-12-01T14:00:00Z", ...over,
});

function deps(over: Partial<SampleDeps> = {}) {
  const writes: { leadId: string; patch: Record<string, unknown>; onlyIf?: unknown }[] = [];
  const d: SampleDeps = {
    now: () => NOW,
    setRow: vi.fn(async (_j, leadId, patch, onlyIf) => {
      writes.push({ leadId, patch, onlyIf });
      return true;
    }),
    build: vi.fn(async () => ({ ok: true as const, demoUrl: "https://joes.pages.dev" })),
    enroll: vi.fn(async () => ({ slot: "2026-12-01T16:10:00.000Z" })),
    window: vi.fn(async () => ({ tz: "America/Chicago", days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 })),
    stillRunning: vi.fn(async () => true),
    ...over,
  };
  return { d, writes };
}

describe("runSamples", () => {
  it("claims a waiting sample, builds it, then releases the lead with its day 0 and call day", async () => {
    const { d, writes } = deps();
    const r = row("A");
    const budget = { left: 2, deadline: NOW + 60_000 };
    const out = await runSamples(job(), [r], budget, d);
    expect(out).toEqual({ built: 1, failed: 0, released: 1 });
    expect(budget.left).toBe(1);
    expect(writes[0]).toMatchObject({ leadId: "A", patch: { sample_state: "building" }, onlyIf: { sample_state: "waiting" } });
    expect(writes[1]).toMatchObject({ patch: { sample_state: "built", sample_note: null }, onlyIf: { sample_state: "building" } });
    expect(d.enroll).toHaveBeenCalledWith(expect.objectContaining({ id: "J1" }), "A", "website_build");
    expect(r).toMatchObject({ first_touch_at: "2026-12-01T16:10:00.000Z", call_due_at: "2026-12-03T16:10:00.000Z", channels: ["email", "form", "call"] });
  });

  it("a failed build holds the lead with the reason; nothing is enrolled", async () => {
    const { d, writes } = deps({ build: vi.fn(async () => ({ ok: false as const, reason: "The sample site couldn't be put online (Cloudflare). Try again later." })) });
    const r = row("A");
    const out = await runSamples(job(), [r], { left: 2, deadline: NOW + 60_000 }, d);
    expect(out).toEqual({ built: 0, failed: 1, released: 0 });
    expect(writes[1].patch).toMatchObject({ sample_state: "failed", sample_note: expect.stringContaining("Cloudflare") });
    expect(d.enroll).not.toHaveBeenCalled();
    expect(r.first_touch_at).toBeNull();
  });

  it("never past the budget, and a lead another run claimed is left alone", async () => {
    let n = 0;
    const { d } = deps({ setRow: vi.fn(async (_j, _l, patch) => (patch.sample_state === "building" ? ++n !== 1 : true)) });
    const out = await runSamples(job(), [row("A"), row("B"), row("C")], { left: 1, deadline: NOW + 60_000 }, d);
    expect(out.built).toBe(1);
    expect(d.build).toHaveBeenCalledTimes(1);
    expect(d.build).toHaveBeenCalledWith("B");
  });

  it("a build stuck on building for 30 minutes is marked failed (held for the operator)", async () => {
    const { d, writes } = deps();
    const out = await runSamples(job(), [row("A", { sample_state: "building", sample_at: "2026-12-01T13:00:00Z" })], { left: 2, deadline: NOW + 60_000 }, d);
    expect(out.failed).toBe(1);
    expect(writes[0]).toMatchObject({ patch: { sample_state: "failed" }, onlyIf: { sample_state: "building" } });
    expect(d.build).not.toHaveBeenCalled();
  });

  it("a paused job builds and releases nothing", async () => {
    const { d } = deps({ stillRunning: vi.fn(async () => false) });
    const out = await runSamples(job(), [row("A"), row("B", { sample_state: "built" })], { left: 2, deadline: NOW + 60_000 }, d);
    expect(out).toEqual({ built: 0, failed: 0, released: 0 });
    expect(d.build).not.toHaveBeenCalled();
    expect(d.enroll).not.toHaveBeenCalled();
  });
});

describe("releaseRow", () => {
  it("built or sent without a sample: claimed on sample_at, then scheduled", async () => {
    const { d, writes } = deps();
    const r = row("A", { sample_state: "skipped" });
    expect(await releaseRow(job(), r, d)).toBe("released");
    expect(writes[0]).toMatchObject({ patch: { sample_at: expect.any(String) }, onlyIf: { sample_state: "skipped", sample_at: "2026-12-01T14:00:00Z", unreleased: true } });
    expect(writes[1].patch).toMatchObject({ first_touch_at: "2026-12-01T16:10:00.000Z" });
  });

  it("a lead that can no longer be emailed keeps its other channels, with a note", async () => {
    const { d, writes } = deps({ enroll: vi.fn(async () => ({ slot: null, note: "This batch is already being emailed" })) });
    const r = row("A", { sample_state: "built" });
    expect(await releaseRow(job(), r, d)).toBe("released");
    expect(writes[1].patch).toMatchObject({ channels: ["form", "call"], first_touch_at: expect.any(String), outcome_reason: expect.stringContaining("Email dropped") });
  });

  it("with no channel left it is closed with the reason", async () => {
    const { d, writes } = deps({ enroll: vi.fn(async () => ({ slot: null, note: "No lead in this batch can be emailed" })) });
    const r = row("A", { sample_state: "built", channels: ["email"], form_state: null, call_state: null });
    expect(await releaseRow(job(), r, d)).toBe("stopped");
    expect(writes[1].patch).toMatchObject({ outcome: "stopped", outcome_reason: "No lead in this batch can be emailed" });
  });

  it("a row someone else released (claim lost), or one not ready, is left alone", async () => {
    const { d } = deps({ setRow: vi.fn(async () => false) });
    expect(await releaseRow(job(), row("A", { sample_state: "built" }), d)).toBe("skipped");
    expect(d.enroll).not.toHaveBeenCalled();
    const ready = deps();
    expect(await releaseRow(job(), row("A", { sample_state: "waiting" }), ready.d)).toBe("skipped");
    expect(await releaseRow(job(), row("A", { sample_state: "built", first_touch_at: "2026-12-01T16:00:00Z" }), ready.d)).toBe("skipped");
  });
});
