/**
 * compose.test.ts — the email one lead of an Autopilot plan gets: the offer's usual email, a saved template the
 * operator picked, or the operator's own wording.
 */
import { describe, expect, it } from "vitest";
import { composeEmail, type ComposeData } from "./compose";
import type { BatchLead, SavedTpl } from "@/lib/campaigns/batch-email";

const LEAD = {
  id: "ab000000-0000-0000-0000-000000000001",
  business_name: "Joe's Plumbing",
  email: "joe@joesplumbing.com",
  category: "Plumber",
  contact_owner_name: null,
  demo_url: null,
  signal_meta: null,
} as unknown as BatchLead;

const TPL: SavedTpl = {
  id: "11111111-2222-3333-4444-555555555555",
  name: "Short hello",
  version: 3,
  service_key: null,
  subject: "Quick idea for {{business}}",
  body: "Hi, a short note for {{business}}.",
  follow_up_1: "",
  follow_up_2: "",
};

const data = (over: Partial<ComposeData> = {}): ComposeData => ({
  lead: LEAD,
  city: "Austin, TX",
  boxes: [{ email: "grace@rp.rateupdigital.com", from_name: "Grace" }],
  saved: [TPL],
  winners: {},
  ...over,
});

describe("composeEmail", () => {
  it("the offer's usual email, signed by the mailbox it goes from", () => {
    const c = composeEmail(data(), LEAD.id, "ai_receptionist");
    if (!c.ok) throw new Error(c.message);
    expect(c.key).toBe("service:ai_receptionist");
    expect(c.edited).toBe(false);
    expect(c.senderEmail).toBe("grace@rp.rateupdigital.com");
    expect(c.body).toContain("Grace");
  });

  it("a saved template the operator picked for this lead", () => {
    const c = composeEmail(data(), LEAD.id, "ai_receptionist", { key: `saved:${TPL.id}` });
    if (!c.ok) throw new Error(c.message);
    expect(c.subject).toBe("Quick idea for Joe's Plumbing");
    expect(c.label).toBe("Short hello (v3)");
  });

  it("a saved template that was deleted falls back to the offer's usual email", () => {
    const c = composeEmail(data({ saved: [] }), LEAD.id, "ai_receptionist", { key: `saved:${TPL.id}` });
    if (!c.ok) throw new Error(c.message);
    expect(c.key).toBe("service:ai_receptionist");
  });

  it("the operator's own wording wins over the template", () => {
    const c = composeEmail(data(), LEAD.id, "ai_receptionist", { key: `saved:${TPL.id}`, subject: "My subject", body: "My words." });
    if (!c.ok) throw new Error(c.message);
    expect(c).toMatchObject({ subject: "My subject", body: "My words.", edited: true });
  });

  it("the starting email kept after a wording test is used when nothing else was chosen", () => {
    const c = composeEmail(data({ winners: { ai_receptionist: `saved:${TPL.id}` } }), LEAD.id, "ai_receptionist");
    if (!c.ok) throw new Error(c.message);
    expect(c.subject).toBe("Quick idea for Joe's Plumbing");
  });

  it("says plainly when it can't be made", () => {
    expect(composeEmail(data({ lead: null }), LEAD.id, "ai_receptionist")).toEqual({ ok: false, message: "Lead not found." });
    expect(composeEmail(data({ boxes: [] }), LEAD.id, "ai_receptionist")).toEqual({ ok: false, message: "No sending mailbox is connected." });
  });
});

describe("the preview and the send use the same mailbox (review fix, 30 Nov 2026)", () => {
  const two = data({ boxes: [{ email: "grace@rp.rateupdigital.com", from_name: "Grace" }, { email: "ethan@rp.rateupdigital.com", from_name: "Ethan" }] });
  it("a mailbox pinned on the lead's own email is the one used, and signs it", () => {
    // Without a pin this lead's email would come from Ethan (see the next test's fallback).
    expect((composeEmail(two, LEAD.id, "ai_receptionist") as { senderEmail: string }).senderEmail).toBe("ethan@rp.rateupdigital.com");
    const c = composeEmail(two, LEAD.id, "ai_receptionist", { sender: "Grace@rp.rateupdigital.com" });
    if (!c.ok) throw new Error(c.message);
    expect(c.senderEmail).toBe("grace@rp.rateupdigital.com");
    expect(c.body).toContain("Grace");
  });
  it("a pinned mailbox that can no longer send falls back to one that can", () => {
    const c = composeEmail(two, LEAD.id, "ai_receptionist", { sender: "gone@rp.rateupdigital.com" });
    if (!c.ok) throw new Error(c.message);
    expect(["grace@rp.rateupdigital.com", "ethan@rp.rateupdigital.com"]).toContain(c.senderEmail);
  });
});
