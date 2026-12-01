/**
 * folders.test.ts — Inbox vs Sent (1 Dec 2026, operator: "if we send emails we get notification in inbox as unread. it
 * should be in a sent folder and not unread. we get notified in replies").
 *
 * Inputs:  thread facts (did they ever write to us, inbox status, stage, read)
 * Outputs: assertions only
 * Used by: vitest
 */
import { describe, expect, it } from "vitest";
import { threadReceived, threadUnread } from "./folders";

describe("threadReceived: did the business ever write to us?", () => {
  it("only our own email or contact form: Sent, not Inbox", () => {
    expect(threadReceived({ hasInbound: false, inboxStatus: "open", stage: "outreached" })).toBe(false);
    expect(threadReceived({ hasInbound: false, inboxStatus: "open", stage: "enriched" })).toBe(false);
  });
  it("a reply from them, a reply waiting on us, or a replied lead: Inbox", () => {
    expect(threadReceived({ hasInbound: true, inboxStatus: "open", stage: "outreached" })).toBe(true);
    expect(threadReceived({ hasInbound: false, inboxStatus: "needs_reply", stage: "outreached" })).toBe(true);
    expect(threadReceived({ hasInbound: false, inboxStatus: "open", stage: "replied" })).toBe(true);
  });
});

describe("threadUnread: only something they sent can be unread", () => {
  it("never for a thread we only sent", () => {
    expect(threadUnread({ readAt: null, received: false })).toBe(false);
  });
  it("a reply not opened yet is unread; opened is read", () => {
    expect(threadUnread({ readAt: null, received: true })).toBe(true);
    expect(threadUnread({ readAt: "2026-12-01T10:00:00Z", received: true })).toBe(false);
  });
});
