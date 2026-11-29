import { describe, expect, it } from "vitest";
import { CLOSED, switchText, addContact, allowEmail, allowPhone, allowUrl, inTestPeriod, isTestSender, isTesterReply, testInbox, testInboxSummary, TEST_INBOX_FULL_TEXT, outsideTestPeriods, dialTarget, parseTestMode, testModeGap, removeContact, testFormUrl, testPeriods, testRecipient, testSubject, testTagAddress, withHistory } from "./test-mode-rules";

const ON = parseTestMode({ on: true, emails: ["QA@Example.com"], phones: ["+1 512 555 0123"], hosts: ["www.rateup-app.test"] });

describe("test mode rules", () => {
  it("lets only the test contacts through while it's on", () => {
    expect(allowEmail(ON, "qa@example.com ")).toBe(true);
    expect(allowEmail(ON, "owner@realplumber.com")).toBe(false);
    expect(allowEmail(ON, null)).toBe(false);
    expect(allowPhone(ON, "(512) 555-0123")).toBe(true);
    expect(allowPhone(ON, "15125550123")).toBe(true);
    expect(allowPhone(ON, "+1 512 555 0199")).toBe(false);
    expect(allowPhone(ON, "")).toBe(false);
    expect(allowUrl(ON, "https://rateup-app.test/test-form")).toBe(true);
    expect(allowUrl(ON, "rateup-app.test/contact")).toBe(true);
    expect(allowUrl(ON, "https://realplumber.com/contact")).toBe(false);
    expect(allowUrl(ON, "https://rateup-app.test.evil.com/x")).toBe(false);
    expect(allowUrl(ON, "not a url")).toBe(false);
  });

  it("lets everything through once switched off", () => {
    const off = parseTestMode({ on: false, emails: [], phones: [], hosts: [] });
    expect(allowEmail(off, "owner@realplumber.com")).toBe(true);
    expect(allowPhone(off, "+1 512 555 0199")).toBe(true);
    expect(allowUrl(off, "https://realplumber.com/contact")).toBe(true);
  });

  it("fails closed: an unreadable setting blocks everything", () => {
    for (const raw of [null, undefined, "on", 42, {}]) {
      const m = parseTestMode(raw);
      expect(m.on, String(raw)).toBe(true);
      expect(allowEmail(m, "qa@example.com")).toBe(false);
    }
    expect(allowPhone(CLOSED, "+15125550123")).toBe(false);
    // Only an explicit false switches it off.
    expect(parseTestMode({ on: "false" }).on).toBe(true);
    expect(parseTestMode({ on: 0 }).on).toBe(true);
  });

  it("ignores junk in the lists", () => {
    const m = parseTestMode({ on: true, emails: ["", 5, "a@b.c"], phones: ["123", "+44 20 7946 0958"], hosts: [null, "X.com"] });
    expect(m).toEqual({ on: true, emails: ["a@b.c"], phones: ["+44 20 7946 0958"], hosts: ["x.com"] });
  });
});


describe("QA edits the test list (26 Nov 2026)", () => {
  const base = parseTestMode({ on: true, emails: ["a@b.co"], phones: [], hosts: ["app.test"] });

  it("adds an email or a phone, cleaned, once", () => {
    const r = addContact(base, "email", "  QA@Example.com ");
    expect(r).toEqual({ ok: true, mode: { ...base, emails: ["a@b.co", "qa@example.com"] } });
    if (r.ok) expect(addContact(r.mode, "email", "qa@example.com")).toMatchObject({ ok: false, message: expect.stringMatching(/already/) });
    expect(addContact(base, "phone", "+1 (512) 555-0123")).toEqual({ ok: true, mode: { ...base, phones: ["+15125550123"] } });
  });

  it("refuses what isn't an email or a full phone number", () => {
    expect(addContact(base, "email", "not an email")).toMatchObject({ ok: false });
    expect(addContact(base, "phone", "555 0123")).toMatchObject({ ok: false, message: expect.stringMatching(/country code/) });
    expect(addContact(base, "phone", "call me")).toMatchObject({ ok: false });
  });

  it("never switches Test mode on or off, and never touches the website list", () => {
    const off = { ...base, on: false };
    const r = addContact(off, "email", "qa@example.com");
    expect(r.ok && r.mode.on).toBe(false);
    const r2 = addContact(base, "email", "qa@example.com");
    expect(r2.ok && r2.mode.on).toBe(true);
    const removed = removeContact(base, "email", "A@B.co");
    expect(removed).toEqual({ ...base, emails: [] });
    expect(removed.hosts).toEqual(["app.test"]);
    expect(removeContact(base, "phone", "+15125550123").on).toBe(true);
  });
});

