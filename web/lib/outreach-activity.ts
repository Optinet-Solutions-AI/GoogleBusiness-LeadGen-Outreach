/**
 * outreach-activity.ts — is anything set to go out? (1 Dec 2026, operator: the Stop button "should be disabled by
 * default if there is nothing running".)
 *
 * Inputs:  leads in an email series (seq_status 'active'), campaign members still to be emailed / called (in an active
 *          campaign), Autopilot missions sending (brain_jobs 'running'), searches whose emails start by themselves
 *          (batches.auto_email_state 'waiting'), Daily searches switched on (batch_schedules.active)
 * Outputs: outreachActivity() → { active, parts } (parts = plain counts, for the button's tooltip)
 * Used by: app/(dashboard)/batches/page.tsx (the Stop icon in Lead Finder's toolbar)
 *
 * Read only. A table that can't be read counts as "something may be going out": the Stop stays usable (fail open for
 * the stop itself, so it is never greyed out by a read error).
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";

export interface OutreachActivity {
  active: boolean;
  parts: { label: string; count: number }[];
}

async function count(label: string, run: () => PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<{ label: string; count: number; failed: boolean }> {
  try {
    const { count: n, error } = await run();
    // A table from a migration not run yet means nothing of that kind exists; any other error: assume something may go out.
    if (error) return { label, count: 0, failed: !/does not exist|could not find|schema cache/i.test(error.message) };
    return { label, count: n ?? 0, failed: false };
  } catch {
    return { label, count: 0, failed: true };
  }
}

export async function outreachActivity(): Promise<OutreachActivity> {
  const db = getDb();
  const head = { count: "exact" as const, head: true };
  const rows = await Promise.all([
    count("emails in a series", () => db.from("leads").select("id", head).eq("seq_status", "active")),
    count("leads waiting in a campaign", async () => {
      const { data, error } = await db.from("call_campaigns").select("id").eq("status", "active");
      if (error) return { count: null, error };
      const ids = ((data ?? []) as { id: string }[]).map((c) => c.id);
      if (!ids.length) return { count: 0, error: null };
      return db.from("campaign_leads").select("lead_id", head).in("campaign_id", ids).in("status", ["pending", "called"]);
    }),
    count("Autopilot missions sending", () => db.from("brain_jobs").select("id", head).eq("status", "running")),
    count("searches that email by themselves", () => db.from("batches").select("id", head).eq("auto_email_state", "waiting")),
    count("Daily searches switched on", () => db.from("batch_schedules").select("id", head).eq("active", true)),
  ]);
  const parts = rows.filter((r) => r.count > 0).map(({ label, count: n }) => ({ label, count: n }));
  return { active: parts.length > 0 || rows.some((r) => r.failed), parts };
}
