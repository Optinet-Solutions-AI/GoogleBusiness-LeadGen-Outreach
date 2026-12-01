/**
 * today/today-load.ts — read everything the "Needs you" list shows, then shape it with lib/today/today.ts.
 *
 * Inputs:  team alerts + Inbox status (lib/alerts/waiting-load.ts), outreach_events sample_viewed / sample_claimed,
 *          leads with an interested AI call still to ring back (+ the call back brief's quote, call_attempts.meta.brief), contact_form_runs blocked by a CAPTCHA (latest run per
 *          lead), CRM follow-up dates due, auto-paused mailboxes, Autopilot leads held (when that state exists)
 * Outputs: { sections, count }
 * Used by: app/(dashboard)/today/page.tsx
 *
 * Read-only, no paid calls. Every part is read on its own: a part that fails (a missing table, a slow query) is left
 * out, never the whole page.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { loadWaiting } from "@/lib/alerts/waiting-load";
import { loadAutoPaused } from "@/lib/email/mailbox-paused-load";
import { buildToday, SAMPLE_OPEN_HOURS, todayCount, type TodayInput, type TodaySection } from "./today";

const log = getLogger("today");
const CLOSED = ["closed_won", "closed_lost", "dead"];
const OPTED_OUT = ["unsubscribed", "dnc"];

async function part<T>(name: string, fn: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    log.warn({ part: name, err: String(err) }, "today.part_failed");
    return empty;
  }
}

export async function loadToday(now: Date = new Date()): Promise<{ sections: TodaySection[]; count: number }> {
  const db = getDb();
  const endOfToday = new Date(now);
  endOfToday.setUTCHours(23, 59, 59, 999);

  const [waiting, samples, calls, forms, followUps, mailboxes, held] = await Promise.all([
    part("waiting", () => loadWaiting(now), { count: 0, oldestAt: null, leadIds: [], since: {}, why: {} }),
    part("samples", async () => {
      const { data, error } = await db
        .from("outreach_events")
        .select("lead_id,kind,created_at,meta")
        .in("kind", ["sample_viewed", "sample_claimed"])
        .gte("created_at", new Date(now.getTime() - SAMPLE_OPEN_HOURS * 3_600_000).toISOString())
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw new Error(error.message);
      return (data ?? []) as { lead_id: string; kind: string; created_at: string; meta: { seconds?: number } | null }[];
    }, []),
    part("calls", async () => {
      const { data, error } = await db
        .from("leads")
        .select("id,updated_at")
        .eq("call_status", "qualified")
        .eq("inbox_status", "needs_reply")
        .order("updated_at", { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message);
      return (data ?? []) as { id: string; updated_at: string | null }[];
    }, []),
    part("forms", async () => {
      const { data, error } = await db
        .from("contact_form_runs")
        .select("lead_id,status,created_at")
        .gte("created_at", new Date(now.getTime() - 14 * 86_400_000).toISOString())
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw new Error(error.message);
      // The latest attempt per lead decides: blocked = still waiting for a person.
      const latest = new Map<string, { status: string; created_at: string }>();
      for (const r of (data ?? []) as { lead_id: string; status: string; created_at: string }[]) {
        if (!latest.has(r.lead_id)) latest.set(r.lead_id, r);
      }
      return [...latest].filter(([, r]) => r.status === "blocked").map(([leadId, r]) => ({ leadId, at: r.created_at }));
    }, [] as { leadId: string; at: string }[]),
    part("followUps", async () => {
      const { data, error } = await db
        .from("leads")
        .select("id,next_follow_up_at,stage,lifecycle_stage")
        .not("next_follow_up_at", "is", null)
        .lte("next_follow_up_at", endOfToday.toISOString())
        .order("next_follow_up_at", { ascending: true })
        .limit(200);
      if (error) throw new Error(error.message);
      return ((data ?? []) as { id: string; next_follow_up_at: string; stage: string | null; lifecycle_stage: string | null }[]).filter(
        (l) => !CLOSED.includes(l.stage ?? "") && !OPTED_OUT.includes(l.lifecycle_stage ?? ""),
      );
    }, []),
    part("mailboxes", () => loadAutoPaused(), [] as { email: string; reason: string }[]),
    // Autopilot leads held because their sample site failed (migration 084; missing = left out).
    part("held", async () => {
      const { data, error } = await db
        .from("brain_job_leads")
        .select("lead_id,job_id,sample_note,brain_jobs!inner(status,batch_id)")
        .eq("sample_state", "failed")
        .eq("approved", true)
        .is("outcome", null)
        .in("brain_jobs.status", ["running", "paused"])
        .limit(200);
      if (error) throw new Error(error.message);
      return ((data ?? []) as unknown as { lead_id: string; job_id: string; sample_note: string | null; brain_jobs: { batch_id: string | null } | null }[]).map((r) => ({
        leadId: r.lead_id,
        jobId: r.job_id,
        batchId: r.brain_jobs?.batch_id ?? null,
        why: r.sample_note,
      }));
    }, [] as { leadId: string; jobId: string; batchId: string | null; why: string | null }[]),
  ]);

  const claimed = new Set(samples.filter((s) => s.kind === "sample_claimed").map((s) => s.lead_id));
  const opens = new Map<string, { at: string; seconds: number | null }>();
  for (const s of samples) {
    if (s.kind === "sample_viewed" && !opens.has(s.lead_id)) opens.set(s.lead_id, { at: s.created_at, seconds: typeof s.meta?.seconds === "number" ? s.meta.seconds : null });
  }

  const ids = new Set<string>([...waiting.leadIds, ...opens.keys(), ...calls.map((c) => c.id), ...forms.map((f) => f.leadId), ...followUps.map((f) => f.id), ...held.map((h) => h.leadId)]);
  const names = await part("names", async () => {
    if (!ids.size) return new Map<string, string>();
    const { data, error } = await db.from("leads").select("id,business_name,lifecycle_stage").in("id", [...ids].slice(0, 1000));
    if (error) throw new Error(error.message);
    const m = new Map<string, string>();
    for (const l of (data ?? []) as { id: string; business_name: string; lifecycle_stage: string | null }[]) {
      if (!OPTED_OUT.includes(l.lifecycle_stage ?? "")) m.set(l.id, l.business_name);
    }
    return m;
  }, new Map<string, string>());
  // The call back brief's quote for each lead to ring back (call_attempts.meta.brief, newest interested call first).
  const quotes = await part("quotes", async () => {
    const m = new Map<string, string>();
    if (!calls.length) return m;
    const { data, error } = await db
      .from("call_attempts")
      .select("lead_id,meta,created_at")
      .in("lead_id", calls.map((c) => c.id).slice(0, 200))
      .eq("outcome", "interested")
      .order("created_at", { ascending: false })
      .limit(400);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as { lead_id: string; meta: { brief?: { quote?: unknown } } | null }[]) {
      const q = r.meta?.brief?.quote;
      if (!m.has(r.lead_id) && typeof q === "string" && q.trim()) m.set(r.lead_id, q.trim().slice(0, 200));
    }
    return m;
  }, new Map<string, string>());
  const known = (id: string) => names.has(id);
  const name = (id: string) => names.get(id) ?? "A business";

  const input: TodayInput = {
    saidYes: waiting.leadIds.filter(known).map((id) => ({
      leadId: id,
      business: name(id),
      reason: waiting.why[id]?.reason ?? "",
      summary: waiting.why[id]?.summary ?? null,
      since: waiting.since[id],
    })),
    sampleOpens: [...opens].filter(([id]) => known(id)).map(([id, o]) => ({ leadId: id, business: name(id), at: o.at, seconds: o.seconds, claimed: claimed.has(id) })),
    callBacks: calls.filter((c) => known(c.id)).map((c) => ({ leadId: c.id, business: name(c.id), at: c.updated_at, quote: quotes.get(c.id) ?? null })),
    autopilotHeld: held.filter((h) => known(h.leadId)).map((h) => ({ leadId: h.leadId, business: name(h.leadId), jobId: h.jobId, batchId: h.batchId, why: h.why })),
    formsByHand: forms.filter((f) => known(f.leadId)).map((f) => ({ leadId: f.leadId, business: name(f.leadId), at: f.at })),
    followUps: followUps.filter((f) => known(f.id)).map((f) => ({ leadId: f.id, business: name(f.id), due: f.next_follow_up_at })),
    mailboxes: mailboxes.map((m) => ({ email: m.email, reason: m.reason })),
  };
  const sections = buildToday(input, now);
  return { sections, count: todayCount(sections) };
}
