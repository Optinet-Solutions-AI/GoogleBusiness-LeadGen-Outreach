/**
 * leads/next-step-line.test.ts — the lead page's "Next step" line: copy and button per state.
 *
 * Inputs:  a lead's next-step facts, its reach, the social platform and the offer name
 * Outputs: vitest assertions
 * Used by: vitest
 */
import { describe, expect, it } from "vitest";
import type { NextLead, ReachKey } from "./lead-tags";
import { nextStepLine } from "./next-step-line";

const NOW = new Date("2026-12-04T12:00:00Z");

function lead(over: Partial<NextLead> = {}): NextLead {
  return {
    stage: "scraped",
    lifecycle_stage: null,
    inbox_status: null,
    reply_category: null,
    call_status: null,
    seq_status: null,
    seq_next_step_at: null,
    next_follow_up_at: null,
    emails: 0,
    last_email_at: null,
    form: null,
    ...over,
  };
}

const line = (next: NextLead, reach: ReachKey, offerLabel: string | null = "a new website", socialLabel: string | null = null) =>
  nextStepLine({ next, reach, socialLabel, offerLabel }, NOW);

describe("nextStepLine, not contacted", () => {
  it("email: names the offer and offers Draft email", () => {
    expect(line(lead(), "email")).toEqual({ text: "Not contacted: email them about a new website", action: "draft_email" });
    expect(line(lead(), "email_unchecked").action).toBe("draft_email");
  });
  it("lowercases only a plain first word in the offer name", () => {
    expect(line(lead(), "email", "New website").text).toBe("Not contacted: email them about new website");
    expect(line(lead(), "email", "AI voice agent").text).toBe("Not contacted: email them about AI voice agent");
  });
  it("leaves a first word that is a name alone", () => {
    expect(line(lead(), "email", "Google Maps optimization").text).toBe("Not contacted: email them about Google Maps optimization");
  });
  it("email with no offer", () => {
    expect(line(lead(), "email", null)).toEqual({ text: "Not contacted: email them", action: "draft_email" });
  });
  it("form", () => {
    expect(line(lead(), "form")).toEqual({ text: "Not contacted: send the offer through their contact page", action: null });
  });
  it("phone", () => {
    expect(line(lead(), "phone")).toEqual({ text: "Not contacted: phone only. Call with AI, or run AI Lookup to find an email", action: null });
  });
  it("social", () => {
    expect(line(lead(), "social", null, "Facebook")).toEqual({ text: "Not contacted: message them on Facebook", action: null });
  });
  it("none", () => {
    expect(line(lead(), "none")).toEqual({ text: "Not contacted: no way to reach them yet. Run AI Lookup", action: null });
  });
});

describe("nextStepLine, after contact", () => {
  it("replied points to the Inbox", () => {
    expect(line(lead({ stage: "replied", inbox_status: "needs_reply" }), "email")).toEqual({ text: "Replied: answer them", action: "inbox" });
  });
  it("closed, won and meeting show the label only", () => {
    expect(line(lead({ stage: "closed_won" }), "email")).toEqual({ text: "Won", action: null });
    expect(line(lead({ stage: "closed_lost" }), "email")).toEqual({ text: "Lost", action: null });
    expect(line(lead({ stage: "meeting_booked" }), "email")).toEqual({ text: "Meeting booked", action: null });
  });
  it("contacted, follow-up and due allow Draft email only with an email", () => {
    const sent = lead({ stage: "outreached", emails: 1, last_email_at: "2026-11-28T10:00:00Z" });
    expect(line(sent, "email")).toEqual({ text: "Emailed 28 Nov", action: "draft_email" });
    expect(line(sent, "phone").action).toBeNull();
    const due = lead({ stage: "outreached", seq_status: "active", seq_next_step_at: "2026-12-01T00:00:00Z" });
    expect(line(due, "email_unchecked")).toEqual({ text: "Follow-up due", action: "draft_email" });
    const later = lead({ stage: "outreached", seq_status: "active", seq_next_step_at: "2026-12-10T00:00:00Z" });
    expect(line(later, "email")).toEqual({ text: "Follow-up 10 Dec", action: "draft_email" });
  });
  it("a declined call, a stop and a not interested reply show no button", () => {
    expect(line(lead({ stage: "outreached", call_status: "not_interested" }), "email")).toEqual({ text: "Said no on the call", action: null });
    expect(line(lead({ reply_category: "stop" }), "email")).toEqual({ text: "Opted out", action: null });
    expect(line(lead({ stage: "replied", reply_category: "not_interested" }), "email")).toEqual({ text: "Not interested", action: null });
  });
  it("a message sent by hand reads Contacted, not Not contacted", () => {
    expect(line(lead({ stage: "outreached" }), "social", null, "Facebook")).toEqual({ text: "Contacted", action: null });
  });
  it("a reply waiting on a lead with no email still opens the Inbox", () => {
    expect(line(lead({ stage: "replied", inbox_status: "needs_reply" }), "phone").action).toBe("inbox");
  });
  it("opted out shows no button", () => {
    expect(line(lead({ lifecycle_stage: "unsubscribed" }), "email")).toEqual({ text: "Opted out", action: null });
  });
});
