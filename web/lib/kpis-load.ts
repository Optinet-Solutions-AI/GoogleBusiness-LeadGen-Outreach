/**
 * kpis-load.ts — server loader for the KPI band: one parallel fetch, then the
 * pure computeKpis() does the math.
 *
 * Inputs:  URL params { range?, from?, to? }
 * Outputs: Kpis (zeroed on any DB hiccup, so the band always renders)
 * Used by: app/(dashboard)/analytics/page.tsx
 *
 * Split from kpis.ts so the pure compute stays unit-testable without importing
 * server-only / the DB client.
 */

import { realEvents, realEventsOnly, realOnly, testLabelReady } from "@/lib/test-data";
import "@/lib/server-guard";
import { safeDb } from "./safe-db";
import {
  computeKpis,
  resolveRange,
  type Kpis,
  type KpiLead,
  type KpiEvent,
  type KpiStageEvent,
} from "./kpis";

export async function loadKpis(params: {
  range?: string;
  from?: string;
  to?: string;
}): Promise<Kpis> {
  const resolved = resolveRange(params, new Date());
  const empty = computeKpis([], [], resolved);

  return safeDb<Kpis>(async (db) => {
    // Test leads, and everything that happened to them, are left out (migration 085).
    const real = await testLabelReady();
    const [leadRes, eventRes, stageRes] = await Promise.all([
      realOnly(db.from("leads").select("qualified,email,phone,stage,created_at,updated_at"), real)
        .neq("qualified", false)
        .limit(20000),
      realEventsOnly(db.from("outreach_events").select(realEvents("kind,created_at", real)), real).limit(50000),
      realEventsOnly(db.from("lead_stage_events").select(realEvents("to_stage,created_at", real)), real).limit(50000),
    ]);
    return computeKpis(
      (leadRes.data ?? []) as KpiLead[],
      (eventRes.data ?? []) as unknown as KpiEvent[],
      resolved,
      (stageRes.data ?? []) as unknown as KpiStageEvent[],
    );
  }, empty);
}
