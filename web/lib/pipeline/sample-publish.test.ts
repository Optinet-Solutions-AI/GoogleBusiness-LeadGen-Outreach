/**
 * sample-publish.test.ts — the bar goes into every page of a built sample, the compare page is added when the lead has
 * one, a handed-over site stays clean, and the compare link is remembered after the deploy.
 *
 * Inputs:  a temporary dist/ folder, a fake lead row (db and Cloudflare are replaced)
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const state = vi.hoisted(() => ({
  lead: {} as Record<string, unknown>,
  mailbox: "grace@rp.rateupdigital.com" as string | null,
  updates: [] as Record<string, unknown>[],
  deployed: [] as string[],
  /** The app's public address the bar calls (pinned here, never read from the machine's .env). */
  base: "https://app.example.com",
}));

vi.mock("../config", async (orig) => {
  const m = (await orig()) as { env: Record<string, unknown> };
  return {
    ...m,
    env: new Proxy(m.env, { get: (target, key) => (key === "PUBLIC_BASE_URL" ? state.base : target[key as string]) }),
  };
});

vi.mock("../db", () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    const self = () => q;
    q.select = self;
    q.eq = self;
    q.order = self;
    q.limit = async () => ({ data: table === "email_accounts" && state.mailbox ? [{ email: state.mailbox }] : [], error: null });
    q.maybeSingle = async () => ({ data: table === "leads" ? state.lead : null, error: null });
    q.update = (patch: Record<string, unknown>) => {
      state.updates.push(patch);
      return { eq: async () => ({ error: null }) };
    };
    return q;
  };
  return { getDb: () => ({ from: chain }) };
});
vi.mock("../services/cloudflare-pages", () => ({
  deploy: vi.fn(async (slug: string) => {
    state.deployed.push(slug);
    return `https://${slug}.pages.dev`;
  }),
}));

import { prepareSampleDist, publishSample } from "./sample-publish";

const REVIEW = {
  verdict: "old_website",
  screenshot_url: "https://x.supabase.co/storage/v1/object/public/lead-screenshots/website-reviews/L1.jpg",
  checks: { final_url: "https://joes.com/", https: false, mobile_meta: true, load_seconds: 2, copyright_year: 2026, has_contact_form: true, has_booking: true, platform: null, title: null },
  checked_at: new Date().toISOString(),
};
let dist: string;

beforeEach(async () => {
  dist = await fs.mkdtemp(path.join(os.tmpdir(), "sample-"));
  await fs.mkdir(path.join(dist, "about"), { recursive: true });
  await fs.writeFile(path.join(dist, "index.html"), "<html><body><h1>Joe's</h1></body></html>");
  await fs.writeFile(path.join(dist, "about", "index.html"), "<html><body>About</body></html>");
  await fs.writeFile(path.join(dist, "style.css"), "body{}");
  state.lead = { id: "6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f50", business_name: "Joe's Plumbing", custom_domain: null, stage: "outreached", seq_sender_email: null, screenshot_url: null, website_review: REVIEW };
  state.mailbox = "grace@rp.rateupdigital.com";
  state.updates = [];
  state.deployed = [];
});
afterEach(async () => {
  await fs.rm(dist, { recursive: true, force: true });
});

const read = (f: string) => fs.readFile(path.join(dist, f), "utf-8");

