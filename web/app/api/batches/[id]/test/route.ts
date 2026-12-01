/**
 * api/batches/[id]/test/route.ts — switch a batch's "Test" label (its leads follow).
 *
 * Inputs:  POST { is_test: boolean }
 * Outputs: ok({ is_test }); 400 on a bad body; 404 unknown batch; 503 + plain reason until migration 085 is run
 * Used by: components/batches/TestBatchToggle.tsx (the batch page)
 *
 * Thin: zod → lib/test-data.ts. A test batch stays in the lists with its label and is left out of every number.
 */
import { z } from "zod";
import { withApi } from "@/lib/api-wrap";
import { isDbConfigured } from "@/lib/safe-db";
import { fail, ok } from "@/lib/response";
import { setBatchTest } from "@/lib/test-data";

const Body = z.object({ is_test: z.boolean() });

export const dynamic = "force-dynamic";

export const POST = withApi(async (req, { params }) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Send { is_test: true } or { is_test: false }.", 400);
  const r = await setBatchTest(params.id, parsed.data.is_test);
  if (!r.ok) return fail(r.message, r.status);
  return ok({ is_test: r.is_test });
});
