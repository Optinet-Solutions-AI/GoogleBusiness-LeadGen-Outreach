import { describe, expect, it, vi } from "vitest";
import { BATCH_STEPS, BRAIN_STEPS, brainProgress, clockText, searchLine, progressAt, ProgressWriter, type Progress } from "./progress";

const NOW = new Date("2026-11-27T10:00:00Z");
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("progressAt", () => {
  it("steps before the current one are done, the current one runs, later ones wait", () => {
    const p = progressAt(BATCH_STEPS, "check", "checking websites… 12 of 42", NOW, { done: 12, total: 42 });
    expect(p.steps.map((s) => s.state)).toEqual(["done", "running", "waiting"]);
    expect(p).toMatchObject({ current: "check", line: "checking websites… 12 of 42", done: 12, total: 42, at: NOW.toISOString() });
  });
  it("'finished' marks every step done", () => {
    expect(progressAt(BATCH_STEPS, "finished", "Finished: 30 leads", NOW).steps.every((s) => s.state === "done")).toBe(true);
  });
});

describe("brainProgress (what the Brain page shows)", () => {
  const batch: Progress = progressAt(BATCH_STEPS, "check", "checking websites… 3 of 10", NOW, { done: 3, total: 10 });
  it("while searching it follows the batch, under the Brain's steps", () => {
    const p = brainProgress("searching", batch, null, NOW)!;
    expect(p.steps.map((s) => [s.key, s.state])).toEqual([
      ["understand", "done"],
      ["search", "done"],
      ["check", "running"],
      ["judge", "waiting"],
      ["plan", "waiting"],
    ]);
    expect(p.line).toBe("checking websites… 3 of 10");
  });
  it("while planning it shows its own judging line", () => {
    const own = progressAt(BRAIN_STEPS, "judge", "judging Joe's Plumbing… 5 of 30", NOW, { done: 5, total: 30 });
    expect(brainProgress("planning", batch, own, NOW)!.line).toBe("judging Joe's Plumbing… 5 of 30");
  });
  it("searching before the batch reported anything: the search step runs", () => {
    const p = brainProgress("searching", null, null, NOW)!;
    expect(p.steps.find((s) => s.key === "search")!.state).toBe("running");
    expect(p.line).toBe("starting up…");
  });
  it("planning before any lead is judged; nothing for other statuses", () => {
    expect(brainProgress("planning", null, null, NOW)!.steps.find((s) => s.key === "judge")!.state).toBe("running");
    expect(brainProgress("review", batch, null, NOW)).toBeNull();
  });
});

describe("ProgressWriter (at most one write every 2 seconds, never on the hot path)", () => {
  it("writes the first one, holds rapid updates, always writes a step change and the final flush", async () => {
    let t = 0;
    const write = vi.fn(async () => {});
    const w = new ProgressWriter(write, 2000, () => t);
    const p = (current: string, line: string) => progressAt(BATCH_STEPS, current, line, NOW);
    w.set(p("check", "1 of 10"));
    await tick();
    t = 500;
    w.set(p("check", "2 of 10"));
    t = 900;
    w.set(p("check", "3 of 10"));
    expect(write).toHaveBeenCalledTimes(1);
    t = 2600;
    w.set(p("check", "4 of 10"));
    expect(write).toHaveBeenCalledTimes(2);
    await tick();
    t = 2700;
    w.set(p("save", "saving…"));
    expect(write).toHaveBeenCalledTimes(3);
    await tick();
    t = 2800;
    w.set(p("save", "saving more…"));
    await w.flush();
    expect(write).toHaveBeenCalledTimes(4);
    expect((write.mock.calls[3] as unknown[])[0]).toMatchObject({ line: "saving more…" });
  });
  it("a failing write never throws into the caller", async () => {
    const w = new ProgressWriter(async () => { throw new Error("db down"); }, 0, () => 0);
    expect(() => w.set(progressAt(BATCH_STEPS, "search", "x", NOW))).not.toThrow();
    await expect(w.flush()).resolves.toBeUndefined();
  });
});

