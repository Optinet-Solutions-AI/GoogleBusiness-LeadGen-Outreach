/**
 * api/running/route.ts — what's running now, for the sidebar's "Running now" panel.
 *
 * Inputs:  none
 * Outputs: { items: RunningItem[] } (batches and Autopilot missions at work, waiting for a person, or just finished;
 *          each with its steps and live line when saved); { items: [] } when the database isn't set up
 * Used by: components/RunningPanel.tsx (polled every few seconds while something runs, slower otherwise)
 *
 * Thin: read only, nothing paid → lib/running/running-load.ts.
 */
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { loadRunning } from "@/lib/running/running-load";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  if (!isDbConfigured()) return ok({ items: [] });
  try {
    return ok({ items: await loadRunning() });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not read what's running", 502);
  }
});
