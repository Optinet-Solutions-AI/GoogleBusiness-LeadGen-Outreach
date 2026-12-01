/**
 * today/today.ts — the "Needs you" list: everything waiting for a person, on one page, each line opening its action
 * (1 Dec 2026, competitor review item 12). Pure.
 *
 * Inputs:  rows already loaded by lib/today/today-load.ts (businesses that said yes, sample-site opens, interested
 *          calls, contact forms blocked by a CAPTCHA, follow-up dates due, paused mailboxes, Autopilot leads held)
 * Outputs: buildToday(...) → the sections in order of urgency, each with its lines (title, detail, link, button);
 *          empty sections left out; a lead shown once, in its most urgent section
 * Used by: lib/today/today-load.ts → app/(dashboard)/today/page.tsx
 */

export type TodayKind = "said_yes" | "sample_open" | "call_back" | "autopilot_held" | "form_by_hand" | "follow_up" | "mailbox_paused";

export interface TodayItem {
  key: string;
  title: string;
  detail: string;
  href: string;
  action: string;
  at: string | null;
}

export interface TodaySection {
  kind: TodayKind;
  heading: string;
  hint: string;
  items: TodayItem[];
}

export interface TodayInput {
  saidYes: { leadId: string; business: string; reason: string; summary: string | null; since: string }[];
  sampleOpens: { leadId: string; business: string; at: string; seconds: number | null; claimed: boolean }[];
  callBacks: { leadId: string; business: string; at: string | null; quote: string | null }[];
  autopilotHeld: { leadId: string; business: string; jobId: string; batchId: string | null; why: string | null }[];
  formsByHand: { leadId: string; business: string; at: string }[];
  followUps: { leadId: string; business: string; due: string }[];
  mailboxes: { email: string; reason: string }[];
}

/** Sample-site opens older than this drop off the list. */
export const SAMPLE_OPEN_HOURS = 72;

const REASON_WORDS: Record<string, string> = {
  reply_interested: "Replied: interested",
  reply_question: "Replied with a question",
  call_interested: "Interested on the AI call",
  sample_claimed: "Pressed “Yes, I want it” on their sample site",
};

export function ago(iso: string | null, now: Date): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  const m = Math.max(0, Math.round((now.getTime() - t) / 60_000));
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
}

function dueWords(due: string, now: Date): string {
  const d = Date.parse(due);
  if (!Number.isFinite(d)) return "Follow-up due";
  const days = Math.floor((now.getTime() - d) / 86_400_000);
  if (days >= 2) return `Follow-up overdue by ${days} days`;
  if (days >= 1) return "Follow-up overdue since yesterday";
  return "Follow-up due today";
}

const lead = (id: string) => `/leads/${id}`;

/** The list, most urgent first. A lead appears once, in its most urgent section. */
export function buildToday(i: TodayInput, now: Date = new Date()): TodaySection[] {
  const seen = new Set<string>();
  const take = <T extends { leadId: string }>(rows: T[]) =>
    rows.filter((r) => {
      if (seen.has(r.leadId)) return false;
      seen.add(r.leadId);
      return true;
    });
  const cutoff = now.getTime() - SAMPLE_OPEN_HOURS * 3_600_000;

  const sections: TodaySection[] = [
    {
      kind: "said_yes",
      heading: "Said yes: answer them",
      hint: "Oldest first. The drafted answer is waiting in the Inbox.",
      items: take([...i.saidYes].sort((a, b) => a.since.localeCompare(b.since))).map((r) => ({
        key: `yes:${r.leadId}`,
        title: r.business,
        detail: [REASON_WORDS[r.reason] ?? "Said yes", r.summary ? `“${r.summary}”` : "", ago(r.since, now)].filter(Boolean).join(" · "),
        href: r.reason === "call_interested" || r.reason === "sample_claimed" ? lead(r.leadId) : `/inbox/${r.leadId}`,
        action: r.reason === "call_interested" ? "Ring back" : "Answer",
        at: r.since,
      })),
    },
    {
      kind: "sample_open",
      heading: "Looking at their sample site",
      hint: "A real person opened the sample we made for them. Call or email while it's fresh.",
      items: take(
        i.sampleOpens.filter((r) => !r.claimed && Date.parse(r.at) >= cutoff).sort((a, b) => b.at.localeCompare(a.at)),
      ).map((r) => ({
        key: `open:${r.leadId}`,
        title: r.business,
        detail: [`Opened their sample ${ago(r.at, now)}`, r.seconds ? `stayed ${r.seconds < 90 ? `${r.seconds} s` : `${Math.round(r.seconds / 60)} min`}` : ""].filter(Boolean).join(" · "),
        href: lead(r.leadId),
        action: "Call or email",
        at: r.at,
      })),
    },
    {
      kind: "call_back",
      heading: "Interested on an AI call: ring back",
      hint: "The recording and the call-back brief are on the lead page.",
      items: take(i.callBacks).map((r) => ({
        key: `call:${r.leadId}`,
        title: r.business,
        detail: [r.quote ? `“${r.quote}”` : "Ended the AI call interested", ago(r.at, now)].filter(Boolean).join(" · "),
        href: lead(r.leadId),
        action: "Ring back",
        at: r.at,
      })),
    },
    {
      kind: "autopilot_held",
      heading: "Held by Autopilot",
      hint: "Their sample site couldn't be built, so nothing was sent. Try again or send without one.",
      items: take(i.autopilotHeld).map((r) => ({
        key: `held:${r.leadId}`,
        title: r.business,
        detail: r.why ? `Sample site failed: ${r.why}` : "Sample site failed",
        // The mission lives on its batch's page (Batches + Autopilot merged, 1 Dec 2026); /brain?job= redirects there.
        href: r.batchId ? `/batches/${r.batchId}?tab=autopilot` : `/brain?job=${r.jobId}`,
        action: "Open the mission",
        at: null,
      })),
    },
    {
      kind: "form_by_hand",
      heading: "Contact forms to send by hand",
      hint: "Their form has a CAPTCHA, which we never solve. The message is ready to copy.",
      items: take([...i.formsByHand].sort((a, b) => a.at.localeCompare(b.at))).map((r) => ({
        key: `form:${r.leadId}`,
        title: r.business,
        detail: `Blocked ${ago(r.at, now)}`,
        href: lead(r.leadId),
        action: "Send it myself",
        at: r.at,
      })),
    },
    {
      kind: "follow_up",
      heading: "Follow-ups due",
      hint: "Dates set on the CRM board.",
      items: take([...i.followUps].sort((a, b) => a.due.localeCompare(b.due))).map((r) => ({
        key: `fu:${r.leadId}`,
        title: r.business,
        detail: dueWords(r.due, now),
        href: lead(r.leadId),
        action: "Open",
        at: r.due,
      })),
    },
    {
      kind: "mailbox_paused",
      heading: "Mailboxes paused",
      hint: "Their emails wait until you press Resume.",
      items: i.mailboxes.map((m) => ({
        key: `mb:${m.email}`,
        title: m.email,
        detail: m.reason,
        href: "/email-accounts",
        action: "Check and resume",
        at: null,
      })),
    },
  ];
  return sections.filter((s) => s.items.length > 0);
}

/** How many lines in all (the menu badge / page title). */
export function todayCount(s: TodaySection[]): number {
  return s.reduce((n, x) => n + x.items.length, 0);
}
