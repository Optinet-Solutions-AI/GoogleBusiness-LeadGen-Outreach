/**
 * mailbox-pick.test.ts — the Send email window's From list with paused mailboxes (QA, 27 Nov 2026).
 *
 * Inputs:  mailbox lists
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { startMailbox, usableCount } from "./mailbox-pick";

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
