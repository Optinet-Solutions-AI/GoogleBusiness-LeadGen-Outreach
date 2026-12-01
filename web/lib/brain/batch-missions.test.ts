/**
 * brain/batch-missions.test.ts — each batch's newest mission, and the earlier ones under it.
 *
 * Inputs:  sample mission rows
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: vi.fn() }));

import { pickLatest } from "./batch-missions";

describe("pickLatest", () => {
  it("the newest mission per batch is shown; the earlier ones are kept, newest first; rows without a batch ignored", () => {
    const m = pickLatest([
      { id: "J1", batch_id: "B1", status: "cancelled", notice: "Stopped", created_at: "2026-11-28T10:00:00Z" },
      { id: "J3", batch_id: "B1", status: "running", notice: null, created_at: "2026-12-01T10:00:00Z" },
      { id: "J2", batch_id: "B1", status: "done", notice: null, created_at: "2026-11-30T10:00:00Z" },
      { id: "J4", batch_id: "B2", status: "review", notice: null, created_at: "2026-12-01T09:00:00Z" },
      { id: "J5", batch_id: null, status: "failed", notice: "x", created_at: "2026-12-01T11:00:00Z" },
    ]);
    expect(m.get("B1")!.latest.jobId).toBe("J3");
    expect(m.get("B1")!.earlier.map((e) => e.jobId)).toEqual(["J2", "J1"]);
    expect(m.get("B2")).toEqual({ latest: { jobId: "J4", status: "review", notice: null, createdAt: "2026-12-01T09:00:00Z" }, earlier: [] });
    expect(m.size).toBe(2);
  });
});