describe("review fixes (27 Nov 2026)", () => {
  it("saves one record at a time, newest last: a slow save never lets an older record land after the final one", async () => {
    const saved: string[] = [];
    let release: () => void = () => {};
    const write = vi.fn((p: Progress) =>
      p.line === "41 of 42"
        ? new Promise<void>((r) => {
            release = () => { saved.push(p.line); r(); };
          })
        : Promise.resolve(void saved.push(p.line)),
    );
    const w = new ProgressWriter(write, 0, () => 0);
    w.set(progressAt(BATCH_STEPS, "check", "41 of 42", NOW));
    w.set(progressAt(BATCH_STEPS, "check", "42 of 42", NOW));
    w.set(progressAt(BATCH_STEPS, "finished", "Finished: 42 leads saved", NOW));
    expect(write).toHaveBeenCalledTimes(1);
    release();
    await w.flush();
    expect(saved).toEqual(["41 of 42", "Finished: 42 leads saved"]); // "42 of 42" was replaced by the newer one
  });

  it("flush gives up after its time limit (a stuck save never holds up the batch's final status)", async () => {
    const w = new ProgressWriter(() => new Promise<void>(() => {}), 0, () => 0);
    w.set(progressAt(BATCH_STEPS, "search", "x", NOW));
    const started = Date.now();
    await w.flush(50);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("a paused search says so instead of spinning; no progress at all before migration 079", () => {
    const stopped = progressAt(BATCH_STEPS, "finished", "Stopped: 12 leads saved", NOW);
    const p = brainProgress("searching", stopped, null, NOW, { batchStatus: "paused" })!;
    expect(p).toMatchObject({ paused: true, line: "search paused: resume it on the search page" });
    expect(brainProgress("searching", null, null, NOW, { missing: true })).toBeNull();
    expect(brainProgress("planning", null, null, NOW, { missing: true })).toBeNull();
  });

  it("a search that failed or was cancelled is never called paused (QA AP13)", () => {
    for (const batchStatus of ["failed", "cancelled"]) {
      const p = brainProgress("searching", null, null, NOW, { batchStatus })!;
      expect(p.line).toBe("the search stopped before it finished");
      expect(p.paused).toBeUndefined();
      expect(p.current).toBe("search");
    }
  });

  it("a search that just finished is on its way to picking the leads, not paused", () => {
    const done = progressAt(BATCH_STEPS, "finished", "Finished: 9 leads saved", NOW);
    const p = brainProgress("searching", done, null, NOW, { batchStatus: "done" })!;
    expect(p).toMatchObject({ current: "judge", line: "picking the best leads…" });
    expect(p.paused).toBeUndefined();
  });
});

describe("Autopilot names (30 Nov 2026)", () => {
  it("the steps carry the new labels", () => {
    expect(BRAIN_STEPS.map((x) => x.label)).toEqual(["Mission received", "Find businesses", "Check each business", "Pick the best leads", "Plan ready"]);
  });
  it("a search that hasn't reported yet says it is starting up", () => {
    expect(brainProgress("searching", null, null, NOW)?.line).toBe("starting up…");
  });
});

describe("the search line (30 Nov 2026: it must never look stuck)", () => {
  it("says how many it has found so far", () => {
    expect(searchLine(23)).toBe("searching Google Maps… 23 found so far");
    expect(searchLine(1)).toBe("searching Google Maps… 1 found so far");
  });
  it("before the first result it just says it is searching", () => {
    expect(searchLine(0)).toBe("searching Google Maps…");
  });
  it("the clock reads minutes and seconds", () => {
    expect(clockText(0)).toBe("0:00");
    expect(clockText(65_000)).toBe("1:05");
    expect(clockText(-5)).toBe("0:00");
    expect(clockText(3_725_000)).toBe("62:05");
  });
});
