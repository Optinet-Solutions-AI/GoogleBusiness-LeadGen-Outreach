/**
 * alerts/rules.test.ts — when the team is told a business said yes, and what the message says.
 *
 * Inputs:  sample alerts
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { alertEmail, alertKey, alertTelegram, pickWaiting, replyAlertReason, waitingLine, type TeamAlert } from "./rules";

const A: TeamAlert = {
  reason: "reply_interested",
  leadId: "L1",
  business: "Joe's Plumbing",
  summary: "Wants a price for the new website & asks if hosting is included",
  draft: "Hi Joe,\n\nThanks for getting back to me…",
  link: "https://app.example.com/inbox/L1",
  test: false,
  sourceId: "M1",
};

describe("replyAlertReason", () => {
  it("interested and question replies alert; the rest don't", () => {
    expect(replyAlertReason("interested", {})).toBe("reply_interested");
    expect(replyAlertReason("question", {})).toBe("reply_question");
    for (const c of ["not_now", "wrong_person", "not_interested", "stop", "other"]) expect(replyAlertReason(c, {}), c).toBeNull();
  });
  it("never for a Redraft, an older reply, or a lead that opted out", () => {
    expect(replyAlertReason("interested", { redraft: true })).toBeNull();
    expect(replyAlertReason("interested", { isLatest: false })).toBeNull();
    expect(replyAlertReason("interested", { optedOut: true })).toBeNull();
  });
});

describe("alertKey", () => {
  it("one alert per reply, per call, per lead a day for sample views, once for a claim", () => {
    expect(alertKey(A)).toBe("reply_interested:M1");
    expect(alertKey({ ...A, reason: "call_interested", sourceId: "C9" })).toBe("call_interested:C9");
    expect(alertKey({ ...A, reason: "sample_viewed", sourceId: null }, new Date("2026-12-01T22:00:00Z"))).toBe("sample_viewed:L1:2026-12-01");
    expect(alertKey({ ...A, reason: "sample_claimed", sourceId: null })).toBe("sample_claimed:L1");
  });
});

describe("message text", () => {
  it("Telegram: who, what they said, the link; escaped for HTML", () => {
    const t = alertTelegram(A);
    expect(t).toContain("<b>Joe&#39;s Plumbing</b> replied: interested");
    expect(t).toContain("Wants a price for the new website &amp; asks");
    expect(t).toContain('<a href="https://app.example.com/inbox/L1">');
    expect(t).not.toContain("Thanks for getting back"); // the draft only goes in the email
  });
  it("a test alert says so", () => {
    expect(alertTelegram({ ...A, test: true })).toMatch(/^\[TEST\]/);
    expect(alertEmail({ ...A, test: true }).subject).toMatch(/^\[TEST\]/);
  });
  it("email: subject names the business; the body carries the drafted answer", () => {
    const e = alertEmail(A);
    expect(e.subject).toBe("Joe's Plumbing replied: interested");
    expect(e.html).toContain("Thanks for getting back to me");
    expect(e.html).toContain("https://app.example.com/inbox/L1");
    expect(e.html).not.toContain("<script");
  });
  it("each reason has its own headline", () => {
    expect(alertEmail({ ...A, reason: "reply_question" }).subject).toBe("Joe's Plumbing replied with a question");
    expect(alertEmail({ ...A, reason: "call_interested" }).subject).toBe("Joe's Plumbing is interested (AI call)");
    expect(alertEmail({ ...A, reason: "sample_viewed" }).subject).toBe("Joe's Plumbing is looking at their sample site");
    expect(alertEmail({ ...A, reason: "sample_claimed" }).subject).toBe("Joe's Plumbing wants their sample site");
  });
});

describe("waitingLine", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  it("count and how long the oldest has waited", () => {
    expect(waitingLine(1, "2026-12-01T11:40:00Z", now)).toBe("1 business said yes and is waiting for an answer (20 min)");
    expect(waitingLine(3, "2026-12-01T07:00:00Z", now)).toBe("3 businesses said yes and are waiting for an answer (oldest 5 h)");
    expect(waitingLine(2, "2026-11-29T12:00:00Z", now)).toBe("2 businesses said yes and are waiting for an answer (oldest 2 days)");
    expect(waitingLine(0, null, now)).toBeNull();
  });
});

describe("alertKey in Test mode (review fix, 1 Dec 2026)", () => {
  it("a test alert never uses up the real one", () => {
    expect(alertKey({ ...A, reason: "sample_claimed", sourceId: null, test: true })).toBe("sample_claimed:L1:test");
    expect(alertKey({ ...A, reason: "sample_claimed", sourceId: null, test: false })).toBe("sample_claimed:L1");
  });
});

describe("pickWaiting (review fix, 1 Dec 2026)", () => {
  const al = (leadId: string, at: string, reason = "reply_interested", summary: string | null = null) => ({ leadId, at, reason, summary });
  it("the latest alert per lead, still waiting in the Inbox", () => {
    const w = pickWaiting([al("A", "2026-11-05T10:00:00Z", "reply_question", "old"), al("A", "2026-12-01T09:00:00Z", "reply_interested", "new")], new Set(["A"]), {});
    expect(w).toEqual([{ leadId: "A", since: "2026-12-01T09:00:00Z", reason: "reply_interested", summary: "new" }]);
  });
  it("answered after the alert (our email went out later) = not waiting, even if the Inbox reopened", () => {
    expect(pickWaiting([al("A", "2026-11-05T10:00:00Z")], new Set(["A"]), { A: "2026-11-05T12:00:00Z" })).toEqual([]);
    expect(pickWaiting([al("A", "2026-12-01T10:00:00Z")], new Set(["A"]), { A: "2026-11-30T12:00:00Z" })).toHaveLength(1);
  });
  it("not in Needs reply, or only a sample view = not waiting", () => {
    expect(pickWaiting([al("A", "2026-12-01T10:00:00Z")], new Set(), {})).toEqual([]);
    expect(pickWaiting([al("B", "2026-12-01T10:00:00Z", "sample_viewed")], new Set(["B"]), {})).toEqual([]);
  });
});
