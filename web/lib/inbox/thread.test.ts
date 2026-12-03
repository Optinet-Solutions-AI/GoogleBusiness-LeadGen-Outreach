/**
 * thread.test.ts — the reading pane's thread: emails + messages sent through the lead's contact form (3 Dec 2026,
 * operator: "Inbox has this lead but upon opening it has no inbox and it's in the Sent category").
 *
 * Inputs:  email_messages-like rows + contact_form_runs-like rows
 * Outputs: assertions only
 * Used by: vitest
 */
import { describe, expect, it } from "vitest";
import { buildThread, FORM_MAYBE_LABEL, FORM_SENT_LABEL, type ThreadEmail, type ThreadFormRun } from "./thread";

function email(over: Partial<ThreadEmail>): ThreadEmail {
  return {
    id: "e1",
    direction: "outbound",
    subject: "Hello",
    body_text: "Hi there",
    to_addr: "owner@example.com",
    from_addr: "sender-a@example.com",
    status: "sent",
    created_at: "2026-12-01T10:00:00.000Z",
    ...over,
  };
}

function run(over: Partial<ThreadFormRun>): ThreadFormRun {
  return {
    id: "r1",
    status: "sent",
    subject: "Bookings for Acme Heating",
    message: "Hi there,\n\nRight now, someone who wants to book…",
    contact_url: "https://example.com/contact",
    sender_email: "sender-b@example.com",
    sent_at: "2026-12-02T15:47:57.859+00:00",
    updated_at: "2026-12-02T15:47:57.859+00:00",
    created_at: "2026-12-02T15:46:51.283+00:00",
    ...over,
  };
}

describe("buildThread: a lead reached only through its contact form", () => {
  it("a sent form run with no emails → one outbound item labelled as a contact-form message", () => {
    const items = buildThread([], [run({})]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "form-r1",
      direction: "outbound",
      channel: "contact_form",
      label: FORM_SENT_LABEL,
      subject: "Bookings for Acme Heating",
      body_text: "Hi there,\n\nRight now, someone who wants to book…",
      from_addr: "sender-b@example.com",
      to_addr: null,
      contact_url: "https://example.com/contact",
      created_at: "2026-12-02T15:47:57.859+00:00",
    });
    expect(FORM_SENT_LABEL).toBe("Sent through their contact form");
  });

  it("is ordered by time with the emails", () => {
    const items = buildThread(
      [email({ id: "e1", created_at: "2026-12-01T10:00:00.000Z" }), email({ id: "e2", direction: "inbound", created_at: "2026-12-03T09:00:00.000Z" })],
      [run({ id: "r1", sent_at: "2026-12-02T15:47:57.859+00:00" })],
    );
    expect(items.map((i) => i.id)).toEqual(["e1", "form-r1", "e2"]);
  });

  it("leaves emails as they were, marked as email", () => {
    const e = email({});
    const [item] = buildThread([e], []);
    expect(item).toEqual({ ...e, channel: "email", label: null, contact_url: null });
  });

  it("a send that may have gone out (unknown) is shown, labelled as not confirmed, at its last update", () => {
    const items = buildThread([], [run({ status: "unknown", sent_at: null, updated_at: "2026-12-02T16:00:00.000Z" })]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ channel: "contact_form", label: FORM_MAYBE_LABEL, created_at: "2026-12-02T16:00:00.000Z" });
  });

  it("only an http(s) page becomes the link (the pane puts it in an href)", () => {
    const [item] = buildThread([], [run({ contact_url: "javascript:alert(1)" })]);
    expect(item).toMatchObject({ channel: "contact_form", contact_url: null });
  });

  it("blocked, no-form, failed, cancelled and unfinished runs sent nothing, so they are not in the thread", () => {
    const statuses = ["blocked", "no_form", "failed", "cancelled", "ready", "looking", "sending"];
    const items = buildThread([], statuses.map((status, i) => run({ id: `r${i}`, status, sent_at: null })));
    expect(items).toEqual([]);
  });
});
