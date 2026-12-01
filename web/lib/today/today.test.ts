/**
 * today/today.test.ts — the "Needs you" list: order, one line per lead, what each line says and opens.
 *
 * Inputs:  sample rows
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { buildToday, todayCount, type TodayInput } from "./today";

const NOW = new Date("2026-12-01T12:00:00Z");
const EMPTY: TodayInput = { saidYes: [], sampleOpens: [], callBacks: [], autopilotHeld: [], formsByHand: [], followUps: [], mailboxes: [] };

describe("buildToday", () => {
  it("nothing waiting = no sections", () => expect(buildToday(EMPTY, NOW)).toEqual([]));

  it("sections in order of urgency; empty ones left out", () => {
    const s = buildToday(
      {
        ...EMPTY,
        mailboxes: [{ email: "grace@rp.example.com", reason: "2 spam complaints" }],
        followUps: [{ leadId: "F", business: "Fred's", due: "2026-12-01T09:00:00Z" }],
        saidYes: [{ leadId: "Y", business: "Yolanda's", reason: "reply_interested", summary: "How much?", since: "2026-12-01T10:00:00Z" }],
      },
      NOW,
    );
    expect(s.map((x) => x.kind)).toEqual(["said_yes", "follow_up", "mailbox_paused"]);
    expect(todayCount(s)).toBe(3);
  });

  it("a business that said yes: what they said, how long ago, and the Inbox thread", () => {
    const [yes] = buildToday({ ...EMPTY, saidYes: [{ leadId: "Y", business: "Yolanda's", reason: "reply_question", summary: "Is hosting included?", since: "2026-12-01T09:00:00Z" }] }, NOW);
    expect(yes.items[0]).toMatchObject({ title: "Yolanda's", href: "/inbox/Y", action: "Answer" });
    expect(yes.items[0].detail).toBe("Replied with a question · “Is hosting included?” · 3 h ago");
  });

  it("an interested call opens the lead page to ring back", () => {
    const [yes] = buildToday({ ...EMPTY, saidYes: [{ leadId: "C", business: "Cal's", reason: "call_interested", summary: null, since: "2026-12-01T11:30:00Z" }] }, NOW);
    expect(yes.items[0]).toMatchObject({ href: "/leads/C", action: "Ring back" });
  });

  it("a lead shows once, in its most urgent section", () => {
    const s = buildToday(
      {
        ...EMPTY,
        saidYes: [{ leadId: "A", business: "Al's", reason: "reply_interested", summary: null, since: "2026-12-01T10:00:00Z" }],
        sampleOpens: [{ leadId: "A", business: "Al's", at: "2026-12-01T11:00:00Z", seconds: 40, claimed: false }],
        callBacks: [{ leadId: "A", business: "Al's", at: null, quote: null }],
      },
      NOW,
    );
    expect(s.map((x) => x.kind)).toEqual(["said_yes"]);
  });

  it("sample-site opens: newest first, only the last 3 days, not once they pressed Yes", () => {
    const s = buildToday(
      {
        ...EMPTY,
        sampleOpens: [
          { leadId: "Old", business: "Old Co", at: "2026-11-27T12:00:00Z", seconds: 30, claimed: false },
          { leadId: "B", business: "Bea's", at: "2026-12-01T08:00:00Z", seconds: 150, claimed: false },
          { leadId: "N", business: "Ned's", at: "2026-12-01T11:50:00Z", seconds: 20, claimed: false },
          { leadId: "K", business: "Kim's", at: "2026-12-01T11:55:00Z", seconds: 20, claimed: true },
        ],
      },
      NOW,
    );
    expect(s[0].items.map((x) => x.title)).toEqual(["Ned's", "Bea's"]);
    expect(s[0].items[1].detail).toBe("Opened their sample 4 h ago · stayed 3 min");
  });

  it("follow-ups: overdue first, in words", () => {
    const [fu] = buildToday(
      {
        ...EMPTY,
        followUps: [
          { leadId: "T", business: "Today Co", due: "2026-12-01T08:00:00Z" },
          { leadId: "O", business: "Overdue Co", due: "2026-11-28T08:00:00Z" },
        ],
      },
      NOW,
    );
    expect(fu.items.map((x) => [x.title, x.detail])).toEqual([
      ["Overdue Co", "Follow-up overdue by 3 days"],
      ["Today Co", "Follow-up due today"],
    ]);
  });

  it("Autopilot holds open the mission", () => {
    const [h] = buildToday({ ...EMPTY, autopilotHeld: [{ leadId: "H", business: "Hal's", jobId: "J1", batchId: "B1", why: "the template failed" }] }, NOW);
    // Autopilot lives on its batch's page since 1 Dec 2026 (Batches + Autopilot merged).
    expect(h.items[0]).toMatchObject({ href: "/batches/B1?tab=autopilot", detail: "Sample site failed: the template failed" });
    const [n] = buildToday({ ...EMPTY, autopilotHeld: [{ leadId: "H", business: "Hal's", jobId: "J1", batchId: null, why: null }] }, NOW);
    expect(n.items[0].href).toBe("/brain?job=J1");
  });
});
