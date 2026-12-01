import { describe, expect, it } from "vitest";
import { allowedOrigin, claimSummary, isBotAgent, parseSiteCall, shortAgent, siteCallDecision, visitSummary } from "./visit-rules";

const LEAD = "6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f50";
const TOKEN = "0123456789abcdef0123456789abcdef";
const CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const NOW = new Date("2026-12-01T12:00:00Z");

describe("parseSiteCall", () => {
  it("reads the text/plain JSON body", () => {
    expect(parseSiteCall(JSON.stringify({ lead: LEAD, token: TOKEN, seconds: 12, scrolled: false, page: "home" }))).toEqual({
      lead: LEAD,
      token: TOKEN,
      seconds: 12,
      scrolled: false,
      page: "home",
    });
  });
  it("refuses anything else", () => {
    expect(parseSiteCall("")).toBeNull();
    expect(parseSiteCall("not json")).toBeNull();
    expect(parseSiteCall(JSON.stringify({ lead: "x", token: TOKEN }))).toBeNull();
    expect(parseSiteCall(JSON.stringify({ lead: LEAD, token: "short" }))).toBeNull();
    expect(parseSiteCall(JSON.stringify({ lead: LEAD, token: TOKEN, seconds: -1 }))).toBeNull();
    expect(parseSiteCall("x".repeat(3000))).toBeNull();
  });
});

describe("allowedOrigin", () => {
  const APP = "https://app.rateupdigital.com";
  it("samples on pages.dev and our own domains only", () => {
    expect(allowedOrigin("https://joes-plumbing.pages.dev", APP)).toBe("https://joes-plumbing.pages.dev");
    expect(allowedOrigin("https://app.rateupdigital.com", APP)).toBe("https://app.rateupdigital.com");
    expect(allowedOrigin("https://my-app.vercel.app", "https://my-app.vercel.app")).toBe("https://my-app.vercel.app");
    expect(allowedOrigin("http://localhost:3000", APP)).toBe("http://localhost:3000");
    expect(allowedOrigin("https://evil.com", APP)).toBeNull();
    expect(allowedOrigin("https://pages.dev.evil.com", APP)).toBeNull();
    expect(allowedOrigin("http://joes.pages.dev", APP)).toBeNull();
    expect(allowedOrigin(null, APP)).toBeNull();
    expect(allowedOrigin("null", APP)).toBeNull();
  });
});

describe("agents", () => {
  it("spots robots and email scanners", () => {
    expect(isBotAgent("Mozilla/5.0 (compatible; Googlebot/2.1)")).toBe(true);
    expect(isBotAgent("Mozilla/5.0 HeadlessChrome/131.0")).toBe(true);
    expect(isBotAgent("")).toBe(true);
    expect(isBotAgent(CHROME_ANDROID)).toBe(false);
  });
  it("short names", () => {
    expect(shortAgent(CHROME_ANDROID)).toBe("Chrome on Android");
    expect(shortAgent(SAFARI_IPHONE)).toBe("Safari on iPhone");
    expect(shortAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0")).toBe("Edge on Windows");
    expect(shortAgent(null)).toBe("unknown");
  });
});

describe("siteCallDecision", () => {
  const base = { lifecycleStage: null, lastAt: null, userAgent: CHROME_ANDROID, now: NOW };
  it("records a first visit", () => {
    expect(siteCallDecision("visit", base)).toBeNull();
  });
  it("one record per lead per 10 minutes", () => {
    expect(siteCallDecision("visit", { ...base, lastAt: "2026-12-01T11:55:00Z" })).toBe("too_soon");
    expect(siteCallDecision("visit", { ...base, lastAt: "2026-12-01T11:49:00Z" })).toBeNull();
    expect(siteCallDecision("claim", { ...base, lastAt: "2026-12-01T11:59:00Z" })).toBe("too_soon");
  });
  it("an opted-out business's visits are not recorded, but their claim is", () => {
    expect(siteCallDecision("visit", { ...base, lifecycleStage: "unsubscribed" })).toBe("opted_out");
    expect(siteCallDecision("visit", { ...base, lifecycleStage: "dnc" })).toBe("opted_out");
    expect(siteCallDecision("claim", { ...base, lifecycleStage: "dnc" })).toBeNull();
  });
  it("robots are never a visit", () => {
    expect(siteCallDecision("visit", { ...base, userAgent: "curl/8.0" })).toBe("robot");
    // Nothing sent to the business yet: they can't have the link, so it's us (1 Dec 2026).
    expect(siteCallDecision("visit", { ...base, sent: false })).toBe("not_sent_yet");
    expect(siteCallDecision("claim", { ...base, sent: false })).toBe("not_sent_yet");
    expect(siteCallDecision("visit", { ...base, sent: true })).toBeNull();
  });
});

describe("summaries", () => {
  it("say what the sample saw", () => {
    expect(visitSummary({ seconds: 34, scrolled: true, page: "home", agent: "Chrome on Android" })).toBe(
      "Opened their sample site and stayed 34 seconds and scrolled through it (Chrome on Android).",
    );
    expect(visitSummary({ seconds: 0, scrolled: true, page: "compare", agent: "Safari on iPhone" })).toBe(
      "Opened the page comparing their website with our sample and scrolled through it (Safari on iPhone).",
    );
    expect(claimSummary({ optedOut: true, agent: "Safari on Mac" })).toContain("opted out");
    expect(claimSummary({ optedOut: false, agent: "Safari on Mac" })).toBe(`Clicked "Yes, I want it" on their sample site (Safari on Mac).`);
  });
});
