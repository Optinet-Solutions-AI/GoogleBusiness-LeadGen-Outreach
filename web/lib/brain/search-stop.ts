/**
 * brain/search-stop.ts — the note a mission gets when its search stopped, in plain words (QA AP13, 30 Nov 2026).
 *
 * Inputs:  the batch's status ("failed" | "cancelled" | null = gone) and its last_error
 * Outputs: searchStopReason (a plain reason, or null when we don't know one), searchStoppedNotice (the job's notice)
 * Used by: lib/brain/plan.ts (the hook at the end of a batch run), lib/brain/runner.ts (the repair in the tick)
 *
 * Pure. The raw error stays on the batch row (batches.last_error); a person reads this instead.
 */

const APIFY = "the Google Maps search service (Apify)";

/** A reason a person can act on, for the errors we know; null for anything else. */
export function searchStopReason(lastError: string | null | undefined): string | null {
  const e = lastError ?? "";
  if (/APIFY_TOKEN missing/i.test(e)) return "the Google Maps search key isn't set up";
  if (!/apify/i.test(e)) return null;
  if (/\b401\b|user-or-token-not-found|token is not valid/i.test(e)) return `${APIFY} refused our key, so it needs a new one`;
  if (/\b402\b|usage hard limit|not enough credit|insufficient/i.test(e)) return `${APIFY} is out of credit`;
  return null;
}

/** The notice on a mission whose search didn't produce a plan. Nothing was contacted in any of these cases. */
export function searchStoppedNotice(status: string | null, lastError?: string | null): string {
  const tail = "Nothing was contacted. Give me the mission again";
  if (status === null) return `The search didn't finish (its batch is gone). ${tail}.`;
  if (status === "cancelled") return `The search was cancelled before it finished. ${tail}.`;
  const reason = searchStopReason(lastError);
  return reason ? `The search couldn't run: ${reason}. ${tail} once that's fixed.` : `The search didn't finish. ${tail}.`;
}
