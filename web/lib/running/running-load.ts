/**
 * running/running-load.ts — reads the batches and Autopilot missions the sidebar's "Running now" panel may show.
 *
 * Inputs:  batches (queued / running / paused, or changed in the last 10 minutes), brain_jobs (searching / planning /
 *          review) and the batches those missions search with
 * Outputs: loadRunning() → RunningItem[] (lib/running/running.ts decides what shows and in what order)
 * Used by: app/api/running/route.ts
 *
 * Read only, nothing paid. Without migration 079 (progress) or 074 (missions) it still answers: no steps / no
 * missions, never an error in the sidebar.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { FINISHED_FOR_MS, runningItems, type RunningBatchRow, type RunningItem, type RunningMissionRow } from "./running";

const log = getLogger("running");

const BATCH_COLS = "id,niche,city,status,progress,created_at,updated_at,brain_job_id";
const BATCH_COLS_OLD = "id,niche,city,status,created_at,updated_at";
const MISSION_COLS = "id,command,status,progress,batch_id,created_at,updated_at";
const MISSION_COLS_OLD = "id,command,status,batch_id,created_at,updated_at";
const LIMIT = 20;

/** Runs the query with the full columns, then once without the newer ones if a column is missing. */
async function withFallback<T>(run: (cols: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>, cols: string, oldCols: string): Promise<T[]> {
  let { data, error } = await run(cols);
  if (error && /progress|brain_job_id/.test(error.message)) ({ data, error } = await run(oldCols));
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

export async function loadRunning(now: Date = new Date()): Promise<RunningItem[]> {
  const db = getDb();
  const recent = new Date(now.getTime() - FINISHED_FOR_MS).toISOString();
  const batches = await withFallback<RunningBatchRow>(
    (cols) =>
      db
        .from("batches")
        .select(cols)
        .or(`status.in.(queued,running,paused),updated_at.gte.${recent}`)
        .order("created_at", { ascending: false })
        .limit(LIMIT),
    BATCH_COLS,
    BATCH_COLS_OLD,
  );

  let missions: RunningMissionRow[] = [];
  try {
    missions = await withFallback<RunningMissionRow>(
      (cols) => db.from("brain_jobs").select(cols).in("status", ["searching", "planning", "review"]).order("created_at", { ascending: false }).limit(LIMIT),
      MISSION_COLS,
      MISSION_COLS_OLD,
    );
  } catch (err) {
    // Migration 074 missing: no missions, the batches still show.
    log.warn({ err: String(err).slice(0, 200) }, "running.missions_failed");
  }

  // The batches a mission searches with, when they aren't already read (their steps are the mission's steps).
  const known = new Set(batches.map((b) => b.id));
  const wanted = Array.from(new Set(missions.map((m) => m.batch_id).filter((id): id is string => !!id && !known.has(id))));
  if (wanted.length) {
    try {
      batches.push(...(await withFallback<RunningBatchRow>((cols) => db.from("batches").select(cols).in("id", wanted), BATCH_COLS, BATCH_COLS_OLD)));
    } catch (err) {
      log.warn({ err: String(err).slice(0, 200) }, "running.mission_batches_failed");
    }
  }
  return runningItems(batches, missions, now);
}
