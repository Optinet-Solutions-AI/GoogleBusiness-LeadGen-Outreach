/**
 * test-mode-activity.test.ts — the "Sent in Test mode" list (29 Nov 2026).
 *
 * Inputs:  sample sends
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { activityRows, comingUp } from "./test-mode-activity";
import { parseTestMode } from "./test-mode-rules";

describe("activityRows: what the app really sent in Test mode", () => {
  const rows = activityRows({
    emails: [
      { created_at: "2026-11-29T10:00:00Z", to_addr: "qa@t.com", subject: "[TEST → info@joes.com] Your website", from_addr: "grace@x.com", business: "Joe's" },
      { created_at: "2026-11-29T11:00:00Z", to_addr: "owner@real.com", subject: "Your website", from_addr: "grace@x.com", business: "Real Co" },
    ],
    forms: [
      { created_at: "2026-11-29T12:00:00Z", status: "sent", contact_url: "https://app.example.com/test-form", business: "Joe's" },
      { created_at: "2026-11-29T12:30:00Z", status: "sent", contact_url: "https://joes.com/contact", business: "Joe's" },
    ],
    calls: [
      { created_at: "2026-11-29T13:00:00Z", status: "done", phone: "+15125550100", business: "Joe's", test: true },
      { created_at: "2026-11-29T13:30:00Z", status: "done", phone: "+12125550199", business: "Real Co", test: false },
    ],
    testHost: "app.example.com",
  });
  it("only redirected sends are listed (a live email, a real form page or a real call never appear), newest first", () => {
    expect(rows.map((r) => r.kind)).toEqual(["call", "form", "email"]);
    expect(rows[2]).toMatchObject({ business: "Joe's", realTo: "info@joes.com", testTo: "qa@t.com" });
    expect(rows[1]).toMatchObject({ testTo: "https://app.example.com/test-form", result: "sent" });
    expect(rows[0]).toMatchObject({ testTo: "+15125550100" });
  });
});

describe("comingUp: what goes out next and where", () => {
  it("next 48 hours, soonest first, with the test address / form / phone each goes to", () => {
    const m = parseTestMode({ on: true, emails: ["qa@t.com"], phones: ["+15125550100"], hosts: [] });
    const now = new Date("2026-11-29T10:00:00Z");
    const out = comingUp(m, "https://app.example.com/test-form", {
      emails: [{ business: "Joe's", email: "info@joes.com", at: "2026-11-30T08:20:00Z" }, { business: "Far", email: "x@far.com", at: "2026-12-05T08:00:00Z" }],
      forms: [{ business: "Joe's", at: "2026-11-29T12:00:00Z" }],
      calls: [{ business: "Joe's", phone: "+12125550199", at: "2026-11-30T09:00:00Z" }],
    }, now);
    expect(out).toEqual([
      { at: "2026-11-29T12:00:00Z", kind: "form", business: "Joe's", testTo: "https://app.example.com/test-form" },
      { at: "2026-11-30T08:20:00Z", kind: "email", business: "Joe's", testTo: "qa@t.com" },
      { at: "2026-11-30T09:00:00Z", kind: "call", business: "Joe's", testTo: "+15125550100" },
    ]);
  });
});