describe("on / off history (cost per reply leaves test periods out, 27 Nov 2026)", () => {
  const T = (on: boolean, history?: { on: boolean; at: string }[]) => ({ on, emails: [], phones: [], hosts: [], ...(history ? { history } : {}) });

  it("withHistory records only a switch", () => {
    const now = new Date("2026-12-01T10:00:00Z");
    expect(withHistory(T(true), T(true), now).history ?? []).toEqual([]);
    expect(withHistory(T(true), T(false), now).history).toEqual([{ on: false, at: "2026-12-01T10:00:00.000Z" }]);
    const prev = T(false, [{ on: false, at: "2026-12-01T10:00:00.000Z" }]);
    expect(withHistory(prev, T(true), new Date("2026-12-02T00:00:00Z")).history).toEqual([
      { on: false, at: "2026-12-01T10:00:00.000Z" },
      { on: true, at: "2026-12-02T00:00:00.000Z" },
    ]);
  });

  it("an edit of the test list keeps the history it was given", () => {
    const prev = T(true, [{ on: true, at: "2026-12-05T00:00:00.000Z" }]);
    expect(withHistory(prev, { ...T(true), emails: ["qa@x.com"] }, new Date()).history).toEqual(prev.history);
  });

  it("testPeriods: on since 26 Nov with no history; off then on again", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    expect(testPeriods(T(true), now)).toEqual([{ from: "2026-11-26T00:00:00.000Z", to: "2026-12-10T00:00:00.000Z" }]);
    const m = T(true, [{ on: false, at: "2026-12-01T00:00:00.000Z" }, { on: true, at: "2026-12-05T00:00:00.000Z" }]);
    const p = testPeriods(m, now);
    expect(p).toEqual([
      { from: "2026-11-26T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" },
      { from: "2026-12-05T00:00:00.000Z", to: "2026-12-10T00:00:00.000Z" },
    ]);
    expect(inTestPeriod("2026-12-03T00:00:00Z", p)).toBe(false);
    expect(inTestPeriod("2026-12-06T00:00:00Z", p)).toBe(true);
    expect(inTestPeriod("2026-11-20T00:00:00Z", p)).toBe(false);
  });

  it("switched off with no history: one period, 26 Nov until the switch", () => {
    const m = T(false, [{ on: false, at: "2026-12-01T00:00:00.000Z" }]);
    expect(testPeriods(m, new Date("2026-12-10T00:00:00Z"))).toEqual([{ from: "2026-11-26T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" }]);
  });

  it("parseTestMode keeps history and drops junk entries", () => {
    expect(parseTestMode({ on: true, emails: [], phones: [], hosts: [], history: [{ on: false, at: "2026-12-01T00:00:00.000Z" }, { on: "x" }, 5] }).history).toEqual([
      { on: false, at: "2026-12-01T00:00:00.000Z" },
    ]);
    expect(parseTestMode({ on: true, emails: [], phones: [], hosts: [] })).not.toHaveProperty("history");
  });
});

