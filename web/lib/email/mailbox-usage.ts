/**
 * email/mailbox-usage.ts — how many emails each mailbox sent in the last 24 hours (29 Nov 2026).
 *
 * Inputs:  mailbox addresses; email_messages (outbound, sent, from_addr)
 * Outputs: Record<address (lower case), count> — {} on a database error (then list order decides)
 * Used by: lib/campaigns/batch-email-plan.ts (least-used mailbox per lead), lib/email/compose-context.ts (Send email's
 *          starting mailbox)
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";

export async function countMailboxSends(emails: string[]): Promise<Record<string, number>> {
  if (!emails.length) return {};
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { data, error } = await getDb()
    .from("email_messages")
    .select("from_addr")
    .eq("direction", "outbound")
    .eq("status", "sent")
    .in("from_addr", emails)
    .gte("created_at", since)
    .limit(5000);
  if (error) return {};
  const out: Record<string, number> = {};
  for (const r of (data ?? []) as { from_addr: string | null }[]) {
    const k = (r.from_addr ?? "").trim().toLowerCase();
    if (k) out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}
