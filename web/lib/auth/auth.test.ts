/**
 * auth.test.ts — the sign-in cookie can't be forged or reused after it expires; the open addresses are exactly the
 * public ones.
 *
 * Inputs:  lib/auth/session.ts, lib/auth/public-paths.ts
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { readSession, sessionSecret, signSession, SESSION_DAYS } from "./session";
import { isPublicPath, lockOn, safeNext } from "./public-paths";

const USER = { uid: "u1", email: "test@leadgen.com", name: "Ramona" };

describe("session cookie", () => {
  it("reads back the signed user", async () => {
    const t = await signSession(USER, "s3cret", 1_000);
    expect(await readSession(t, "s3cret", 2_000)).toMatchObject(USER);
  });
  it("is refused with another secret, when edited, or after it expires", async () => {
    const t = await signSession(USER, "s3cret", 1_000);
    expect(await readSession(t, "other", 2_000)).toBeNull();
    const [p, s] = t.split(".");
    const forged = btoa(JSON.stringify({ ...USER, uid: "admin", exp: 9e15 })).replace(/=+$/, "");
    expect(await readSession(`${forged}.${s}`, "s3cret", 2_000)).toBeNull();
    expect(await readSession(`${p}.x${s.slice(1)}`, "s3cret", 2_000)).toBeNull();
    expect(await readSession(t, "s3cret", 1_000 + SESSION_DAYS * 86_400_000 + 1)).toBeNull();
  });
  it("is refused when missing or without a secret", async () => {
    expect(await readSession(null, "s3cret")).toBeNull();
    expect(await readSession("garbage", "s3cret")).toBeNull();
    expect(await readSession(await signSession(USER, "s3cret"), null)).toBeNull();
  });
  it("uses AUTH_SECRET, else one derived from the service key, else none", async () => {
    expect(await sessionSecret({ AUTH_SECRET: "abc" })).toBe("abc");
    const a = await sessionSecret({ SUPABASE_SERVICE_KEY: "key1" });
    expect(a).toBeTruthy();
    expect(await sessionSecret({ SUPABASE_SERVICE_KEY: "key1" })).toBe(a);
    expect(await sessionSecret({ SUPABASE_SERVICE_KEY: "key2" })).not.toBe(a);
    expect(await sessionSecret({})).toBeNull();
  });
});

describe("isPublicPath", () => {
  it("keeps open what businesses, providers and the sign-in need", () => {
    for (const p of ["/login", "/api/auth/login", "/api/webhooks/ongage", "/api/sites/visit", "/api/sites/claim", "/test-form", "/api/test-form", "/form/abc", "/api/form/abc", "/api/health", "/_next/static/x.js", "/logo.png"]) {
      expect(isPublicPath(p), p).toBe(true);
    }
  });
  it("locks the dashboard and its API", () => {
    for (const p of ["/", "/leads", "/leads/abc", "/batches", "/inbox", "/test-list", "/test-form-received", "/api/leads/abc", "/api/test-mode", "/api/outreach-stop", "/api/sites/abc", "/api/health/openai", "/api-docs"]) {
      expect(isPublicPath(p), p).toBe(false);
    }
  });
});

describe("lockOn", () => {
  it("locks only when AUTH_REQUIRED says on", () => {
    expect(lockOn("on")).toBe(true);
    expect(lockOn("1")).toBe(true);
    expect(lockOn(undefined)).toBe(false);
    expect(lockOn("")).toBe(false);
    expect(lockOn("off")).toBe(false);
  });
});

describe("safeNext", () => {
  it("only returns to an address inside the app", () => {
    expect(safeNext("/leads/abc")).toBe("/leads/abc");
    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("/login")).toBe("/");
    expect(safeNext(null)).toBe("/");
  });
});
