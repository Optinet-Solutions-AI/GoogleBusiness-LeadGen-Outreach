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

type Row = { id: string; batch_id: string | null; status: JobStatus; notice: string | null; created_at: string };

export function pickLatest(rows: Row[]): Map<string, { latest: BatchMission; earlier: BatchMission[] }> {
  const by = new Map<string, BatchMission[]>();
  for (const r of rows) {
    if (!r.batch_id) continue;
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
    const { data, error } = await getDb().from("brain_jobs").select("id,batch_id,status,notice,created_at").in("batch_id", batchIds.slice(0, 500));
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

/** Missions that stopped before finding anyone: listed in a fold on Batches, so none is lost. */
export async function strandedMissions(): Promise<StrandedMission[]> {
  try {
    const { data, error } = await getDb()
      .from("brain_jobs")
      .select("id,command,status,notice,created_at")
      .is("batch_id", null)
      .in("status", ["cancelled", "failed"])
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return (data ?? []) as StrandedMission[];
  } catch (err) {
    log.warn({ err: String(err).slice(0, 200) }, "batch_missions.stranded_failed");
    return [];
  }
}
