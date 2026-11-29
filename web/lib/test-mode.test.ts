/**
 * test-mode.test.ts — the Test mode chip must show the real state right after a switch (review fix, 30 Nov 2026).
 *
 * Inputs:  a fake app_settings row
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";

const row = vi.hoisted(() => ({ value: { on: true, emails: [], phones: [], hosts: [] } as Record<string, unknown> }));
vi.mock("@/lib/db", () => ({
  getDb: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { value: row.value }, error: null }) }) }) }) }),
}));

import { freshTestMode, getTestMode, resetTestModeCache } from "./test-mode";

describe("freshTestMode", () => {
  it("reads the setting again even when another read is still remembered", async () => {
    resetTestModeCache();
    expect((await getTestMode()).on).toBe(true);
    row.value = { on: false, emails: [], phones: [], hosts: [] };
    // The remembered answer (30 seconds) is what a page would otherwise show after a switch made elsewhere.
    expect((await getTestMode()).on).toBe(true);
    expect((await freshTestMode()).on).toBe(false);
    expect((await getTestMode()).on).toBe(false);
  });
});
