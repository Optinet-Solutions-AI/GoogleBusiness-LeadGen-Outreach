/**
 * api/brain/prices/route.ts — the per-lead prices behind Autopilot's estimate, for the Find leads form (1 Dec 2026).
 *
 * Inputs:  GET ?intent=find_and_work|work_list|work_batch&leads=n
 * Outputs: { prices } (lib/brain/setup.ts SetupPrices) — free, reads settings only
 * Used by: components/NewBatchModal.tsx (Autopilot works them), components/batches/HandOverButton.tsx
 */
import { z } from "zod";
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { setupPrices } from "@/lib/brain/jobs";

const Query = z.object({ intent: z.enum(["find_and_work", "work_list", "work_batch"]), leads: z.coerce.number().int().min(0).max(1000) });

export const GET = withApi(async (req) => {
  const u = new URL(req.url);
  const q = Query.safeParse({ intent: u.searchParams.get("intent"), leads: u.searchParams.get("leads") ?? "0" });
  if (!q.success) return fail(q.error.issues[0]?.message ?? "Invalid query", 400);
  return ok({ prices: setupPrices(q.data.intent, q.data.leads) });
});
