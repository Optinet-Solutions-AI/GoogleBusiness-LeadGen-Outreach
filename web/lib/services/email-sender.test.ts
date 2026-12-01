/**
 * email-sender.test.ts — lock the send routing: every mailbox sends through Ongage. Ongage + DB are mocked.
 *
 * Inputs:  mocked ongage and db modules
 * Outputs: vitest assertions
 * Used by: vitest (npm test)
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendEmailOngage: vi.fn(),
  isOngageConfigured: vi.fn(),
  row: null as Record<string, unknown> | null,
  /** When set, each maybeSingle() takes the next row from here (getSenderAccount, then mailboxStatus). */
  rows: null as (Record<string, unknown> | null)[] | null,
  /** Test sends in the last 24 h (the test inbox cap counts these). */
  sent: [] as { to_addr: string }[],
  // Test mode (075): switched off unless a test switches it on.
  testMode: { on: false, emails: [] as string[], phones: [] as string[], hosts: [] as string[] },
}));
vi.mock("@/lib/test-mode", async () => {
  const rules = await vi.importActual<typeof import("@/lib/test-mode-rules")>("@/lib/test-mode-rules");
  return { ...rules, getTestMode: async () => mocks.testMode };
});
// Emergency stop (1 Dec 2026): off unless a test switches it on.
const stop = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/outreach-stop", () => ({
  STOP_TEXT: "All outreach is stopped (emergency stop).",
  outreachStopped: async () => stop.on,
  outreachPaused: async () => stop.on,
}));
vi.mock("./ongage", () => ({ sendEmailOngage: mocks.sendEmailOngage, isOngageConfigured: mocks.isOngageConfigured }));
vi.mock("../db", () => {
  // Chainable query stub: every builder call returns itself; maybeSingle yields the mailbox row.
  const q: Record<string, unknown> = {};
  for (const m of ["from", "select", "eq", "not", "limit", "gte", "in"]) q[m] = () => q;
  q.then = (ok: (r: { data: unknown; error: null }) => unknown) => Promise.resolve({ data: mocks.sent, error: null }).then(ok);
  q.maybeSingle = async () => ({ data: mocks.rows ? (mocks.rows.shift() ?? null) : mocks.row });
  return { getDb: () => q };
});

import { sendFromAccount, sendOutreachEmail } from "./email-sender";

// A mailbox row with no SMTP login: sending needs only the address (Ongage sends it).
const mailbox = {
  email: "lucas@rateupdigital.com",
  from_name: "Lucas RateUp",
  status: "active",
  daily_cap: null,
  warmup_started_at: null,
  warmup_target_cap: null,
  warmup_ramp_days: null,
};

const account = {
  email: mailbox.email,
  fromName: mailbox.from_name,
  daily_cap: null,
  warmup_started_at: null,
  warmup_target_cap: null,
  warmup_ramp_days: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rows = null;
  mocks.sendEmailOngage.mockResolvedValue({ success: true, messageId: "<ongage@x>" });
  mocks.isOngageConfigured.mockReturnValue(true);
});

describe("sendFromAccount", () => {
  it("sends through Ongage under the mailbox's address, with the screenshot as a URL", async () => {
    const res = await sendFromAccount(account, "joe@example.com", "Hi", "<p>x</p>", {
      screenshotPath: "https://cdn.example.com/shot.png",
      inReplyTo: "<a@b>",
    });

    expect(res).toEqual({ success: true, messageId: "<ongage@x>", to: "joe@example.com", subject: "Hi" });
    expect(mocks.sendEmailOngage).toHaveBeenCalledWith(
      "joe@example.com",
      "Hi",
      "<p>x</p>",
      { screenshotUrl: "https://cdn.example.com/shot.png" },
      expect.objectContaining({ email: "lucas@rateupdigital.com", fromName: "Lucas RateUp" }),
    );
  });
});

describe("sendOutreachEmail", () => {
  it("sends a mailbox that has no SMTP login through Ongage", async () => {
    mocks.row = { ...mailbox };

    const res = await sendOutreachEmail({ to: "joe@example.com", subject: "Hi", html: "<p>x</p>" });

    expect(res).toEqual({ sent: true, noop: false, messageId: "<ongage@x>", from: "lucas@rateupdigital.com", to: "joe@example.com", subject: "Hi" });
    expect(mocks.sendEmailOngage).toHaveBeenCalledTimes(1);
  });

  it("holds (never fails) every send while Ongage isn't configured on this server", async () => {
    mocks.row = { ...mailbox };
    mocks.isOngageConfigured.mockReturnValue(false);

    const res = await sendOutreachEmail({ to: "joe@example.com", subject: "Hi", html: "<p>x</p>" });

    expect(res).toEqual({ sent: false, noop: false, messageId: null, reason: "paused" });
    expect(mocks.sendEmailOngage).not.toHaveBeenCalled();
  });
});

