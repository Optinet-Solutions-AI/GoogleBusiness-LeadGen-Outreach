/**
 * brain/send-now.ts — what "Send now" releases on a running Brain job (29 Nov 2026). Pure.
 *
 * Inputs:  the job's approved plan rows, now, whether Test mode is on
 * Outputs: releasePlan (which leads' first email / contact form / AI call go now) · releasedForm (does a due form skip
 *          the sending window because Send now released it)
 * Used by: lib/brain/send-now-run.ts, lib/brain/runner.ts
 *
 * Operator decisions (29 Nov 2026): Send now ignores the lead's business hours and timezone; it releases the first email
 * and the contact form; the AI call too only in Test mode (it rings a test phone). Every other rule still applies.
 */
import type { Channel } from "./rules";

export interface ReleaseRow {
  lead_id: string;
  channels: Channel[];
  first_touch_at: string | null;
  call_due_at: string | null;
  form_state: string | null;
  call_state: string | null;
  outcome: string | null;
}

export function releasePlan(rows: ReleaseRow[], now: Date, testMode: boolean): { emails: string[]; forms: string[]; calls: string[] } {
  const out = { emails: [] as string[], forms: [] as string[], calls: [] as string[] };
  for (const r of rows) {
    if (r.outcome) continue;
    const waiting = !!r.first_touch_at && Date.parse(r.first_touch_at) > now.getTime();
    if (!waiting) continue;
    if (r.channels.includes("email")) out.emails.push(r.lead_id);
    if (r.channels.includes("form") && r.form_state === "pending") out.forms.push(r.lead_id);
    if (testMode && r.channels.includes("call") && r.call_state === "pending") out.calls.push(r.lead_id);
  }
  return out;
}

/** How long a "Send now" press skips the sending window (review fix, 29 Nov 2026): anything still waiting after it
 *  (a daily limit, a mailbox cap) goes back to the normal window instead of going out at night. */
export const SEND_NOW_GRACE_MS = 60 * 60_000;

/** True while `now` is within the hour after the Send now press at `until`. */
export function skipWindowActive(until: string | null | undefined, now: Date): boolean {
  if (!until) return false;
  const t = Date.parse(until);
  if (!Number.isFinite(t)) return false;
  return now.getTime() >= t && now.getTime() - t <= SEND_NOW_GRACE_MS;
}

export function releasedForm(row: { first_touch_at: string | null }, sendNowAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!row.first_touch_at || !sendNowAt) return false;
  return Date.parse(row.first_touch_at) <= Date.parse(sendNowAt) && skipWindowActive(sendNowAt, now);
}
