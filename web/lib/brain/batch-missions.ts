/**
 * brain/batch-missions.ts — the Autopilot missions behind each batch, and the ones that never got a batch (1 Dec 2026).
 *
 * Inputs:  brain_jobs (id, batch_id, status, notice, command, created_at)
 * Outputs: pickLatest (pure) · missionsForBatches(batchIds) → per batch the newest mission + the earlier ones ·
 *          strandedMissions() → missions that stopped before finding anyone (no batch)
 * Used by: app/(dashboard)/batches/page.tsx (Mode column, the fold), app/(dashboard)/batches/[id]/page.tsx (the
 *          Autopilot tab)
 *
 * Found through brain_jobs.batch_id: set on every mission that has a batch (batches.brain_job_id is only set on batches
 * a mission made itself). One batch can have several missions over time; the newest is the one shown. Migration 074
 * missing = no missions (never an error on Batches).
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import type { JobStatus } from "./rules";

const log = getLogger("batch-missions");

export interface BatchMission {
  jobId: string;
  status: JobStatus;
  notice: string | null;
  createdAt: string;
}

type Row = { id: string; batch_id: string | null; status: JobStatus; notice: string | null; created_at: string; spent_usd?: number | string | null };

/** Cancelled before it spent anything (a closed draft, a hand-over that never started): not an Autopilot batch. */
const neverRan = (r: { status: JobStatus; spent_usd?: number | string | null }) => r.status === "cancelled" && r.spent_usd != null && Number(r.spent_usd) === 0;

export function pickLatest(rows: Row[]): Map<string, { latest: BatchMission; earlier: BatchMission[] }> {
  const by = new Map<string, BatchMission[]>();
  for (const r of rows) {
    if (!r.batch_id || neverRan(r)) continue;
    const list = by.get(r.batch_id) ?? [];
    list.push({ jobId: r.id, status: r.status, notice: r.notice, createdAt: r.created_at });
    by.set(r.batch_id, list);
  }
  const out = new Map<string, { latest: BatchMission; earlier: BatchMission[] }>();
  for (const [batchId, list] of by) {
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    out.set(batchId, { latest: list[0], earlier: list.slice(1) });
  }
  return out;
}

export async function missionsForBatches(batchIds: string[]): Promise<Map<string, { latest: BatchMission; earlier: BatchMission[] }>> {
  if (!batchIds.length) return new Map();
  try {
    const { data, error } = await getDb().from("brain_jobs").select("id,batch_id,status,notice,created_at,spent_usd").in("batch_id", batchIds.slice(0, 500));
    if (error) throw new Error(error.message);
    return pickLatest((data ?? []) as Row[]);
  } catch (err) {
    log.warn({ err: String(err).slice(0, 200) }, "batch_missions.read_failed");
    return new Map();
  }
}

export interface StrandedMission {
  id: string;
  command: string;
  status: JobStatus;
  notice: string | null;
  created_at: string;
}

const STUCK_SETUP_MS = 24 * 3_600_000;

/**
 * Worth listing in Batches' fold (review fix, 1 Dec 2026): a mission that failed, one cancelled after it spent
 * something, or one stuck in setup for over a day. Never a draft closed by hand or a start that was refused
 * (cancelled with nothing spent): listing those would bring back the clutter the merge removed.
 */
export function isStranded(r: { status: JobStatus; notice: string | null; spent_usd: number | string | null; created_at: string }, now: Date = new Date()): boolean {
  if (r.status === "failed") return true;
  if (r.status === "cancelled") return !neverRan(r);
  if (r.status === "asking") return now.getTime() - Date.parse(r.created_at) > STUCK_SETUP_MS;
  return false;
}

/** Missions that stopped before finding anyone: listed in a fold on Batches, so none is lost. */
export async function strandedMissions(): Promise<StrandedMission[]> {
  try {
    const { data, error } = await getDb()
      .from("brain_jobs")
      .select("id,command,status,notice,created_at,spent_usd")
      .is("batch_id", null)
      .in("status", ["cancelled", "failed", "asking"])
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    const now = new Date();
    return ((data ?? []) as (StrandedMission & { spent_usd: number | string | null })[]).filter((r) => isStranded(r, now)).slice(0, 50);
  } catch (err) {
    log.warn({ err: String(err).slice(0, 200) }, "batch_missions.stranded_failed");
    return [];
  }
}
