/**
 * paged.test.ts — paged() keeps reading until a short page, so a read past Supabase's 1,000-row cap is not cut off.
 *
 * Inputs:  a fake page function
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ info: () => {}, warn: () => {} }) }));
vi.mock("@/lib/test-mode", () => ({ getTestMode: async () => ({}) }));

import { chunks, paged } from "./cost-per-reply-load";

describe("paged", () => {
  it("reads a second page when the first is full", async () => {
    const page = vi.fn(async (from: number) => ({
      data: from === 0 ? Array.from({ length: 1000 }, (_, i) => ({ i })) : [{ i: 1000 }, { i: 1001 }, { i: 1002 }],
      error: null,
    }));
    const rows = await paged<{ i: number }>(page);
    expect(rows).toHaveLength(1003);
    expect(page).toHaveBeenCalledTimes(2);
    expect(page).toHaveBeenNthCalledWith(2, 1000, 1999);
  });

  it("throws the database error", async () => {
    await expect(paged(async () => ({ data: null, error: { message: "boom" } }))).rejects.toThrow("boom");
  });
});

describe("chunks", () => {
  it("splits into pieces of n", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
