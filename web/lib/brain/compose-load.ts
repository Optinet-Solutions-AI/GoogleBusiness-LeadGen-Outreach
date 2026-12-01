/**
 * brain/compose-load.ts — loads what an Autopilot lead's email is made from, and answers the plan's Email window.
 *
 * Inputs:  a job id / batch id + lead id; leads, batches, email_accounts, email_templates, email_tests,
 *          brain_job_leads.email (migration 082: the lead's own template / wording; tolerated when missing)
 * Outputs: loadComposeData (for lib/brain/compose.ts composeEmail) · rowOwnEmail (what Approve saved for a row) ·
 *          previewRowEmail (the Email window: subject, body, label; a plain reason when it can't be made) ·
 *          planOffers (the Offer box's lists: the ready-made offers and the saved templates)
 * Used by: app/api/brain/jobs/[id]/email/route.ts, app/api/brain/jobs/[id]/route.ts, lib/brain/runner.ts
 *
 * Reads only. No AI call, nothing sent.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import type { BatchLead, SavedTpl } from "@/lib/campaigns/batch-email";
import { listTemplates } from "@/lib/email/template-library";
import { listTests, winnersByOffer } from "@/lib/email/email-tests";
import { SERVICES, isServiceKey } from "@/lib/email/service-templates";
import { composeEmail, type ComposeData, type OwnEmail } from "./compose";
import { getJob } from "./jobs";

const LEAD_COLS =
  "id,business_name,email,verification_status,qualified,lifecycle_stage,stage,seq_status,country_code,call_segment," +
  "website_kind,has_website,needs_improvement,signal_type,signal_meta,contact_owner_name,category,demo_url," +
  // The first email's opening fact (Google reviews + the website check, 1 Dec 2026).
  "rating,review_count,website_review";

export async function loadComposeData(batchId: string | null, leadId: string): Promise<ComposeData> {
  const db = getDb();
  const [{ data: lead }, { data: batch }, { templates }, finished, { data: boxData }] = await Promise.all([
    db.from("leads").select(LEAD_COLS).eq("id", leadId).maybeSingle(),
    batchId ? db.from("batches").select("city").eq("id", batchId).maybeSingle() : Promise.resolve({ data: null }),
    listTemplates(),
    listTests()
      .then((r) => r.tests)
      .catch(() => []),
    db.from("email_accounts").select("email,from_name").eq("status", "active"),
  ]);
  const saved: SavedTpl[] = templates.map((t) => ({ ...t, version: (t as { version?: number }).version ?? 1 }));
  return {
    lead: (lead as unknown as BatchLead | null) ?? null,
    city: (batch as { city: string | null } | null)?.city ?? null,
    boxes: (boxData ?? []) as { email: string; from_name: string | null }[],
    saved,
    winners: winnersByOffer(finished),
  };
}

/** The template / wording Approve saved for this row (082); null when none, or when the column isn't there yet. */
export async function rowOwnEmail(jobId: string, leadId: string): Promise<OwnEmail | null> {
  const { data, error } = await getDb().from("brain_job_leads").select("email").eq("job_id", jobId).eq("lead_id", leadId).maybeSingle();
  if (error) return null;
  const e = (data as { email?: unknown } | null)?.email;
  return e && typeof e === "object" ? (e as OwnEmail) : null;
}

/** The plan's Email window: this lead's exact email for the chosen offer / template. */
export async function previewRowEmail(
  jobId: string,
  leadId: string,
  offer: string,
  key: string | null,
): Promise<{ ok: true; subject: string; body: string; label: string; key: string; sender: string } | { ok: false; status: number; message: string }> {
  if (!isServiceKey(offer) || offer === "custom") return { ok: false, status: 400, message: "Pick an offer first." };
  const job = await getJob(jobId);
  if (!job) return { ok: false, status: 404, message: "Mission not found." };
  const { data: row, error } = await getDb().from("brain_job_leads").select("lead_id").eq("job_id", jobId).eq("lead_id", leadId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return { ok: false, status: 404, message: "This lead isn't in the plan." };
  const c = composeEmail(await loadComposeData(job.batch_id, leadId), leadId, offer, key ? { key } : null);
  return c.ok ? { ok: true, subject: c.subject, body: c.body, label: c.label, key: c.key, sender: c.senderEmail } : { ok: false, status: 409, message: c.message };
}

/** The Offer box's lists (the same as Send email's): ready-made offers, then the saved templates. */
export async function planOffers(): Promise<{ ready: { key: string; label: string }[]; saved: { key: string; label: string; serviceKey: string | null }[] }> {
  const { templates } = await listTemplates().catch(() => ({ templates: [] }));
  return {
    ready: SERVICES.filter((s) => s.key !== "custom").map((s) => ({ key: s.key, label: s.label })),
    // serviceKey: the offer it was written for (the page lists it only on rows that may use it: rules.ts templateFits).
    saved: templates.map((t) => ({ key: `saved:${t.id}`, label: t.name, serviceKey: t.service_key ?? null })),
  };
}
