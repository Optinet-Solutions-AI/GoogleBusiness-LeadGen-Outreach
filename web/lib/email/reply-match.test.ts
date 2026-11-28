/**
 * reply-match.test.ts — a reply lands on the lead we actually emailed, even when its address is on several leads.
 *
 * Inputs:  sample replies + outbound history
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { baseSubject, pickReplyLead, replyCandidates, type OutboundRef } from "./reply-match";

const GRACE = "acc-grace";
const ETHAN = "acc-ethan";
const out = (lead_id: string, subject: string, email_account_id: string, created_at: string): OutboundRef => ({
  lead_id,
  subject,
  email_account_id,
  created_at,
});

describe("baseSubject", () => {
  it("strips any number of reply / forward prefixes and ignores case and spacing", () => {
    expect(baseSubject("Re: RE: Fwd:  Your website,  Zoom Drain")).toBe("your website, zoom drain");
    expect(baseSubject("AW: Missed calls at Acme")).toBe("missed calls at acme");
    expect(baseSubject(null)).toBe("");
  });
});

describe("pickReplyLead", () => {
  // The QA case: one test inbox on several leads (Triton, Zoom Drain, Truist).
  const history = [
    out("triton", "Missed calls at Triton Innovations", GRACE, "2026-11-16T11:11:00Z"),
    out("zoom", "Missed calls at Zoom Drain", GRACE, "2026-11-18T07:53:00Z"),
    out("zoom", "Your website, Zoom Drain", GRACE, "2026-11-18T14:36:00Z"),
    out("truist", "Remaining inventory at Truist Bank", ETHAN, "2026-11-18T14:42:00Z"),
  ];
  const all = ["triton", "zoom", "truist", "never-emailed"];

  it("matches the lead whose email has the same subject", () => {
    expect(pickReplyLead({ subject: "Re: Missed calls at Zoom Drain", accountId: GRACE }, all, history)).toBe("zoom");
    expect(pickReplyLead({ subject: "Re: Remaining inventory at Truist Bank", accountId: ETHAN }, all, history)).toBe("truist");
  });

  it("falls back to the lead most recently emailed from the mailbox the reply came into", () => {
    expect(pickReplyLead({ subject: "Quick question", accountId: ETHAN }, all, history)).toBe("truist");
    expect(pickReplyLead({ subject: "Quick question", accountId: GRACE }, all, history)).toBe("zoom");
  });

  it("then to the most recently emailed lead, then the first candidate", () => {
    expect(pickReplyLead({ subject: "hello", accountId: "acc-lily" }, all, history)).toBe("truist");
    expect(pickReplyLead({ subject: "hello", accountId: GRACE }, ["a", "b"], [])).toBe("a");
  });

  it("a single candidate is used as is; none gives null", () => {
    expect(pickReplyLead({ subject: "x", accountId: GRACE }, ["only"], history)).toBe("only");
    expect(pickReplyLead({ subject: "x", accountId: GRACE }, [], history)).toBeNull();
  });
});

describe("replyCandidates: a reply from a test inbox (Test mode redirect, 28 Nov 2026)", () => {
  const out = (lead_id: string, subject: string): OutboundRef => ({ lead_id, subject, email_account_id: "A1", created_at: "2026-11-28T10:00:00Z" });
  const outboundTo = new Map([["qa@t.com", [out("L1", "[TEST → a@x.com] Hi"), out("L2", "[TEST → b@y.com] Hello"), out("L1", "Re: [TEST → a@x.com] Hi")]]]);

  it("the leads we emailed at the test address are candidates even though none has that email", () => {
    const c = replyCandidates({ from: "QA@t.com", subject: "Re: Hi", leadsByEmail: new Map(), outboundTo });
    expect(c.sort()).toEqual(["L1", "L2"]);
  });

  it("the tag's real address picks the lead first", () => {
    const leadsByEmail = new Map([["a@x.com", ["L1"]], ["b@y.com", ["L2"]]]);
    expect(replyCandidates({ from: "qa@t.com", subject: "Re: [TEST → b@y.com] Hello", leadsByEmail, outboundTo })).toEqual(["L2"]);
  });

  it("an ordinary reply still uses the sender's own leads (and is unchanged for live)", () => {
    const leadsByEmail = new Map([["joe@x.com", ["L9", "L8"]]]);
    expect(replyCandidates({ from: "joe@x.com", subject: "Re: Hi", leadsByEmail, outboundTo: new Map() })).toEqual(["L9", "L8"]);
  });
});
