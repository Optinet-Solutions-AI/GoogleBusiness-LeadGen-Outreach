/**
 * api/test-mode/activity/route.ts — GET the "Sent in Test mode" list (29 Nov 2026).
 *
 * Inputs:  —
 * Outputs: { on, sent, upcoming } (lib/test-mode-activity-load.ts); reads only
 * Used by: components/TestListClient.tsx
 */
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { loadTestActivity } from "@/lib/test-mode-activity-load";

export const dynamic = "force-dynamic";

export const GET = withApi(async () => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  return ok(await loadTestActivity());
});
