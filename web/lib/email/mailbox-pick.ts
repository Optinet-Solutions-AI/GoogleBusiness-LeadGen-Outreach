/**
 * email/mailbox-pick.ts — which mailbox the Send email window starts on, when some are paused (27 Nov 2026). Pure.
 *
 * Inputs:  the From list (GET /api/email-accounts?paused=1: active + paused mailboxes), the lead's preferred sender
 * Outputs: startMailbox (the one to start on, never a paused one) · usableCount (mailboxes that can send)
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
