/**
 * inbox/thread-load.ts — reads what we sent through a lead's website contact form, for its inbox thread.
 *
 * Inputs:  a Supabase client + a lead id (contact_form_runs, migration 065)
 * Outputs: ThreadFormRun[] — the lead's sent / maybe-sent ("unknown") runs, oldest first; [] when there are none, the
 *          table is missing (before 065), or the read fails (logged), so the thread still shows its emails
 * Used by: app/api/inbox/[id]/thread/route.ts (reading pane), app/(dashboard)/inbox/[id]/page.tsx (full thread page)
 */
import "@/lib/server-guard";
import type { Db } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import type { ThreadFormRun } from "@/lib/inbox/thread";

const log = getLogger("inbox-thread");

const COLS = "id,status,subject,message,contact_url,sender_email,sent_at,updated_at,created_at";

/** contact_form_runs isn't there yet (migration 065): the same check as lib/contact-form/runs.ts. */
function isMissingTable(err: { message?: string; code?: string }): boolean {
  const m = err.message ?? "";
  return err.code === "42P01" || err.code === "PGRST205" || (/contact_form_runs/.test(m) && /does not exist|could not find/i.test(m));
}

export async function loadFormSends(db: Pick<Db, "from">, leadId: string): Promise<ThreadFormRun[]> {
  const { data, error } = await db
    .from("contact_form_runs")
    .select(COLS)
    .eq("lead_id", leadId)
    .in("status", ["sent", "unknown"])
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) {
    if (!isMissingTable(error)) log.warn({ lead_id: leadId, code: error.code, err: error.message }, "inbox.form_sends_read_failed");
    return [];
  }
  return (data ?? []) as unknown as ThreadFormRun[];
}