describe("prepareSampleDist", () => {
  it("no public https address for the app: published without a bar, never one that calls localhost (review fix)", async () => {
    state.base = "http://localhost:3000";
    try {
      expect(await prepareSampleDist(state.lead.id as string, dist, "https://joes-plumbing.pages.dev")).toMatchObject({ bar: false });
      expect(await read("index.html")).not.toContain("This sample was made for");
    } finally {
      state.base = "https://app.example.com";
    }
  });
  it("puts the bar in every page and adds the compare page", async () => {
    expect(await prepareSampleDist(state.lead.id as string, dist, "https://joes-plumbing.pages.dev")).toEqual({ bar: true, compare: true });
    for (const f of ["index.html", path.join("about", "index.html"), "compare.html"]) {
      const html = await read(f);
      expect(html, f).toContain("This sample was made for <b>Joe&#39;s Plumbing</b>");
      expect(html, f).toContain("mailto:grace@rp.rateupdigital.com");
    }
    expect(await read("index.html")).toContain('"page":"home"');
    expect(await read("compare.html")).toContain('"page":"compare"');
    expect(await read("compare.html")).toContain("Browsers mark it as &quot;Not secure&quot;");
    expect(await read("style.css")).toBe("body{}");
  });
  it("the mailbox that emailed them answers, when there is one", async () => {
    state.lead.seq_sender_email = "ethan@rp.optiratessolutions.com";
    await prepareSampleDist(state.lead.id as string, dist, "https://joes-plumbing.pages.dev");
    expect(await read("index.html")).toContain("mailto:ethan@rp.optiratessolutions.com");
  });
  it("no website check: no compare page (and an old one of ours is removed)", async () => {
    state.lead.website_review = null;
    await fs.writeFile(path.join(dist, "compare.html"), '<html><head><meta name="rateup" content="compare"></head><body></body></html>');
    expect(await prepareSampleDist(state.lead.id as string, dist, "https://joes-plumbing.pages.dev")).toEqual({ bar: true, compare: false });
    await expect(fs.access(path.join(dist, "compare.html"))).rejects.toThrow();
  });
  it("a site that is theirs now gets no bar, and an earlier bar is taken out", async () => {
    await prepareSampleDist(state.lead.id as string, dist, "https://joes-plumbing.pages.dev");
    state.lead.custom_domain = "joesplumbing.com";
    expect(await prepareSampleDist(state.lead.id as string, dist, "https://joes-plumbing.pages.dev")).toEqual({ bar: false, compare: false });
    expect(await read("index.html")).toBe("<html><body><h1>Joe's</h1></body></html>");
    await expect(fs.access(path.join(dist, "compare.html"))).rejects.toThrow();
  });
  it("publishing twice never doubles the bar", async () => {
    await prepareSampleDist(state.lead.id as string, dist, "https://joes-plumbing.pages.dev");
    await prepareSampleDist(state.lead.id as string, dist, "https://joes-plumbing.pages.dev");
    expect((await read("index.html")).match(/<!--rateup-sample-bar-->/g)).toHaveLength(1);
  });
});

describe("publishSample", () => {
  it("deploys and remembers the compare page's link on the website check", async () => {
    expect(await publishSample({ leadId: state.lead.id as string, slug: "joes-plumbing", distDir: dist })).toBe("https://joes-plumbing.pages.dev");
    expect(state.deployed).toEqual(["joes-plumbing"]);
    expect(state.updates.at(-1)).toMatchObject({ website_review: { verdict: "old_website", compare_url: "https://joes-plumbing.pages.dev/compare" } });
  });
  it("an Improve rebuild (bar: false) deploys clean and forgets an old compare link", async () => {
    state.lead.website_review = { ...REVIEW, compare_url: "https://joes-plumbing.pages.dev/compare" };
    await publishSample({ leadId: state.lead.id as string, slug: "joes-plumbing", distDir: dist, bar: false });
    expect(await read("index.html")).not.toContain("rateup-sample-bar");
    const saved = state.updates.at(-1)?.website_review as Record<string, unknown>;
    expect(saved.compare_url).toBeUndefined();
    expect(saved.verdict).toBe("old_website");
  });
  it("when the bar can't be added the sample is still deployed as built", async () => {
    state.lead = null as unknown as Record<string, unknown>;
    await publishSample({ leadId: "x", slug: "joes-plumbing", distDir: dist });
    expect(state.deployed).toEqual(["joes-plumbing"]);
    expect(await read("index.html")).not.toContain("rateup-sample-bar");
  });
});
