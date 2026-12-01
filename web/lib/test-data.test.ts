/**
 * test-data.test.ts — the Test label: numbers leave test rows out once migration 085 is there, and stay as they were
 * before it.
 *
 * Inputs:  a fake database
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ info: () => {}, warn: () => {} }) }));
const db = vi.hoisted(() => ({ probeError: null as { message: string } | null, updated: null as Record<string, unknown> | null, row: { id: "B1", is_test: true } as Record<string, unknown> | null }));
vi.mock("@/lib/db", () => ({
  getDb: () => ({
    from: () => ({
      select: () => ({ limit: async () => ({ data: [], error: db.probeError }) }),
      update: (patch: Record<string, unknown>) => {
        db.updated = patch;
        return { eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: db.row, error: null }) }) }) };
      },
    }),
  }),
}));

import { realEvents, realEventsOnly, realOnly, resetTestLabelCache, setBatchTest, testLabelReady } from "./test-data";

const query = () => {
  const calls: [string, unknown][] = [];
  const q = { calls, eq(c: string, v: unknown) { calls.push([c, v]); return q; } };
  return q;
};

beforeEach(() => {
  resetTestLabelCache();
  db.probeError = null;
  db.updated = null;
  db.row = { id: "B1", is_test: true };
});

describe("leaving test rows out of a number", () => {
  it("with the label there: leads / batches are filtered, and rows that hang off a lead are filtered through it", () => {
    expect(realOnly(query(), true).calls).toEqual([["is_test", false]]);
    expect(realEvents("kind,created_at", true)).toBe("kind,created_at,leads!inner(is_test)");
    expect(realEventsOnly(query(), true).calls).toEqual([["leads.is_test", false]]);
  });
  it("before migration 085: nothing changes (everything counts, as before)", () => {
    expect(realOnly(query(), false).calls).toEqual([]);
    expect(realEvents("kind,created_at", false)).toBe("kind,created_at");
    expect(realEventsOnly(query(), false).calls).toEqual([]);
  });
});

describe("testLabelReady", () => {
  it("true when the column is there; false (and asked again later) when it isn't", async () => {
    expect(await testLabelReady()).toBe(true);
    resetTestLabelCache();
    db.probeError = { message: "column batches.is_test does not exist" };
    expect(await testLabelReady()).toBe(false);
  });
});

describe("setBatchTest", () => {
  it("switches the batch's label", async () => {
    expect(await setBatchTest("B1", true)).toEqual({ ok: true, is_test: true });
    expect(db.updated).toEqual({ is_test: true });
  });
  it("an unknown batch: 404", async () => {
    db.row = null;
    expect(await setBatchTest("nope", true)).toMatchObject({ ok: false, status: 404 });
  });
  it("before migration 085: refused with what to run, nothing written", async () => {
    db.probeError = { message: "column batches.is_test does not exist" };
    const r = await setBatchTest("B1", true);
    expect(r).toMatchObject({ ok: false, status: 503 });
    expect((r as { message: string }).message).toContain("085");
    expect(db.updated).toBeNull();
  });
});
