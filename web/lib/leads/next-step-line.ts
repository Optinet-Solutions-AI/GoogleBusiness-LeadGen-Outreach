/**
 * leads/next-step-line.ts — the "Next step" line under the business name on the lead page, and its one button.
 *
 * Inputs:  the lead's next-step facts (lib/leads/lead-tags.ts NextLead), how we can reach it, the social platform of
 *          its page (or null), the offer's plain name (or null)
 * Outputs: nextStepLine → { text, action } (action: Draft email, open the Inbox, or none)
 * Used by: app/(dashboard)/leads/[id]/page.tsx (rendered by components/leads/NextStepLine.tsx)
 *
 * Pure. Draft email is offered only when there is an email address to write to and the lead is still reachable.
 */
import { nextStep, type NextLead, type ReachKey } from "./lead-tags";

export type NextStepAction = "draft_email" | "inbox" | null;

export interface NextStepLineInput {
  next: NextLead;
  reach: ReachKey;
  socialLabel: string | null;
  offerLabel: string | null;
}

/** Pasted mid-sentence: "New website" becomes "new website"; "AI voice agent" and a name like "Google Maps" keep their capitals. */
const NAMES = new Set(["Google", "Facebook", "Instagram", "Booking"]);
function inSentence(label: string): string {
  const first = label.split(/\s/)[0];
  return /^[A-Z][a-z]/.test(label) && !NAMES.has(first) ? label[0].toLowerCase() + label.slice(1) : label;
}

export function nextStepLine(i: NextStepLineInput, now: Date = new Date()): { text: string; action: NextStepAction } {
  const step = nextStep(i.next, now);
  const hasEmail = i.reach === "email" || i.reach === "email_unchecked";

  switch (step.key) {
    case "not_contacted":
      switch (i.reach) {
        case "email":
        case "email_unchecked":
          return { text: i.offerLabel ? `Not contacted: email them about ${inSentence(i.offerLabel)}` : "Not contacted: email them", action: "draft_email" };
        case "form":
          return { text: "Not contacted: send the offer through their contact page", action: null };
        case "phone":
          return { text: "Not contacted: phone only. Call with AI, or run AI Lookup to find an email", action: null };
        case "social":
          return { text: `Not contacted: message them on ${i.socialLabel ?? "their social page"}`, action: null };
        default:
          return { text: "Not contacted: no way to reach them yet. Run AI Lookup", action: null };
      }
    case "replied":
      return { text: step.label, action: "inbox" };
    case "closed":
    case "won":
    case "meeting":
      return { text: step.label, action: null };
    default:
      return { text: step.label, action: hasEmail ? "draft_email" : null };
  }
}
