/**
 * verify/free-check.test.ts — every email a search finds is checked by itself with the free steps, never a paid one.
 *
 * Inputs:  fake DNS answers, fake lead rows
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-guard", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ info: () => {}, warn: () => {} }) }));
// A paid checker must never be called from here.
const paid = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/services/email-validator/email-verifier.hunter", () => ({ verifyHunter: async () => (paid.calls++, null) }));
vi.mock("@/lib/services/email-validator/email-verifier.zerobounce", () => ({ verifyZeroBounce: async () => (paid.calls++, null) }));
vi.mock("@/lib/services/email-validator/email-verifier.millionverifier", () => ({ verifyMillionVerifier: async () => (paid.calls++, null) }));

import { checkLeadEmails, freeCheckEmail } from "./free-check";

const mxOk = async () => ({ status: "valid" as const, decisive: false, mxTop: "mx.joes.com", providerType: null });
const noMx = async () => ({ status: "invalid" as const, decisive: true, mxTop: null, providerType: null });

describe("freeCheckEmail", () => {
  it("a normal address whose domain takes mail: looks OK (sendable), no paid checker", async () => {
    const r = await freeCheckEmail("owner@joesplumbing.com", { mx: mxOk as never });
    expect(r.status).toBe("likely");
    expect(paid.calls).toBe(0);
  });
  it("a domain with no mail servers: bad", async () => {
    expect((await freeCheckEmail("owner@nosuchdomain-xyz.com", { mx: noMx as never })).status).toBe("invalid");
  });
  it("junk and broken addresses are bad without any lookup", async () => {
    const mx = vi.fn(mxOk);
    expect((await freeCheckEmail("not an email", { mx: mx as never })).status).toBe("invalid");
    expect((await freeCheckEmail("noreply@joesplumbing.com", { mx: mx as never })).status).toBe("invalid");
    expect(mx).not.toHaveBeenCalled();
  });
});

describe("checkLeadEmails", () => {
  it("checks each lead that has an email and no check yet, and saves the result", async () => {
    const saved: Record<string, unknown>[] = [];
    const n = await checkLeadEmails(
      [
        { id: "L1", email: "owner@joesplumbing.com" },
        { id: "L2", email: "noreply@x.com" },
      ],
      { check: (e) => freeCheckEmail(e, { mx: mxOk as never }), save: async (id, patch) => void saved.push({ id, ...patch }) },
    );
    expect(n).toEqual({ checked: 2, byStatus: { likely: 1, invalid: 1 } });
    // Checked side by side, so they finish in any order.
    expect(saved.map((s) => [s.id, s.verification_status]).sort()).toEqual([
      ["L1", "likely"],
      ["L2", "invalid"],
    ]);
    expect(saved[0]).toHaveProperty("verified_at");
  });
  it("a check that fails (a DNS hiccup) is skipped, never stops the others", async () => {
    const saved: string[] = [];
    const n = await checkLeadEmails(
      [
        { id: "L1", email: "a@a.com" },
        { id: "L2", email: "b@b.com" },
      ],
      {
        check: async (e) => {
          if (e === "a@a.com") throw new Error("dns timeout");
          return freeCheckEmail(e, { mx: mxOk as never });
        },
        save: async (id) => void saved.push(id),
      },
    );
    expect(n.checked).toBe(1);
    expect(saved).toEqual(["L2"]);
  });
});
