import { describe, expect, it, vi } from "vitest";
import { handleSiteCall, type SiteEventDeps } from "./events";
import { sampleToken } from "./token";

const LEAD = "6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f50";
const SECRET = "s3cret";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const NOW = new Date("2026-12-01T12:00:00Z");

function deps(over: Partial<SiteEventDeps> = {}, lead: Record<string, unknown> = {}): SiteEventDeps {
  return {
    secret: () => SECRET,
    loadLead: vi.fn(async (id: string) => (id === LEAD ? { id, business_name: "Joe's Plumbing", lifecycle_stage: null, ...lead } : null)),
    lastEventAt: vi.fn(async () => null),
    sentToLead: vi.fn(async () => true),
    record: vi.fn(async () => undefined),
    markNeedsReply: vi.fn(async () => undefined),
    testMode: vi.fn(async () => false),
    alert: vi.fn(async () => ({ sent: [] })),
    now: () => NOW,
    ...over,
  };
}
const input = (o: Record<string, unknown> = {}) => ({ lead: LEAD, token: sampleToken(LEAD, SECRET), seconds: 14, scrolled: true, page: "home" as const, ...o });

describe("handleSiteCall: visit", () => {
  it("records the visit and alerts the team", async () => {
    const d = deps();
    expect(await handleSiteCall("visit", input(), UA, d)).toEqual({ status: 200, recorded: true });
    expect(d.record).toHaveBeenCalledWith(LEAD, "sample_viewed", { seconds: 14, scrolled: true, page: "home", agent: "Safari on iPhone", test: false });
    expect(d.alert).toHaveBeenCalledWith(expect.objectContaining({ reason: "sample_viewed", leadId: LEAD, business: "Joe's Plumbing", sourceId: null, test: false }));
    expect(d.markNeedsReply).not.toHaveBeenCalled();
  });
  it("a wrong token (another lead's, or made up) is refused", async () => {
    const d = deps();
    expect(await handleSiteCall("visit", input({ token: sampleToken("someone-else", SECRET) }), UA, d)).toMatchObject({ status: 403 });
    expect(d.loadLead).not.toHaveBeenCalled();
    expect(d.record).not.toHaveBeenCalled();
  });
  it("an unknown lead is a 404", async () => {
    const other = "0b1c2d3e-4f50-4c5e-8f9a-6f1c2a7e3b4d";
    expect(await handleSiteCall("visit", input({ lead: other, token: sampleToken(other, SECRET) }), UA, deps())).toMatchObject({ status: 404 });
  });
  it("within 10 minutes of the last one: nothing recorded, no alert", async () => {
    const d = deps({ lastEventAt: vi.fn(async () => "2026-12-01T11:56:00Z") });
    expect(await handleSiteCall("visit", input(), UA, d)).toEqual({ status: 200, recorded: false, reason: "too_soon" });
    expect(d.record).not.toHaveBeenCalled();
    expect(d.alert).not.toHaveBeenCalled();
  });
  it("an opted-out business is never recorded", async () => {
    const d = deps({}, { lifecycle_stage: "unsubscribed" });
    expect(await handleSiteCall("visit", input(), UA, d)).toEqual({ status: 200, recorded: false, reason: "opted_out" });
    expect(d.alert).not.toHaveBeenCalled();
  });
  it("before we've sent them anything it's one of us (they can't have the link): nothing recorded, no alert", async () => {
    const d = deps({ sentToLead: vi.fn(async () => false) });
    expect(await handleSiteCall("visit", input(), UA, d)).toEqual({ status: 200, recorded: false, reason: "not_sent_yet" });
    expect(await handleSiteCall("claim", input(), UA, d)).toEqual({ status: 200, recorded: false, reason: "not_sent_yet" });
    expect(d.record).not.toHaveBeenCalled();
    expect(d.alert).not.toHaveBeenCalled();
    expect(d.markNeedsReply).not.toHaveBeenCalled();
  });
  it("Test mode on: the alert is marked as a test", async () => {
    const d = deps({ testMode: vi.fn(async () => true) });
    await handleSiteCall("visit", input(), UA, d);
    expect(d.alert).toHaveBeenCalledWith(expect.objectContaining({ test: true }));
  });
});

describe("handleSiteCall: claim", () => {
  it("records the claim, puts the lead in Needs reply and alerts the team", async () => {
    const d = deps();
    expect(await handleSiteCall("claim", input({ seconds: undefined, scrolled: undefined }), UA, d)).toEqual({ status: 200, recorded: true });
    expect(d.record).toHaveBeenCalledWith(LEAD, "sample_claimed", { page: "home", agent: "Safari on iPhone", opted_out: false, test: false });
    expect(d.markNeedsReply).toHaveBeenCalledWith(LEAD);
    expect(d.alert).toHaveBeenCalledWith(expect.objectContaining({ reason: "sample_claimed", summary: `Clicked "Yes, I want it" on their sample site (Safari on iPhone).` }));
  });
  it("an opted-out business that asks is still recorded, with a warning in the alert", async () => {
    const d = deps({}, { lifecycle_stage: "dnc" });
    expect(await handleSiteCall("claim", input(), UA, d)).toEqual({ status: 200, recorded: true });
    expect(d.alert).toHaveBeenCalledWith(expect.objectContaining({ summary: expect.stringContaining("opted out") }));
  });
  it("a double click is recorded once", async () => {
    const d = deps({ lastEventAt: vi.fn(async () => "2026-12-01T11:59:30Z") });
    expect(await handleSiteCall("claim", input(), UA, d)).toMatchObject({ recorded: false, reason: "too_soon" });
    expect(d.markNeedsReply).not.toHaveBeenCalled();
  });
});

describe("Test mode on (review fix, 1 Dec 2026): a tester's click never changes the real lead", () => {
  it("a claim is recorded as a test, the lead's Inbox is untouched, the alert is a test", async () => {
    const d = deps({ testMode: vi.fn(async () => true) });
    await handleSiteCall("claim", input({ seconds: undefined, scrolled: undefined }), UA, d);
    expect(d.record).toHaveBeenCalledWith(LEAD, "sample_claimed_test", expect.objectContaining({ test: true }));
    expect(d.markNeedsReply).not.toHaveBeenCalled();
    expect(d.alert).toHaveBeenCalledWith(expect.objectContaining({ reason: "sample_claimed", test: true }));
  });
  it("a visit is recorded as a test, and its 10-minute limit is the test one", async () => {
    const d = deps({ testMode: vi.fn(async () => true) });
    await handleSiteCall("visit", input(), UA, d);
    expect(d.record).toHaveBeenCalledWith(LEAD, "sample_viewed_test", expect.objectContaining({ test: true }));
    expect(d.lastEventAt).toHaveBeenCalledWith(LEAD, "sample_viewed_test");
  });
});
