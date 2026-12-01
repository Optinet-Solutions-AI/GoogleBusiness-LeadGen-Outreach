import { describe, expect, it } from "vitest";
import { TOKEN_LENGTH, sampleToken, tokenMatches } from "./token";

const A = "6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f50";
const B = "0b1c2d3e-4f50-4c5e-8f9a-6f1c2a7e3b4d";

describe("sample token", () => {
  it("is stable, 32 hex characters, and different per lead and per secret", () => {
    const t = sampleToken(A, "k");
    expect(t).toMatch(new RegExp(`^[0-9a-f]{${TOKEN_LENGTH}}$`));
    expect(sampleToken(A, "k")).toBe(t);
    expect(sampleToken(B, "k")).not.toBe(t);
    expect(sampleToken(A, "other")).not.toBe(t);
  });
  it("only matches its own lead", () => {
    const t = sampleToken(A, "k");
    expect(tokenMatches(A, t, "k")).toBe(true);
    expect(tokenMatches(A.toUpperCase(), t.toUpperCase(), "k")).toBe(true);
    expect(tokenMatches(B, t, "k")).toBe(false);
    expect(tokenMatches(A, t, "other")).toBe(false);
    expect(tokenMatches(A, "short", "k")).toBe(false);
  });
});
