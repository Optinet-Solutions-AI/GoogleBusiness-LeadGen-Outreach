/**
 * notifications/notifications.test.ts — what the bell lists, in what order, and how many are new.
 *
 * Inputs:  sample alerts, stops, findings, mailboxes
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { buildNotices, unreadCount, type NoticeSources } from "./notifications";

const none: NoticeSources = { alerts: [], stops: [], findings: [], mailboxes: [], setup: { postalAddressMissing: false } };

describe("buildNotices", () => {
  it("nothing to tell: empty", () => {
    expect(buildNotices(none)).toEqual([]);
  });

  it("a business that said yes links to where you answer; a test one says [TEST]; unknown reasons are left out", () => {
    const n = buildNotices({
      ...none,
      alerts: [
        { id: "E1", leadId: "L1", business: "Joe's Plumbing", reason: "reply_interested", summary: "Asks for a call on Thursday.", at: "2026-12-01T10:00:00Z", test: false },
        { id: "E2", leadId: "L2", business: "Austin Pipe Pros", reason: "sample_claimed", summary: "Pressed Yes, I want it.", at: "2026-12-01T11:00:00Z", test: true },
        { id: "E3", leadId: "L3", business: "X", reason: "something_else", summary: "", at: "2026-12-01T12:00:00Z", test: false },
      ],
    });
    expect(n.map((x) => [x.title, x.href, x.tone])).toEqual([
      ["[TEST] Austin Pipe Pros wants their sample site", "/leads/L2", "good"],
      ["Joe's Plumbing replied: interested", "/inbox/L1", "good"],
    ]);
    expect(n[1].body).toBe("Asks for a call on Thursday.");
  });

  it("stops and resumes are told, with who and why", () => {
    const n = buildNotices({
      ...none,
      stops: [
        { at: "2026-12-01T12:00:00Z", action: "resume", by: "operator", reason: null },
        { at: "2026-12-01T11:00:00Z", action: "stop", by: "watchdog", reason: "3 of 12 emails bounced" },
        { at: "2026-12-01T09:00:00Z", action: "stop", by: "operator", reason: null },
      ],
    });
    expect(n.map((x) => [x.title, x.body, x.tone])).toEqual([
      ["Outreach was resumed", "Emails, contact forms and AI calls go out again.", "info"],
      ["The watchdog stopped all outreach", "3 of 12 emails bounced", "urgent"],
      ["All outreach was stopped by hand", "No reason was given.", "urgent"],
    ]);
  });

  it("watchdog findings: a warning, one that stopped, and one found in Test mode (said so)", () => {
    const f = (over: Partial<NoticeSources["findings"][number]>) => ({ at: "2026-12-01T10:00:00Z", code: "c", severity: "warn" as const, title: "T", detail: "D.", leadIds: [], stopped: false, testMode: false, ...over });
    const n = buildNotices({
      ...none,
      findings: [
        f({ code: "spam_complaint", title: "1 spam complaint" }),
        f({ code: "duplicate_email", severity: "stop", stopped: true, leadIds: ["L9"], at: "2026-12-01T11:00:00Z", title: "1 business was emailed twice within 12 hours" }),
        f({ code: "leftover_text", severity: "stop", testMode: true, at: "2026-12-01T12:00:00Z", title: "Leftover template text went out in 1 message" }),
      ],
    });
    expect(n.map((x) => [x.title, x.tone, x.href])).toEqual([
      ["Leftover template text went out in 1 message", "warn", null],
      ["1 business was emailed twice within 12 hours", "urgent", "/leads/L9"],
      ["1 spam complaint", "warn", null],
    ]);
    expect(n[0].body).toBe("D. Test mode is on, so nothing was stopped; live, this stops all outreach.");
  });

  it("a paused mailbox links to the Email page; one that isn't paused is left out", () => {
    const n = buildNotices({ ...none, mailboxes: [{ email: "grace@rp.rateupdigital.com", pausedAt: "2026-12-01T08:00:00Z", reason: "2 spam complaints in 7 days", by: "auto" }, { email: "lily@x.net", pausedAt: null, reason: null, by: null }] });
    expect(n).toEqual([{ id: "mailbox:grace@rp.rateupdigital.com:2026-12-01T08:00:00Z", at: "2026-12-01T08:00:00Z", tone: "warn", title: "Mailbox grace@rp.rateupdigital.com was paused automatically", body: "2 spam complaints in 7 days", href: "/email-accounts" }]);
  });

  it("set-up still missing is pinned on top; the list holds the newest 40", () => {
    const alerts = Array.from({ length: 60 }, (_, i) => ({ id: `E${i}`, leadId: "L", business: "B", reason: "sample_viewed", summary: "", at: new Date(Date.parse("2026-12-01T00:00:00Z") + i * 60_000).toISOString(), test: false }));
    const n = buildNotices({ ...none, alerts, setup: { postalAddressMissing: true } });
    expect(n).toHaveLength(41);
    expect(n[0]).toMatchObject({ id: "setup:postal-address", at: null, tone: "warn" });
    expect(n[1].id).toBe("alert:E59");
  });
});

describe("unreadCount", () => {
  const list = [
    { id: "setup:postal-address", at: null },
    { id: "a", at: "2026-12-01T12:00:00Z" },
    { id: "b", at: "2026-12-01T10:00:00Z" },
  ];
  it("never opened: everything is new", () => {
    expect(unreadCount(list, null, [])).toBe(3);
  });
  it("counts what came after the last look, and set-up reminders not yet seen", () => {
    expect(unreadCount(list, "2026-12-01T11:00:00Z", [])).toBe(2);
    expect(unreadCount(list, "2026-12-01T11:00:00Z", ["setup:postal-address"])).toBe(1);
    expect(unreadCount(list, "2026-12-01T13:00:00Z", ["setup:postal-address"])).toBe(0);
  });
});
