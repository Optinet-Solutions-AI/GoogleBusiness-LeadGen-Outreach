/**
 * send-simple.test.ts — the lead page "Send email": one plain email, same safety rules as every other send.
 *
 * Inputs:  fake deps (no db, no network)
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it, vi } from "vitest";
import { sendSimpleEmail, followUpPatch, type SimpleLead, type SimpleSendDeps } from "./send-simple";
import { textToHtml } from "./plain-text";

const LEAD: SimpleLead = {
  id: "L1",
  email: "owner@joes.com",
  stage: "scraped",
  inbox_status: "none",
  verification_status: "valid",
  phone: null,
  lifecycle_stage: null,
  address: null,
  country_code: "us",
};
const ACCOUNT = { email: "sam@rateup.com", fromName: "Sam", daily_cap: 50, warmup_started_at: null, warmup_target_cap: null, warmup_ramp_days: null };

function deps(over: Partial<SimpleSendDeps> = {}, lead: Partial<SimpleLead> = {}): SimpleSendDeps {
  return {
    paused: () => false,
    configured: () => true,
    load: async () => ({ ...LEAD, ...lead }),
    suppressed: async () => false,
    verificationOn: () => true,
    verify: vi.fn(async () => ({ status: "valid" })),
    account: async () => ACCOUNT,
    send: vi.fn(async (_a: unknown, to: string, subject: string) => ({ success: true as const, messageId: "m1", to, subject })),
    record: vi.fn(async () => {}),
    scheduleFollowUps: vi.fn(async () => ({ scheduled: true })),
    recipient: async (email: string) => ({ to: email, redirected: false }),
    ...over,
  };
}
const MSG = { subject: "  Hello  ", body: "Hi Joe,\n\nQuick question.\nThanks" };

describe("sendSimpleEmail", () => {
  it("sends the text as written, from the chosen mailbox, and records it", async () => {
    const d = deps();
    const r = await sendSimpleEmail("L1", { ...MSG, senderEmail: "sam@rateup.com" }, d);
    expect(r).toEqual({ sent: true, via: "sam@rateup.com", checked: false, followUps: 0 });
    expect(d.send).toHaveBeenCalledWith(ACCOUNT, "owner@joes.com", "Hello", "<p>Hi Joe,</p>\n<p>Quick question.<br>Thanks</p>");
    expect(d.record).toHaveBeenCalledWith(expect.objectContaining({ id: "L1" }), { via: "sam@rateup.com", messageId: "m1", subject: "Hello", to: "owner@joes.com", body: MSG.body });
  });

  it("checks a never-checked address first and sends when it's good", async () => {
    const d = deps({}, { verification_status: null });
    const r = await sendSimpleEmail("L1", MSG, d);
    expect(d.verify).toHaveBeenCalledOnce();
    expect(r).toMatchObject({ sent: true, checked: true });
  });

  it("refuses a bad or unconfirmed address and sends nothing", async () => {
    const bad = deps({ verify: vi.fn(async () => ({ status: "invalid" })) }, { verification_status: null });
    expect(await sendSimpleEmail("L1", MSG, bad)).toMatchObject({ sent: false, reason: "bad_address", checked: true });
    expect(bad.send).not.toHaveBeenCalled();
    const unsure = deps({ verify: vi.fn(async () => ({ status: "unknown" })) }, { verification_status: "unknown" });
    expect(await sendSimpleEmail("L1", MSG, unsure)).toMatchObject({ sent: false, reason: "unconfirmed" });
    expect(unsure.send).not.toHaveBeenCalled();
  });

  it("never emails an unsubscribed / do-not-contact lead", async () => {
    const d = deps({ suppressed: async () => true });
    expect(await sendSimpleEmail("L1", MSG, d)).toMatchObject({ sent: false, reason: "suppressed" });
    expect(d.send).not.toHaveBeenCalled();
  });

  it("honours the kill switch and a server without Ongage", async () => {
    expect(await sendSimpleEmail("L1", MSG, deps({ paused: () => true }))).toMatchObject({ sent: false, reason: "paused" });
    expect(await sendSimpleEmail("L1", MSG, deps({ configured: () => false }))).toMatchObject({ sent: false, reason: "not_configured" });
  });

  it("needs an email and a mailbox", async () => {
    expect(await sendSimpleEmail("L1", MSG, deps({}, { email: null }))).toMatchObject({ sent: false, reason: "no_email" });
    expect(await sendSimpleEmail("L1", MSG, deps({ account: async () => null }))).toMatchObject({ sent: false, reason: "no_mailbox" });
  });

  it("records which email was used (scoreboard), when the window says", async () => {
    const d = deps();
    const used = { key: "service:seo", label: "SEO (show up higher on Google)", edited: true };
    await sendSimpleEmail("L1", { ...MSG, used }, d);
    expect(d.record).toHaveBeenCalledWith(expect.objectContaining({ id: "L1" }), expect.objectContaining({ used }));
  });

  it("reports a failed send with the provider's reason and records nothing", async () => {
    const d = deps({ send: vi.fn(async () => ({ success: false as const, error: "Ongage said no" })) });
    const r = await sendSimpleEmail("L1", MSG, d);
    expect(r).toMatchObject({ sent: false, reason: "send_failed" });
    expect(r.sent === false && r.message).toContain("Ongage said no");
    expect(d.record).not.toHaveBeenCalled();
  });

  it("works for any lead type: no website or demo needed", async () => {
    const r = await sendSimpleEmail("L1", MSG, deps({}, { stage: "scraped" }));
    expect(r.sent).toBe(true);
  });

  it("sends an address that passed the free checks even when every paid checker is down", async () => {
    const d = deps({ verify: vi.fn(async () => ({ status: "likely", audit: { hunter_result: "http_429", zerobounce_result: "no_credits" } })) }, { verification_status: null });
    const r = await sendSimpleEmail("L1", MSG, d);
    expect(r.sent).toBe(true);
    expect(d.send).toHaveBeenCalled();
  });

  it("holds an address whose domain couldn't be looked up, and says so plainly", async () => {
    const d = deps({ verify: vi.fn(async () => ({ status: "unknown" })) }, { verification_status: null });
    const r = await sendSimpleEmail("L1", MSG, d);
    expect(r).toMatchObject({ sent: false, reason: "unconfirmed" });
    expect(r.sent === false && r.message).toContain("couldn't be checked right now");
    expect(d.send).not.toHaveBeenCalled();
  });

  it("schedules the follow-ups after the first email goes out (blank ones dropped, max 3, own subject or a reply)", async () => {
    const d = deps();
    const r = await sendSimpleEmail(
      "L1",
      {
        ...MSG,
        followUps: [
          { subject: "", body: "First nudge" },
          { subject: "x", body: "  " },
          { subject: "One more idea", body: "Middle" },
          { subject: "", body: "Last note" },
          { subject: "", body: "extra" },
        ],
      },
      d,
    );
    expect(r).toMatchObject({ sent: true, followUps: 3 });
    expect(d.scheduleFollowUps).toHaveBeenCalledWith(expect.objectContaining({ id: "L1" }), {
      via: "sam@rateup.com",
      subject: "Hello",
      followUps: [
        { subject: "Re: Hello", body: "First nudge" },
        { subject: "One more idea", body: "Middle" },
        { subject: "Re: Hello", body: "Last note" },
      ],
    });
  });

  it("never schedules follow-ups when the first email didn't go out", async () => {
    const d = deps({ send: vi.fn(async () => ({ success: false as const, error: "nope" })) });
    await sendSimpleEmail("L1", { ...MSG, followUps: [{ subject: "", body: "First nudge" }] }, d);
    expect(d.scheduleFollowUps).not.toHaveBeenCalled();
  });

  it("still reports the email as sent when the follow-ups couldn't be saved", async () => {
    const d = deps({ scheduleFollowUps: vi.fn(async () => ({ scheduled: false, note: "update 060 missing" })) });
    const r = await sendSimpleEmail("L1", { ...MSG, followUps: [{ subject: "", body: "First nudge" }] }, d);
    expect(r).toEqual({ sent: true, via: "sam@rateup.com", checked: false, followUps: 0, note: "update 060 missing" });
  });
});

describe("Test mode (redirect, 28 Nov 2026)", () => {
  it("no test address on the list: refused before any check or send", async () => {
    const d = deps({ recipient: async () => null });
    const r = await sendSimpleEmail("L1", MSG, d);
    expect(r).toMatchObject({ sent: false, reason: "test_mode" });
    if (!r.sent) expect(r.message).toMatch(/^Test mode is on/);
    expect(d.verify).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
  });

  it("a real lead is sent to the test address, and the record keeps the address and subject actually used", async () => {
    const d = deps({
      recipient: async () => ({ to: "qa@t.com", redirected: true }),
      send: vi.fn(async () => ({ success: true as const, messageId: "m1", to: "qa@t.com", subject: "[TEST → joe@x.com] Hi" })),
    });
    const r = await sendSimpleEmail("L1", MSG, d);
    expect(r).toMatchObject({ sent: true });
    expect(d.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ to: "qa@t.com", subject: "[TEST → joe@x.com] Hi" }));
  });
});

describe("followUpPatch", () => {
  it("hands the follow-ups to the sequence tick as replies, starting after the first email", () => {
    const now = Date.parse("2026-11-13T10:00:00Z");
    const p = followUpPatch(
      {
        via: "sam@rateup.com",
        subject: "A website for Joe's",
        followUps: [
          { subject: "Re: A website for Joe's", body: "Nudge" },
          { subject: "A quick idea", body: "Middle" },
          { subject: "Re: A website for Joe's", body: "Last" },
        ],
      },
      now,
    );
    expect(p).toEqual({
      seq_status: "active",
      seq_step: 1,
      seq_next_step_at: "2026-11-17T10:00:00.000Z",
      seq_sender_email: "sam@rateup.com",
      seq_copy_overrides: {
        "2": { subject: "Re: A website for Joe's", body: "Nudge" },
        "3": { subject: "A quick idea", body: "Middle" },
        "4": { subject: "Re: A website for Joe's", body: "Last" },
      },
      seq_max_step: 4,
    });
  });
});

describe("textToHtml", () => {
  it("escapes what the operator typed", () => {
    expect(textToHtml("<b>5 > 3</b> & more")).toBe("<p>&lt;b&gt;5 &gt; 3&lt;/b&gt; &amp; more</p>");
  });
});

describe("a paused mailbox (small fix, 27 Nov 2026)", () => {
  it("says the mailbox is paused instead of 'no mailbox connected'", async () => {
    const r = await sendSimpleEmail("L1", { ...MSG, senderEmail: "grace@x.com" }, deps({ account: async () => null, senderStatus: async () => "paused" }));
    expect(r).toMatchObject({ sent: false, reason: "mailbox_paused" });
  });
});

describe("mailbox status can't be read (review fix)", () => {
  it("says to try again, not 'no mailbox connected'", async () => {
    const r = await sendSimpleEmail("L1", { ...MSG, senderEmail: "grace@x.com" }, deps({ account: async () => null, senderStatus: async () => "unknown" }));
    expect(r).toMatchObject({ sent: false, reason: "mailbox_unknown" });
  });
});
