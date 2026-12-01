/**
 * inbox/folders.ts — which Inbox folder a thread belongs in, and whether it can be unread. Pure (safe in client code).
 *
 * Inputs:  thread facts: did the business ever write to us (an inbound email), the lead's inbox status and stage,
 *          when we last read it
 * Outputs: threadReceived → true = Inbox (they wrote to us), false = Sent (only our emails / contact forms so far) ·
 *          threadUnread → only a thread with something from them can be unread
 * Used by: app/(dashboard)/inbox/page.tsx (builds each thread), components/inbox/InboxClient.tsx (Inbox / Sent)
 *
 * Operator, 1 Dec 2026: "if we send emails we get notification in inbox as unread. it should be in a sent folder and not
 * unread. we get notified in replies". app/api/inbox/unread-count/route.ts counts the same way in SQL.
 */

export function threadReceived(t: { hasInbound: boolean; inboxStatus: string | null; stage: string | null }): boolean {
  return t.hasInbound || t.inboxStatus === "needs_reply" || t.stage === "replied";
}

export function threadUnread(t: { readAt: string | null; received: boolean }): boolean {
  return t.received && !t.readAt;
}