describe("redirect rules (28 Nov 2026)", () => {
  const on = (emails: string[], phones: string[] = []) => parseTestMode({ on: true, emails, phones, hosts: [] });
  const off = parseTestMode({ on: false, emails: ["a@t.com"], phones: [], hosts: [] });

  it("a real address goes to a test address, always the same one", () => {
    const m = on(["a@t.com", "b@t.com"]);
    const r = testRecipient(m, "email", "info@joes.com");
    expect(r?.redirected).toBe(true);
    expect(["a@t.com", "b@t.com"]).toContain(r?.to);
    expect(testRecipient(m, "email", "INFO@joes.com ")).toEqual(r);
    for (const x of ["x@y.com", "z@w.org", "q@r.net"]) expect(["a@t.com", "b@t.com"]).toContain(testRecipient(m, "email", x)?.to);
  });

  it("a test address stays as it is; no test address or no address → nothing; off → unchanged", () => {
    expect(testRecipient(on(["a@t.com"]), "email", "A@T.com")).toEqual({ to: "A@T.com", redirected: false });
    expect(testRecipient(on([]), "email", "info@joes.com")).toBeNull();
    expect(testRecipient(off, "email", "info@joes.com")).toEqual({ to: "info@joes.com", redirected: false });
    expect(testRecipient(on(["a@t.com"]), "email", null)).toBeNull();
    expect(testRecipient(off, "email", null)).toBeNull();
  });

  it("phones the same way, matched by their last 10 digits", () => {
    const m = on([], ["+15125550100"]);
    expect(testRecipient(m, "phone", "(212) 555-0199")).toEqual({ to: "+15125550100", redirected: true });
    expect(testRecipient(m, "phone", "512-555-0100")).toEqual({ to: "512-555-0100", redirected: false });
    expect(testRecipient(on(["a@t.com"]), "phone", "(212) 555-0199")).toBeNull();
  });

  it("the subject tag says who it was for, and can be read back from a reply", () => {
    expect(testSubject("Your website", "info@joes.com")).toBe("[TEST → info@joes.com] Your website");
    expect(testTagAddress("Re: RE: [TEST → Info@Joes.com] Your website")).toBe("info@joes.com");
    expect(testTagAddress("Re: Your website")).toBeNull();
    expect(testTagAddress(null)).toBeNull();
  });

  it("a tester is a sender on the test list who isn't the lead's own email (even after Test mode is off)", () => {
    const m = on(["a@t.com"]);
    expect(isTestSender(m, "a@t.com", "info@joes.com")).toBe(true);
    expect(isTestSender(m, "a@t.com", "A@t.com")).toBe(false);
    expect(isTestSender(m, "x@y.com", "z@y.com")).toBe(false);
    expect(isTestSender(off, "a@t.com", "info@joes.com")).toBe(true);
  });

  it("the test contact page needs the app's real address", () => {
    expect(testFormUrl("https://app.example.com/")).toBe("https://app.example.com/test-form");
    expect(testFormUrl("http://localhost:3000")).toBeNull();
    expect(testFormUrl("http://127.0.0.1:3000")).toBeNull();
    expect(testFormUrl("")).toBeNull();
    expect(testFormUrl(null)).toBeNull();
  });
});

describe("testModeGap (Brain Approve in Test mode, 28 Nov 2026)", () => {
  const m = (emails: string[], phones: string[]) => parseTestMode({ on: true, emails, phones, hosts: [] });
  it("says what's missing from the test list for the ticked channels", () => {
    expect(testModeGap(m([], ["+15125550100"]), ["email"])).toBe("Test mode is on and the Test list has no test email, so nothing would be sent. Add one on the Test list page.");
    expect(testModeGap(m(["a@t.com"], []), ["email", "call"])).toBe("Test mode is on and the Test list has no test phone, so no call would be made. Add one on the Test list page.");
    expect(testModeGap(m(["a@t.com"], []), ["email", "form"])).toBeNull();
    expect(testModeGap(parseTestMode({ on: false, emails: [], phones: [], hosts: [] }), ["email", "call"])).toBeNull();
  });
});

describe("outsideTestPeriods (Results leave Test mode sends out, 28 Nov 2026)", () => {
  it("keeps only what happened while Test mode was off", () => {
    const periods = [{ from: "2026-11-26T00:00:00Z", to: "2026-11-30T00:00:00Z" }];
    const rows = [{ at: "2026-11-20T10:00:00Z" }, { at: "2026-11-28T10:00:00Z" }, { at: "2026-12-01T10:00:00Z" }];
    expect(outsideTestPeriods(rows, periods)).toEqual([{ at: "2026-11-20T10:00:00Z" }, { at: "2026-12-01T10:00:00Z" }]);
    expect(outsideTestPeriods(rows, [])).toEqual(rows);
  });
});

