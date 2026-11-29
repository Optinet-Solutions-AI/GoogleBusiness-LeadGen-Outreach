/**
 * mailbox-pick.test.ts — the Send email window's From list with paused mailboxes (QA, 27 Nov 2026).
 *
 * Inputs:  mailbox lists
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { assignMailboxes, leastUsed, startMailbox, usableCount, pinnedOrLeastUsed } from "./mailbox-pick";

const grace = { email: "grace@x.com", from_name: "Grace", paused: true };
const ethan = { email: "ethan@x.com", from_name: "Ethan" };
const lily = { email: "lily@x.com", from_name: "Lily", paused: false };

describe("the From list with a paused mailbox", () => {
  it("starts on the preferred mailbox unless it's paused, then on the first one that can send", () => {
    expect(startMailbox([grace, ethan, lily], "lily@x.com")?.email).toBe("lily@x.com");
    expect(startMailbox([grace, ethan, lily], "grace@x.com")?.email).toBe("ethan@x.com");
    expect(startMailbox([grace, ethan, lily], null)?.email).toBe("ethan@x.com");
    expect(startMailbox([grace], null)).toBeNull();
  });
  it("counts only mailboxes that can send ('no mailbox' when all are paused)", () => {
    expect(usableCount([grace, ethan, lily])).toBe(2);
    expect(usableCount([grace])).toBe(0);
  });
});

describe("least-used mailbox first (29 Nov 2026: 'why is it always Grace')", () => {
  const boxes = [{ email: "grace@x.com" }, { email: "ethan@y.com" }, { email: "lily@z.com" }];
  it("the mailbox with the fewest sends in 24 h; ties go to list order", () => {
    expect(leastUsed(boxes, {}).email).toBe("grace@x.com");
    expect(leastUsed(boxes, { "grace@x.com": 3, "ethan@y.com": 1 }).email).toBe("lily@z.com");
  });
  it("a 10-lead job spreads 4/3/3, not 10 on one", () => {
    const picked = assignMailboxes(boxes, {}, 10).map((b) => b.email);
    expect(picked.filter((e) => e === "grace@x.com")).toHaveLength(4);
    expect(picked.filter((e) => e === "ethan@y.com")).toHaveLength(3);
    expect(picked.filter((e) => e === "lily@z.com")).toHaveLength(3);
    expect(assignMailboxes(boxes, { "grace@x.com": 5 }, 3).map((b) => b.email)).toEqual(["ethan@y.com", "lily@z.com", "ethan@y.com"]);
  });
});

describe("the mailbox an edited email was written from (review fix, 30 Nov 2026)", () => {
  const pool = [{ email: "grace@x.com" }, { email: "Ethan@x.com" }, { email: "lily@x.com" }];
  it("is used when it can still send", () => {
    expect(pinnedOrLeastUsed(pool, { "grace@x.com": 0, "ethan@x.com": 9 }, "ethan@x.com").email).toBe("Ethan@x.com");
  });
  it("else the least used one", () => {
    expect(pinnedOrLeastUsed(pool, { "grace@x.com": 3, "ethan@x.com": 1, "lily@x.com": 2 }, "gone@x.com").email).toBe("Ethan@x.com");
    expect(pinnedOrLeastUsed(pool, { "grace@x.com": 3, "ethan@x.com": 1, "lily@x.com": 2 }, null).email).toBe("Ethan@x.com");
  });
});