describe("Test mode redirects (28 Nov 2026): a real business is never emailed, the test list gets it instead", () => {
  beforeEach(() => {
    mocks.sendEmailOngage.mockReset();
    mocks.sendEmailOngage.mockResolvedValue({ success: true, messageId: "m1" });
    mocks.testMode = { on: true, emails: ["qa@test.example"], phones: [], hosts: [] };
  });

  it("a real address goes to the test address, the subject saying who it was for", async () => {
    const r = await sendFromAccount(account, "owner@realplumber.com", "Hi", "<p>x</p>", {});
    expect(r).toEqual({ success: true, messageId: "m1", to: "qa@test.example", subject: "[TEST → owner@realplumber.com] Hi" });
    // The body ends with the opt-out footer (1 Dec 2026).
    expect(mocks.sendEmailOngage).toHaveBeenCalledWith("qa@test.example", "[TEST → owner@realplumber.com] Hi", expect.stringMatching(/^<p>x<\/p>\n<p data-rateup-footer[^>]*>Not interested\? Reply/), expect.anything(), expect.anything());
  });

  it("an answer to their reply goes without the footer (1 Dec 2026)", async () => {
    await sendFromAccount(account, "QA@test.example", "Re: Hi", "<p>y</p>", { inReplyTo: "<abc@x>" });
    expect(mocks.sendEmailOngage).toHaveBeenLastCalledWith("QA@test.example", "Re: Hi", "<p>y</p>", expect.anything(), expect.anything());
  });

  it("a test address is sent as it is", async () => {
    expect(await sendFromAccount(account, "QA@test.example", "Hi", "<p>x</p>", {})).toEqual({ success: true, messageId: "m1", to: "QA@test.example", subject: "Hi" });
  });

  it("no test address on the list: refused, Ongage never called", async () => {
    mocks.testMode = { on: true, emails: [], phones: [], hosts: [] };
    const r = await sendFromAccount(account, "owner@realplumber.com", "Hi", "<p>x</p>", {});
    expect(r).toEqual({ success: false, error: expect.stringMatching(/^Test mode is on/) });
    expect(mocks.sendEmailOngage).not.toHaveBeenCalled();
  });

  it("review fix: no test address on the list → a sequence email WAITS (held), never failed / stopped", async () => {
    mocks.testMode = { on: true, emails: [], phones: [], hosts: [] };
    mocks.row = mailbox;
    mocks.isOngageConfigured.mockReturnValue(true);
    const r = await sendOutreachEmail({ to: "owner@realplumber.com", subject: "Hi", html: "<p>x</p>" });
    expect(r).toEqual({ sent: false, noop: false, messageId: null, reason: "paused" });
    expect(mocks.sendEmailOngage).not.toHaveBeenCalled();
  });

  it("a sequence email to a real business is sent to the test address (no longer held)", async () => {
    mocks.row = mailbox;
    mocks.isOngageConfigured.mockReturnValue(true);
    const r = await sendOutreachEmail({ to: "owner@realplumber.com", subject: "Hi", html: "<p>x</p>" });
    expect(r).toMatchObject({ sent: true, to: "qa@test.example", subject: "[TEST → owner@realplumber.com] Hi" });
  });
});

describe("a paused mailbox (auto-pause, 27 Nov 2026)", () => {
  beforeEach(() => {
    mocks.testMode = { on: false, emails: [], phones: [], hosts: [] }; // an earlier block leaves Test mode on
  });

  it("a follow-up pinned to a paused mailbox waits (held), never counted as sent", async () => {
    mocks.rows = [null, { status: "paused" }]; // no ACTIVE row with that address; the mailbox exists, paused
    const res = await sendOutreachEmail({ to: "joe@example.com", subject: "s", html: "h", senderEmail: "grace@x.com" });
    expect(res).toEqual({ sent: false, noop: false, messageId: null, reason: "paused", mailboxPaused: true });
    expect(mocks.sendEmailOngage).not.toHaveBeenCalled();
  });

  it("with no mailbox at all it stays the old dev no-op", async () => {
    mocks.rows = [null, null];
    expect(await sendOutreachEmail({ to: "joe@example.com", subject: "s", html: "h", senderEmail: "gone@x.com" })).toMatchObject({ sent: true, noop: true });
  });
});

describe("the test inbox cap (29 Nov 2026)", () => {
  beforeEach(() => {
    mocks.sendEmailOngage.mockReset();
    mocks.sendEmailOngage.mockResolvedValue({ success: true, messageId: "m1" });
    mocks.testMode = { on: true, emails: ["qa@test.example"], phones: [], hosts: [] };
    mocks.sent = Array.from({ length: 5 }, () => ({ to_addr: "qa@test.example" }));
  });

  it("a hand send to a full test inbox is refused, Ongage never called", async () => {
    const r = await sendFromAccount(account, "owner@realplumber.com", "Hi", "<p>x</p>", {});
    expect(r).toEqual({ success: false, error: "Test mode: qa@test.example already got 5 test emails today, so this one wasn't sent. Try tomorrow, or add another test address." });
    expect(mocks.sendEmailOngage).not.toHaveBeenCalled();
  });

  it("an automatic email to a full test inbox waits (held)", async () => {
    mocks.row = mailbox;
    mocks.rows = null;
    mocks.isOngageConfigured.mockReturnValue(true);
    const r = await sendOutreachEmail({ to: "owner@realplumber.com", subject: "Hi", html: "<p>x</p>" });
    expect(r).toEqual({ sent: false, noop: false, messageId: null, reason: "paused" });
    expect(mocks.sendEmailOngage).not.toHaveBeenCalled();
    mocks.sent = [];
  });
});

describe("the emergency stop (1 Dec 2026)", () => {
  it("a hand send is refused with the reason, Ongage never called", async () => {
    stop.on = true;
    const r = await sendFromAccount(account, "owner@joesplumbing.com", "Hi", "<p>Hello</p>", {});
    stop.on = false;
    expect(r).toEqual({ success: false, error: "All outreach is stopped (emergency stop)." });
    expect(mocks.sendEmailOngage).not.toHaveBeenCalled();
  });
  it("an automatic email WAITS (held, never failed), so its sequence carries on after Resume", async () => {
    stop.on = true;
    const r = await sendOutreachEmail({ to: "owner@joesplumbing.com", subject: "Hi", html: "<p>Hello</p>" });
    stop.on = false;
    expect(r).toMatchObject({ sent: false, noop: false, reason: "paused" });
    expect(mocks.sendEmailOngage).not.toHaveBeenCalled();
  });
});
