/**
 * notifications/notifications.ts — what the bell in the top bar lists, and how many are new (1 Dec 2026, operator: "put
 * it in notification, we have a notification icon like Facebook"). Pure (safe in client components).
 *
 * Inputs:  team alerts (a business said yes / opened or claimed its sample), the emergency stop's history, the
 *          watchdog's findings, paused mailboxes, set-up still missing; for the count: when this browser last looked
 * Outputs: buildNotices → Notice[] (set-up first, then newest first) · unreadCount
 * Used by: lib/notifications/notifications-load.ts (GET /api/notifications), components/NotificationsBell.tsx
 *
 * Nothing is stored for the bell itself: every notice comes from records the app already keeps, so the bell can never
 * disagree with the pages. "Seen" is remembered per browser.
 */
import { alertHeadline } from "@/lib/alerts/rules";
import type { StopEvent } from "@/lib/outreach-stop-rules";

export type NoticeTone = "good" | "urgent" | "warn" | "info";

export interface Notice {
  id: string;
  /** null = a set-up reminder (pinned on top until it is fixed). */
  at: string | null;
  tone: NoticeTone;
  title: string;
  body: string;
  href: string | null;
}

export interface NoticeSources {
  alerts: { id: string; leadId: string; business: string; reason: string; summary: string; at: string; test: boolean }[];
  stops: StopEvent[];
  findings: { at: string; code: string; severity: "stop" | "warn"; title: string; detail: string; leadIds: string[]; stopped: boolean; testMode: boolean }[];
  mailboxes: { email: string; pausedAt: string | null; reason: string | null; by: string | null }[];
  setup: { postalAddressMissing: boolean };
}

const MAX = 40;

export function buildNotices(s: NoticeSources): Notice[] {
  const pinned: Notice[] = [];
  if (s.setup.postalAddressMissing) {
    pinned.push({
      id: "setup:postal-address",
      at: null,
      tone: "warn",
      title: "Our postal address is missing from emails",
      body: "US law (CAN-SPAM) needs a real postal address in every cold email. A PO box or a rented mailbox address counts; a made-up one doesn't. Give it to Claude to set.",
      href: null,
    });
  }

  const timed: Notice[] = [];
  for (const a of s.alerts) {
    const title = alertHeadline(a.reason, a.business);
    if (!title) continue;
    timed.push({
      id: `alert:${a.id}`,
      at: a.at,
      tone: "good",
      title: `${a.test ? "[TEST] " : ""}${title}`,
      body: a.summary,
      href: a.reason.startsWith("reply_") ? `/inbox/${a.leadId}` : `/leads/${a.leadId}`,
    });
  }
  for (const e of s.stops) {
    timed.push(
      e.action === "stop"
        ? {
            id: `stop:${e.at}`,
            at: e.at,
            tone: "urgent",
            title: e.by === "watchdog" ? "The watchdog stopped all outreach" : "All outreach was stopped by hand",
            body: e.reason ?? "No reason was given.",
            href: null,
          }
        : { id: `resume:${e.at}`, at: e.at, tone: "info", title: "Outreach was resumed", body: "Emails, contact forms and AI calls go out again.", href: null },
    );
  }
  for (const f of s.findings) {
    // A finding that stopped outreach is already told by the stop itself, with the same words: show its detail there.
    const held = f.severity === "stop" && !f.stopped;
    timed.push({
      id: `finding:${f.code}:${f.at}:${f.leadIds[0] ?? ""}`,
      at: f.at,
      tone: f.stopped ? "urgent" : "warn",
      title: f.title,
      body: `${f.detail}${held && f.testMode ? " Test mode is on, so nothing was stopped; live, this stops all outreach." : ""}`,
      href: f.leadIds[0] ? `/leads/${f.leadIds[0]}` : null,
    });
  }
  for (const m of s.mailboxes) {
    if (!m.pausedAt) continue;
    timed.push({
      id: `mailbox:${m.email}:${m.pausedAt}`,
      at: m.pausedAt,
      tone: "warn",
      title: `Mailbox ${m.email} was paused${m.by === "auto" ? " automatically" : ""}`,
      body: m.reason ?? "It sends nothing until someone presses Resume on the Email page.",
      href: "/email-accounts",
    });
  }
  timed.sort((a, b) => ((a.at as string) < (b.at as string) ? 1 : -1));
  return [...pinned, ...timed.slice(0, MAX)];
}

/** New since this browser last opened the bell: timed notices after `seenAt`, and set-up reminders not yet seen. */
export function unreadCount(notices: Pick<Notice, "id" | "at">[], seenAt: string | null, seenPinned: string[]): number {
  const seen = seenAt ? Date.parse(seenAt) : 0;
  return notices.filter((n) => (n.at === null ? !seenPinned.includes(n.id) : Date.parse(n.at) > seen)).length;
}
