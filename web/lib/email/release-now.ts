/**
 * email/release-now.ts — send leads' waiting first emails now, outside the sending window (29 Nov 2026, "Send now").
 *
 * Inputs:  lead ids
 * Outputs: each lead's seq_next_step_at = now and its first email's saved plan marked ignore_window + released_at (the
 *          email tick skips the Mon–Fri 9–17 window for it during the next hour); the number released
 * Used by: lib/brain/send-now-run.ts, lib/campaigns/send-now.ts
 *
 * Only leads whose sequence is active and still at step 0 (nothing sent yet). Every send rule still applies at send time.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";

export async function releaseFirstEmails(leadIds: string[], now: Date = new Date()): Promise<number> {
  if (!leadIds.length) return 0;
  const db = getDb();
  let n = 0;
  for (let i = 0; i < leadIds.length; i += 200) {
    const { data, error } = await db
      .from("leads")
      .select("id,seq_copy_overrides")
      .in("id", leadIds.slice(i, i + 200))
      .eq("seq_status", "active")
      .eq("seq_step", 0);
    if (error) throw new Error(error.message);
    for (const l of (data ?? []) as { id: string; seq_copy_overrides: Record<string, Record<string, unknown>> | null }[]) {
      const copy = { ...(l.seq_copy_overrides ?? {}) };
      // released_at: the email tick skips the window for an hour after it (lib/brain/send-now.ts skipWindowActive).
      if (copy["1"]) copy["1"] = { ...copy["1"], ignore_window: true, released_at: now.toISOString() };
      const patch: Record<string, unknown> = { seq_next_step_at: now.toISOString(), ...(copy["1"] ? { seq_copy_overrides: copy } : {}) };
      const { error: e } = await db.from("leads").update(patch).eq("id", l.id).eq("seq_step", 0);
      if (e) throw new Error(e.message);
      n += 1;
    }
  }
  return n;
}
