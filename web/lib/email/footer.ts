/**
 * email/footer.ts — the line every cold email ends with: our postal address and how to opt out (1 Dec 2026). Pure.
 *
 * Inputs:  the email's HTML; MAIL_POSTAL_ADDRESS (empty until the operator gives it); whether it answers their reply
 * Outputs: emailFooter(address) (the words) · withFooter(html, …) (the HTML with the footer, added once)
 * Used by: lib/services/email-sender.ts sendFromAccount (every email the app sends passes there)
 *
 * Why (competitor review item 0b): a US sales email must carry a physical postal address and a working way to opt out
 * (CAN-SPAM). The opt-out is a reply: the inbox reader and the AI reply handling already stop a lead that says "no" /
 * "remove me". No "unsubscribe" link: that word and a tracking link both hurt delivery. An email that already offers
 * the reply-"no" line only gets the address; an answer to their own reply gets nothing.
 */

const OPT_OUT = `Not interested? Reply "no" and we won't email again.`;
const MARK = "data-rateup-footer";
/** The ready-made closure / exhibitor / reputation emails already end with a reply-"no" line. */
const HAS_OPT_OUT = /reply\s+(&quot;|")no(&quot;|")/i;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function emailFooter(address: string, withOptOut = true): string {
  const a = address.trim().replace(/[.\s]+$/, "");
  return [a ? `${a}.` : "", withOptOut ? OPT_OUT : ""].filter(Boolean).join(" ");
}

export function withFooter(html: string, o: { address: string; reply: boolean }): string {
  if (o.reply || html.includes(MARK)) return html;
  const text = emailFooter(o.address, !HAS_OPT_OUT.test(html));
  if (!text) return html;
  return `${html}\n<p ${MARK} style="margin-top:24px;font-size:12px;color:#8a8f98">${esc(text)}</p>`;
}
