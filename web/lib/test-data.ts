/**
 * test-data.ts — the "Test" label on batches and leads (migration 085, 1 Dec 2026): is it there yet, leave test rows
 * out of a number, switch a batch's label.
 *
 * Inputs:  batches.is_test / leads.is_test (set by the database: a new batch takes Test mode's state, a new lead its
 *          batch's label, switching a batch switches its leads)
 * Outputs: testLabelReady() (false until 085 is run: then nothing is labelled and numbers count everything) ·
 *          realOnly(query, ready) for leads / batches · realEvents(cols, ready) + realEventsOnly(query, ready) for
 *          tables that hang off a lead (outreach_events, lead_stage_events) · setBatchTest
 * Used by: the dashboards that show numbers (Today, Analytics, Cost per reply, Revenue, Status, CRM),
 *          app/api/batches/[id]/test, the Batches / Leads lists (the label)
 *
 * Operator: test data "should not show in the dashboard, revenue etc, just on logs and it is labeled test".
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";

const log = getLogger("test-data");
let ready: { at: number; ok: boolean } | null = null;
// Once the columns exist they stay; "missing" is asked again after a minute (the migration may just have been run).
const RETRY_MS = 60_000;

export async function testLabelReady(): Promise<boolean> {
  if (ready && (ready.ok || Date.now() - ready.at < RETRY_MS)) return ready.ok;
  let ok = false;
  try {
    const { error } = await getDb().from("batches").select("is_test").limit(1);
    ok = !error;
    if (error && !/is_test/.test(error.message)) log.warn({ err: error.message.slice(0, 160) }, "test_label.probe_failed");
  } catch (err) {
    log.warn({ err: String(err).slice(0, 160) }, "test_label.probe_failed");
  }
  ready = { at: Date.now(), ok };
  return ok;
}

// Kept loose on purpose: Supabase's query types are too deep for a generic constraint (TS2589).
type Eq<T> = { eq(column: string, value: unknown): T };

/** A leads / batches query without test rows (unchanged until migration 085 is run). */
export function realOnly<T>(query: T, isReady: boolean): T {
  return isReady ? (query as unknown as Eq<T>).eq("is_test", false) : query;
}

/** The select list for a table that hangs off a lead, so its rows can be limited to real leads. */
export function realEvents(cols: string, isReady: boolean): string {
  return isReady ? `${cols},leads!inner(is_test)` : cols;
}

/** …and the filter that goes with realEvents(). */
export function realEventsOnly<T>(query: T, isReady: boolean): T {
  return isReady ? (query as unknown as Eq<T>).eq("leads.is_test", false) : query;
}

/** Switch a batch's Test label (its leads follow in the database). */
export async function setBatchTest(batchId: string, isTest: boolean): Promise<{ ok: true; is_test: boolean } | { ok: false; message: string; status: number }> {
  if (!(await testLabelReady())) return { ok: false, status: 503, message: "The Test label needs database update 085. Run db/migrations/085_test_data.sql in Supabase, then try again." };
  const { data, error } = await getDb().from("batches").update({ is_test: isTest }).eq("id", batchId).select("id,is_test").maybeSingle();
  if (error) return { ok: false, status: 502, message: error.message };
  if (!data) return { ok: false, status: 404, message: "Search not found" };
  log.info({ batch_id: batchId, is_test: isTest }, "test_label.batch_switched");
  return { ok: true, is_test: (data as { is_test: boolean }).is_test };
}

/** Tests only. */
export function resetTestLabelCache(): void {
  ready = null;
}
