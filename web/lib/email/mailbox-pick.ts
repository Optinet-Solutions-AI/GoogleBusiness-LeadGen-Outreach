/**
 * email/mailbox-pick.ts — which mailbox the Send email window starts on, when some are paused (27 Nov 2026). Pure.
 *
 * Inputs:  the From list (GET /api/email-accounts?paused=1: active + paused mailboxes), the lead's preferred sender
 * Outputs: startMailbox (the one to start on, never a paused one) · usableCount (mailboxes that can send) ·
 *          leastUsed / assignMailboxes (fewest sends in 24 h first, 29 Nov 2026: "why is it always Grace")
 * Used by: components/outreach/useEmailCompose.ts
 *
 * A paused mailbox is listed greyed out with "(paused)" so the operator sees why it can't be picked (QA asked for it
 * instead of it disappearing). Resume is on Email accounts.
 */

export interface PickMailbox {
  email: string;
  from_name: string | null;
  paused?: boolean;
}

export function usableCount(list: PickMailbox[]): number {
  return list.filter((m) => !m.paused).length;
}

export function startMailbox<T extends PickMailbox>(list: T[], preferred: string | null | undefined): T | null {
  const usable = list.filter((m) => !m.paused);
  return (preferred ? usable.find((m) => m.email === preferred) : undefined) ?? usable[0] ?? null;
}

/** The mailbox with the fewest sends in the last 24 hours (`sent` by address); ties go to list order. */
export function leastUsed<T extends { email: string }>(pool: T[], sent: Record<string, number>): T {
  const n = (m: T) => sent[m.email.toLowerCase()] ?? sent[m.email] ?? 0;
  return pool.reduce((best, m) => (n(m) < n(best) ? m : best), pool[0]);
}

/** A mailbox for each of `count` sends, least used first, counting each pick (a 10-lead job spreads 4/3/3). */
export function assignMailboxes<T extends { email: string }>(pool: T[], sent: Record<string, number>, count: number): T[] {
  const tally: Record<string, number> = {};
  for (const m of pool) tally[m.email.toLowerCase()] = sent[m.email.toLowerCase()] ?? sent[m.email] ?? 0;
  const out: T[] = [];
  for (let i = 0; i < count && pool.length; i++) {
    const m = leastUsed(pool, tally);
    out.push(m);
    tally[m.email.toLowerCase()] += 1;
  }
  return out;
}

/**
 * The mailbox an edited email was written from (the Autopilot plan's Email window signed it with that name), when it
 * can still send; else the least used one (review fix, 30 Nov 2026: From Ethan signed "Grace").
 */
export function pinnedOrLeastUsed<T extends { email: string }>(pool: T[], sent: Record<string, number>, pinned: string | null | undefined): T {
  const want = (pinned ?? "").trim().toLowerCase();
  return (want ? pool.find((m) => m.email.toLowerCase() === want) : undefined) ?? leastUsed(pool, sent);
}
