/**
 * email/reply-ai-load.ts — the AI's read + draft of a lead's latest reply, for the Inbox (28 Nov 2026).
 *
 * Inputs:  a lead id; email_messages ai_* columns (migration 078)
 * Outputs: { state, category, summary, error, at, draft, replyAt } or null (no reply, or 078 missing)
 * Used by: app/(dashboard)/inbox/[id]/page.tsx (thread page), app/api/inbox/[id]/thread/route.ts (reading pane)
 *
 * QA A03 (28 Nov 2026): the reading pane next to the Inbox list never showed the AI's read or draft (only the thread
 * page did); both now read it here.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";

export interface LoadedReplyAi {
  state: string | null;
  category: string | null;
  summary: string | null;
  error: string | null;
  at: string | null;
  draft: string | null;
  replyAt: string;
}

export async function loadReplyAi(leadId: string): Promise<LoadedReplyAi | null> {
  try {
    const db = getDb();
    const cols = "ai_state,ai_category,ai_summary,ai_error,ai_at,ai_draft_body,created_at";
    // Their latest human reply (the reader marks those); without one, the latest reply at all.
    const human = await db.from("email_messages").select(cols).eq("lead_id", leadId).eq("direction", "inbound").not("ai_state", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (human.error) return null;
    const { data, error } = human.data
      ? human
      : await db.from("email_messages").select(cols).eq("lead_id", leadId).eq("direction", "inbound").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error || !data) return null;
    const r = data as { ai_state: string | null; ai_category: string | null; ai_summary: string | null; ai_error: string | null; ai_at: string | null; ai_draft_body: string | null; created_at: string };
    return { state: r.ai_state, category: r.ai_category, summary: r.ai_summary, error: r.ai_error, at: r.ai_at, draft: r.ai_draft_body, replyAt: r.created_at };
  } catch {
    return null;
  }
}
