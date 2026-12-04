/**
 * plain-text.test.ts — the stored text copy of a sent email reads like the email (inbox-1, 3 Dec 2026).
 *
 * Inputs:  sample sent-email HTML with entities (&amp;, &#128071;), tags, a screenshot marker and line breaks
 * Outputs: vitest assertions on sentBodyText
 * Used by: npm test
 */
import { describe, expect, it } from "vitest";
import { sentBodyText } from "./plain-text";

describe("sentBodyText (the copy the Inbox, CRM timeline and reply drafter read)", () => {
  it("decodes entities, removes tags and collapses whitespace", () => {
    const html = `<p>Hi Acme &amp; Sons,</p>
<p>Here's the sample site I put together for Acme &amp; Sons &#128071;</p>
<!--SCREENSHOT-->
<p>Best regards,<br>Sam</p>`;
    expect(sentBodyText(html)).toBe(
      "Hi Acme & Sons, Here's the sample site I put together for Acme & Sons \u{1F447} Best regards, Sam",
    );
  });
});
