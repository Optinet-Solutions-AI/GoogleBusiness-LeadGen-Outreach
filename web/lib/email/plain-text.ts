/**
 * email/plain-text.ts — plain text ↔ email HTML. Pure (client-safe).
 *
 * Inputs:  plain text the operator typed · the HTML of an email we sent
 * Outputs: textToHtml (escaped HTML: a blank line starts a new paragraph, a single newline becomes <br>) ·
 *          sentBodyText (one line of readable text: the copy stored in email_messages.body_text)
 * Used by: lib/email/send-simple.ts (the send), components/outreach/SimpleEmailModal.tsx (spam check),
 *          lib/pipeline/sequence-scheduler.ts + lib/pipeline/stage-5-email.ts (the stored copy)
 */
import { htmlToText } from "@/lib/clients/crawl/html-to-text";

export function textToHtml(text: string): string {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${p.trim().replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

/** The readable text of an email we sent, for the Inbox / CRM timeline / reply drafter: tags removed, entities
 *  decoded ("&amp;" → "&", "&#128071;" → 👇), one line. */
export function sentBodyText(html: string): string {
  return htmlToText(html).text.replace(/\s+/g, " ").trim();
}
