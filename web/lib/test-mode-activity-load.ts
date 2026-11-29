/**
 * test-mode-activity-load.ts — reads what the "Sent in Test mode" list shows (29 Nov 2026).
 *
 * Inputs:  email_messages, contact_form_runs, call_attempts (last 7 days); leads' scheduled emails, Brain forms / calls
 *          (next 48 hours); the Test mode setting; PUBLIC_BASE_URL (the test form)
 * Outputs: { on, sent: ActivityRow[], upcoming: ComingRow[] }
 * Used by: app/api/test-mode/activity/route.ts
 *
 * A table missing (an older database) only empties its part.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { env } from "@/lib/config";
import { getTestMode } from "@/lib/test-mode";
import { testFormUrl } from "@/lib/test-mode-rules";
import { activityRows, comingUp, type ActivityRow, type ComingRow } from "./test-mode-activity";

export async function loadTestActivity(now: Date = new Date()): Promise<{ on: boolean; sent: ActivityRow[]; upcoming: ComingRow[] }> {
  const db = getDb();
  const m = await getTestMode();
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const until = new Date(now.getTime() + 48 * 3_600_000).toISOString();
  const form = testFormUrl(env.PUBLIC_BASE_URL);

  const [em, fr, ca, up, bf, bc] = await Promise.all([
    db.from("email_messages").select("created_at,to_addr,subject,from_addr,lead_id").eq("direction", "outbound").gte("created_at", since).ilike("subject", "%[TEST →%").order("created_at", { ascending: false }).limit(200),
    db.from("contact_form_runs").select("created_at,status,contact_url,lead_id").gte("created_at", since).order("created_at", { ascending: false }).limit(200),
    db.from("call_attempts").select("created_at,status,meta,lead_id").gte("created_at", since).order("created_at", { ascending: false }).limit(200),
    db.from("leads").select("id,business_name,email,seq_next_step_at").eq("seq_status", "active").lte("seq_next_step_at", until).limit(200),
    db.from("brain_job_leads").select("lead_id,first_touch_at").eq("approved", true).eq("form_state", "pending").lte("first_touch_at", until).limit(200),
    db.from("brain_job_leads").select("lead_id,call_due_at").eq("approved", true).eq("call_state", "pending").lte("call_due_at", until).limit(200),
  ]);
  type L = { lead_id: string | null };
  const ids = new Set<string>();
  for (const r of [...(em.data ?? []), ...(fr.data ?? []), ...(ca.data ?? []), ...(bf.data ?? []), ...(bc.data ?? [])] as L[]) if (r.lead_id) ids.add(r.lead_id);
  const names = new Map<string, { name: string; phone: string | null }>();
  const idList = [...ids];
  for (let i = 0; i < idList.length; i += 150) {
    const { data } = await db.from("leads").select("id,business_name,phone").in("id", idList.slice(i, i + 150));
    for (const l of (data ?? []) as { id: string; business_name: string; phone: string | null }[]) names.set(l.id, { name: l.business_name, phone: l.phone });
  }
  const nameOf = (id: string | null) => (id ? names.get(id)?.name ?? "a lead" : "a lead");

  const sent = activityRows({
    emails: ((em.data ?? []) as { created_at: string; to_addr: string | null; subject: string | null; from_addr: string | null; lead_id: string | null }[]).map((e) => ({ ...e, business: nameOf(e.lead_id) })),
    forms: ((fr.data ?? []) as { created_at: string; status: string; contact_url: string | null; lead_id: string | null }[]).map((f) => ({ ...f, business: nameOf(f.lead_id) })),
    calls: ((ca.data ?? []) as { created_at: string; status: string; meta: Record<string, unknown> | null; lead_id: string | null }[]).map((c) => ({
      created_at: c.created_at,
      status: c.status,
      phone: typeof c.meta?.phone === "string" ? (c.meta.phone as string) : null,
      business: nameOf(c.lead_id),
      test: c.meta?.test_number === true,
    })),
    testHost: form ? new URL(form).hostname : null,
  });
  const upcoming = m.on
    ? comingUp(
        m,
        form,
        {
          emails: ((up.data ?? []) as { business_name: string; email: string | null; seq_next_step_at: string | null }[])
            .filter((l) => l.seq_next_step_at)
            .map((l) => ({ business: l.business_name, email: l.email, at: l.seq_next_step_at as string })),
          forms: ((bf.data ?? []) as { lead_id: string; first_touch_at: string | null }[]).filter((r) => r.first_touch_at).map((r) => ({ business: nameOf(r.lead_id), at: r.first_touch_at as string })),
          calls: ((bc.data ?? []) as { lead_id: string; call_due_at: string | null }[]).filter((r) => r.call_due_at).map((r) => ({ business: nameOf(r.lead_id), phone: names.get(r.lead_id)?.phone ?? null, at: r.call_due_at as string })),
        },
        now,
      )
    : [];
  return { on: m.on, sent, upcoming };
}
