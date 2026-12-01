/**
 * watchdog/rules.test.ts — what the outreach watchdog treats as a mistake worth stopping for, and what only warns.
 *
 * Inputs:  sample activity (emails, events, forms, calls)
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { checkOutreach, leftoverText, newFindings, shouldStop, type WatchInput } from "./rules";

const NOW = new Date("2026-12-01T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

const base = (over: Partial<WatchInput> = {}): WatchInput => ({
  now: NOW,
  messages: [],
  sends: [],
  events: [],
  optOuts: [],
  forms: [],
  calls: [],
  dailyCapTotal: 120,
  maxCallAttempts: 3,
  ...over,
});
const codes = (i: WatchInput) => checkOutreach(i).map((f) => `${f.severity}:${f.code}`);
const sends = (n: number, lead = (i: number) => `L${i}`) => Array.from({ length: n }, (_, i) => ({ leadId: lead(i), at: ago(60 + i) }));

describe("a quiet day", () => {
  it("nothing sent, or normal sending: no findings", () => {
    expect(checkOutreach(base())).toEqual([]);
    expect(checkOutreach(base({ sends: sends(30), messages: [{ id: "M1", leadId: "L1", subject: "Quick question about Joe's Plumbing", body: "Hi there,\n\nI noticed Joe's Plumbing has 52 reviews on Google but no website. Want a free sample?\n\nBest regards,\nGrace" }] }))).toEqual([]);
  });
});

describe("leftover template text", () => {
  it("finds unfilled placeholders and code leftovers; normal writing passes", () => {
    expect(leftoverText("Hi {{first_name}}, about your site")).toBe("{{first_name}}");
    expect(leftoverText("Best regards,\n{sender}")).toBe("{sender}");
    expect(leftoverText("We looked at undefined and liked it")).toBe("undefined");
    expect(leftoverText("Offer: [object Object]")).toBe("[object Object]");
    expect(leftoverText("Hi there, I saw Joe's Plumbing {really} good reviews")).toBe("{really}");
    expect(leftoverText("Hi there, your site took 7 seconds to load. Reply \"no\" and I won't write again.")).toBeNull();
    expect(leftoverText("Prices from $1,200 (setup) + $49/month")).toBeNull();
  });
  it("an email with a placeholder, or almost empty, stops everything", () => {
    const f = checkOutreach(base({ messages: [
      { id: "M1", leadId: "L1", subject: "Hi {{business}}", body: "A proper body with more than enough words in it to count." },
      { id: "M2", leadId: "L2", subject: "Hello", body: "  Hi " },
    ] }));
    expect(f.map((x) => [x.severity, x.code])).toEqual([["stop", "leftover_text"], ["stop", "empty_message"]]);
    expect(f[0].detail).toContain("{{business}}");
    expect(f[0].leadIds).toEqual(["L1"]);
  });
  it("a contact form message is checked the same way", () => {
    expect(codes(base({ forms: [{ leadId: "L1", status: "sent", at: ago(30), message: "Hello {name}, we build websites for businesses like yours in Austin." }] }))).toEqual(["stop:leftover_text"]);
  });
});

describe("the same business contacted twice", () => {
  it("two emails to one lead within 12 hours stops; a follow-up days later is fine", () => {
    expect(codes(base({ sends: [{ leadId: "L1", at: ago(30) }, { leadId: "L1", at: ago(200) }] }))).toEqual(["stop:duplicate_email"]);
    expect(codes(base({ sends: [{ leadId: "L1", at: ago(30) }, { leadId: "L1", at: ago(13 * 60) }] }))).toEqual([]);
  });
  it("two contact forms sent to one lead stops; a failed try then a sent one is fine", () => {
    expect(codes(base({ forms: [{ leadId: "L1", status: "sent", at: ago(30), message: null }, { leadId: "L1", status: "sent", at: ago(90), message: null }] }))).toEqual(["stop:duplicate_form"]);
    expect(codes(base({ forms: [{ leadId: "L1", status: "blocked", at: ago(90), message: null }, { leadId: "L1", status: "sent", at: ago(30), message: null }] }))).toEqual([]);
  });
  it("three calls to one lead in an hour, or more than the retry limit in a day, stops", () => {
    expect(codes(base({ calls: [ago(5), ago(20), ago(50)].map((at) => ({ leadId: "L1", at })) }))).toEqual(["stop:repeat_calls"]);
    expect(codes(base({ calls: [ago(5), ago(200), ago(500), ago(900)].map((at) => ({ leadId: "L1", at })) }))).toEqual(["stop:repeat_calls"]);
    expect(codes(base({ calls: [ago(5), ago(200), ago(500)].map((at) => ({ leadId: "L1", at })) }))).toEqual([]);
  });
});

describe("emailed after opting out", () => {
  it("an email sent after the lead unsubscribed stops; one sent before doesn't", () => {
    expect(codes(base({ sends: [{ leadId: "L1", at: ago(10) }], optOuts: [{ leadId: "L1", at: ago(60) }] }))).toEqual(["stop:sent_after_opt_out"]);
    expect(codes(base({ sends: [{ leadId: "L1", at: ago(60) }], optOuts: [{ leadId: "L1", at: ago(10) }] }))).toEqual([]);
  });
});

describe("deliverability", () => {
  it("a bounce storm stops: 10+ emails, 20%+ bounced, at least 3", () => {
    const b = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: "email_bounced", leadId: `L${i}`, at: ago(30) }));
    expect(codes(base({ sends: sends(10), events: b(3) }))).toEqual(["stop:bounce_storm"]);
    expect(codes(base({ sends: sends(20), events: b(3) }))).toEqual([]);
    expect(codes(base({ sends: sends(8), events: b(3) }))).toEqual([]);
  });
  it("two spam complaints stop; one warns", () => {
    const c = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: "email_complaint", leadId: `L${i}`, at: ago(30) }));
    expect(codes(base({ sends: sends(30), events: c(2) }))).toEqual(["stop:spam_complaints"]);
    expect(codes(base({ sends: sends(30), events: c(1) }))).toEqual(["warn:spam_complaint"]);
  });
  it("sending that keeps failing stops: 5+ failures in the last hour, at least as many as went out", () => {
    const fail = (n: number, min = 20) => Array.from({ length: n }, (_, i) => ({ kind: "email_send_failed", leadId: `L${i}`, at: ago(min) }));
    expect(codes(base({ events: fail(5), sends: [{ leadId: "X", at: ago(15) }] }))).toEqual(["stop:send_failures"]);
    expect(codes(base({ events: fail(5), sends: Array.from({ length: 9 }, (_, i) => ({ leadId: `S${i}`, at: ago(10 + i) })) }))).toEqual([]);
    expect(codes(base({ events: fail(5, 120) }))).toEqual([]);
  });
  it("more emails than all mailboxes may send in a day stops", () => {
    expect(codes(base({ dailyCapTotal: 40, sends: sends(51) }))).toEqual(["stop:too_many_emails"]);
    expect(codes(base({ dailyCapTotal: 40, sends: sends(50) }))).toEqual([]);
    // Tiny caps (a new mailbox): never below 20 emails.
    expect(codes(base({ dailyCapTotal: 10, sends: sends(15) }))).toEqual([]);
  });
});

describe("warnings only", () => {
  it("10%+ unsubscribes over 20+ emails", () => {
    const u = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: "email_unsubscribe", leadId: `L${i}`, at: ago(30) }));
    expect(codes(base({ sends: sends(20), events: u(2) }))).toEqual(["warn:many_unsubscribes"]);
    expect(codes(base({ sends: sends(19), events: u(2) }))).toEqual([]);
  });
  it("half of the contact forms failing or blocked, over 6+ tries", () => {
    const forms = ["sent", "sent", "sent", "blocked", "failed", "unknown"].map((status, i) => ({ leadId: `L${i}`, status, at: ago(30), message: null }));
    expect(codes(base({ forms }))).toEqual(["warn:forms_failing"]);
  });
});

describe("shouldStop / newFindings", () => {
  const stopF = { code: "duplicate_email", severity: "stop" as const, title: "t", detail: "d", leadIds: ["L1"], key: "duplicate_email:L1" };
  const warnF = { code: "spam_complaint", severity: "warn" as const, title: "t", detail: "d", leadIds: [], key: "spam_complaint:2026-12-01" };
  it("a stop finding stops, unless Test mode is on (then it only reports)", () => {
    expect(shouldStop([warnF], { testMode: false })).toBe(false);
    expect(shouldStop([warnF, stopF], { testMode: false })).toBe(true);
    expect(shouldStop([stopF], { testMode: true })).toBe(false);
  });
  it("a finding already reported isn't reported again", () => {
    expect(newFindings([stopF, warnF], ["duplicate_email:L1"])).toEqual([warnF]);
  });
  it("every finding has a stable key (the code plus who it is about, or the day)", () => {
    const f = checkOutreach(base({ sends: [{ leadId: "L2", at: ago(30) }, { leadId: "L2", at: ago(200) }, { leadId: "L1", at: ago(30) }, { leadId: "L1", at: ago(100) }] }));
    expect(f).toHaveLength(1);
    expect(f[0].key).toBe("duplicate_email:L1,L2");
    expect(f[0].title).toBe("2 businesses were emailed twice within 12 hours");
  });
});
