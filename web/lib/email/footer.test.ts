/**
 * email/footer.test.ts — the opt-out line and postal address every cold email ends with.
 *
 * Inputs:  sample email HTML
 * Outputs: vitest assertions
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { emailFooter, withFooter } from "./footer";
import { spamCheck } from "./spam-check";

describe("emailFooter", () => {
  it("the opt-out line always; the postal address when set", () => {
    expect(emailFooter("")).toBe('Not interested? Reply "no" and we won\'t email again.');
    expect(emailFooter(" RateUp Digital, 1 Main St, Austin, TX 78701 ")).toBe(
      'RateUp Digital, 1 Main St, Austin, TX 78701. Not interested? Reply "no" and we won\'t email again.',
    );
  });
});

describe("withFooter", () => {
  const html = "<p>Hi there,</p><p>Best regards,<br>Grace</p>";
  it("adds the footer once, small and grey, after the email", () => {
    const out = withFooter(html, { address: "1 Main St, Austin, TX", reply: false });
    expect(out.startsWith(html)).toBe(true);
    expect(out).toContain("1 Main St, Austin, TX. Not interested? Reply &quot;no&quot; and we won&#39;t email again.");
    expect(withFooter(out, { address: "1 Main St, Austin, TX", reply: false })).toBe(out);
  });
  it("an email that already offers the opt-out only gets the address", () => {
    const own = `<p>Not the right person, or not interested? Just reply "no" and I won't email again.</p>`;
    const out = withFooter(own, { address: "1 Main St", reply: false });
    expect(out).toContain("1 Main St.");
    expect(out).not.toContain("Not interested? Reply");
    expect(withFooter(own, { address: "", reply: false })).toBe(own);
  });
  it("an answer to their own reply gets nothing", () => expect(withFooter(html, { address: "1 Main St", reply: true })).toBe(html));
  it("keeps the email out of the spam folder", () => {
    expect(spamCheck("A website for Joe's", withFooter(html, { address: "1 Main St, Austin, TX", reply: false })).level).toBe("low");
  });
});