describe("review fixes (28 Nov 2026)", () => {
  const m = (emails: string[], phones: string[] = []) => parseTestMode({ on: true, emails, phones, hosts: [] });
  it("isTesterReply: a tester even after leaving the list or a failed settings read (tag, or we emailed that address for this lead)", () => {
    const base = { from: "qa@t.com", subject: "Re: Hi", leadEmail: "info@joes.com", sentTo: [] as string[] };
    expect(isTesterReply(m(["qa@t.com"]), base)).toBe(true);
    expect(isTesterReply(m([]), { ...base, subject: "Re: [TEST → info@joes.com] Hi" })).toBe(true);
    expect(isTesterReply(m([]), { ...base, sentTo: ["qa@t.com"] })).toBe(true);
    expect(isTesterReply(m([]), base)).toBe(false);
    expect(isTesterReply(m(["qa@t.com"]), { ...base, from: "info@joes.com", subject: "Re: [TEST → info@joes.com] Hi", sentTo: ["info@joes.com"] })).toBe(false);
  });
  it("dialTarget: the number actually dialled and whether it's a test call", () => {
    expect(dialTarget(m([], ["+15125550100"]), null, "+12125550199")).toEqual({ phone: "+15125550100", isTest: true });
    expect(dialTarget(m([], ["+15125550100"]), "+15125550100", "+12125550199")).toEqual({ phone: "+15125550100", isTest: true });
    expect(dialTarget(parseTestMode({ on: false, emails: [], phones: [], hosts: [] }), null, "+12125550199")).toEqual({ phone: "+12125550199", isTest: false });
    expect(dialTarget(m([], []), null, "+12125550199")).toBeNull();
  });
  it("testModeGap: contact forms need the app's address in Test mode", () => {
    expect(testModeGap(m(["a@t.com"]), ["email", "form"], { formsReady: false })).toBe("Test mode is on but the app's address isn't set (PUBLIC_BASE_URL), so contact forms can't go to the test page. Untick contact forms, or set it first.");
    expect(testModeGap(m(["a@t.com"]), ["email", "form"], { formsReady: true })).toBeNull();
  });
});

describe("testInbox: a daily cap per test inbox (Meny 27 Nov 2026: don't flood one inbox)", () => {
  const m = parseTestMode({ on: true, emails: ["a@t.com", "b@t.com"], phones: [], hosts: [] });
  const usual = testRecipient(m, "email", "info@joes.com")!.to;
  const other = usual === "a@t.com" ? "b@t.com" : "a@t.com";
  it("the usual test inbox while it's under the cap; the other one when it's full; 'full' when both are", () => {
    expect(testInbox(m, "info@joes.com", {}, 5)).toEqual({ to: usual, redirected: true });
    expect(testInbox(m, "info@joes.com", { [usual]: 5 }, 5)).toEqual({ to: other, redirected: true });
    expect(testInbox(m, "info@joes.com", { [usual]: 5, [other]: 7 }, 5)).toBe("full");
  });
  it("a lead whose own address is a test address is never capped; no test address → null", () => {
    expect(testInbox(m, "a@t.com", { "a@t.com": 99 }, 5)).toEqual({ to: "a@t.com", redirected: false });
    expect(testInbox(parseTestMode({ on: true, emails: [], phones: [], hosts: [] }), "info@joes.com", {}, 5)).toBeNull();
  });
  it("the hand-send refusal", () => {
    expect(TEST_INBOX_FULL_TEXT("a@t.com", 5)).toBe("Test mode: a@t.com already got 5 test emails today, so this one wasn't sent. Try tomorrow, or add another test address.");
  });
});

describe("testInboxSummary (which test inbox the emails go to, 29 Nov 2026)", () => {
  it("groups the redirected leads by test address; test-list leads and no-email leads are left out", () => {
    const m = parseTestMode({ on: true, emails: ["a@t.com", "b@t.com"], phones: [], hosts: [] });
    const real = ["x1@biz.com", "x2@biz.com", "x3@biz.com", "x4@biz.com"];
    const out = testInboxSummary(m, [...real, "a@t.com", null]);
    expect(out.reduce((n, r) => n + r.count, 0)).toBe(4);
    for (const r of out) expect(["a@t.com", "b@t.com"]).toContain(r.address);
    expect(testInboxSummary(parseTestMode({ on: false, emails: ["a@t.com"], phones: [], hosts: [] }), real)).toEqual([]);
  });
});

describe("the Test mode switch's warning (30 Nov 2026)", () => {
  it("going live says real businesses get it", () => {
    const t = switchText(false);
    expect(t.title).toBe("Go live?");
    expect(t.body).toContain("real businesses");
    expect(t.body).toContain("up to a minute");
    expect(t.confirm).toBe("Proceed");
  });
  it("going back to Test mode says everything goes to the test list", () => {
    const t = switchText(true);
    expect(t.title).toBe("Back to Test mode?");
    expect(t.body).toContain("test list");
    expect(t.body).toContain("up to a minute");
  });
});
