/**
 * leads/social-handoff-load.ts — load what the "Message on Facebook / Instagram" helper needs (1 Dec 2026).
 *
 * Inputs:  a lead id (lead page, GET /api/leads/:id/dm) or one page of Leads-list rows; leads (+ ai_profile, migration
 *          061, tolerated missing), the batch's city, the lead's signal details (trade show / review site)
 * Outputs: loadSocialHandoff → { page, why, message, offer } | null · fetchSocialPages → Map<lead id, page> for the list
 * Used by: app/(dashboard)/leads/[id]/page.tsx, app/api/leads/[id]/dm/route.ts, app/(dashboard)/leads/page.tsx
 *
 * Read-only, free. The rules (which page, when, the message) live in lib/leads/social-handoff.ts.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { isMissingColumn } from "@/lib/db-errors";
import { fetchSignals } from "@/lib/lead-signal-data";
import { resolveSegment } from "@/lib/segment";
import { defaultService, SERVICES } from "@/lib/email/service-templates";
import { factsFromLead, openingFact } from "@/lib/email/opening-fact";
import { templateLeadOf } from "@/lib/calls/talking-points";
import { dmMessage, socialHandoff, type SocialHandoff, type SocialHandoffLead, type SocialPage } from "./social-handoff";

const log = getLogger("social-handoff");

export interface SocialHandoffView extends SocialHandoff {
  leadId: string;
  businessName: string;
  /** The message to paste (editable before copying). */
  message: string;
  /** The offer it pitches, in words ("New website"). */
  offerLabel: string;
}

type AiProfileBits = { socials?: { platform?: string | null; url?: string | null }[] | null; decisions?: Record<string, string> | null } | null;

const COLS =
  "id,business_name,email,verification_status,website_url,website_kind,contact_page_url,contact_sources,lifecycle_stage,stage," +
  "category,demo_url,contact_owner_name,call_segment,has_website,needs_improvement,batch_id,rating,review_count,website_review";

type Row = SocialHandoffLead & {
  id: string;
  business_name: string;
  category: string | null;
  demo_url: string | null;
  contact_owner_name: string | null;
  call_segment: string | null;
  has_website: boolean | null;
  needs_improvement: boolean | null;
  batch_id: string | null;
  rating: number | string | null;
  review_count: number | null;
  website_review: unknown;
  ai_profile?: AiProfileBits;
};

/** AI Lookup's social pages + whether the operator removed them, as the rule takes them. */
export function aiSocials(p: AiProfileBits | undefined): Pick<SocialHandoffLead, "ai_socials" | "ai_socials_removed"> {
  return { ai_socials: Array.isArray(p?.socials) ? p!.socials : [], ai_socials_removed: p?.decisions?.socials === "removed" };
}

async function loadRow(leadId: string): Promise<Row | null> {
  const db = getDb();
  const full = await db.from("leads").select(`${COLS},ai_profile`).eq("id", leadId).maybeSingle();
  if (!full.error) return (full.data as unknown as Row | null) ?? null;
  if (!isMissingColumn(full.error, "ai_profile")) throw new Error(full.error.message);
  const plain = await db.from("leads").select(COLS).eq("id", leadId).maybeSingle();
  if (plain.error) throw new Error(plain.error.message);
  return (plain.data as unknown as Row | null) ?? null;
}

/** The helper for one lead, or null when it doesn't apply (it has an email, its own site, no social page, …). */
export async function loadSocialHandoff(leadId: string): Promise<SocialHandoffView | null> {
  const lead = await loadRow(leadId);
  if (!lead) return null;
  const handoff = socialHandoff({ ...lead, ...aiSocials(lead.ai_profile) });
  if (!handoff) return null;

  const db = getDb();
  const [signal, batch] = await Promise.all([
    fetchSignals({ ids: [lead.id] }).then((m) => m.get(lead.id) ?? null).catch(() => null),
    lead.batch_id
      ? db.from("batches").select("city").eq("id", lead.batch_id).maybeSingle().then((r) => (r.data as { city: string | null } | null) ?? null)
      : Promise.resolve(null),
  ]);
  const segment = resolveSegment({ ...lead, signal_type: signal?.signal_type ?? null });
  const key = defaultService(segment);
  const tl = templateLeadOf({ ...lead, signal_meta: signal?.signal_meta ?? null }, batch?.city ?? null);
  // The same opening fact the Send email window starts with (Google reviews, a measured website problem).
  const message = dmMessage(key, { ...tl, opening: openingFact(key, factsFromLead(lead)) });
  return {
    ...handoff,
    leadId: lead.id,
    businessName: lead.business_name,
    message,
    offerLabel: SERVICES.find((s) => s.key === key)?.label ?? "Our offer",
  };
}

/** The list's rows as the rule needs them (the list already has these columns). */
export type ListRowForSocial = Pick<SocialHandoffLead, "email" | "verification_status" | "website_url" | "website_kind" | "lifecycle_stage" | "stage"> & { id: string };

/**
 * Which rows on one page of the Leads list get the "Message on Facebook / Instagram" button. One extra read (contact
 * page, sources, AI Lookup's socials); any error → an empty map (the list still renders, just without the button).
 */
export async function fetchSocialPages(rows: ListRowForSocial[]): Promise<Map<string, SocialPage>> {
  const out = new Map<string, SocialPage>();
  if (!rows.length) return out;
  try {
    const db = getDb();
    const ids = rows.map((r) => r.id);
    type Extra = { id: string; contact_page_url: string | null; contact_sources: string[] | null; socials?: unknown; removed?: unknown };
    type Res = { data: unknown[] | null; error: { message: string } | null };
    let res: Res = await db.from("leads").select("id,contact_page_url,contact_sources,socials:ai_profile->socials,removed:ai_profile->decisions->>socials").in("id", ids);
    if (res.error && isMissingColumn(res.error, "ai_profile")) res = await db.from("leads").select("id,contact_page_url,contact_sources").in("id", ids);
    if (res.error) {
      log.warn({ err: res.error.message }, "social_handoff.list_load_failed");
      return out;
    }
    const extra = new Map(((res.data ?? []) as unknown as Extra[]).map((e) => [e.id, e]));
    for (const r of rows) {
      const e = extra.get(r.id);
      const h = socialHandoff({
        ...r,
        contact_page_url: e?.contact_page_url ?? null,
        contact_sources: e?.contact_sources ?? [],
        ai_socials: Array.isArray(e?.socials) ? (e!.socials as SocialHandoffLead["ai_socials"]) : [],
        ai_socials_removed: e?.removed === "removed",
      });
      if (h) out.set(r.id, h.page);
    }
  } catch (err) {
    log.warn({ err: String(err) }, "social_handoff.list_load_threw");
  }
  return out;
}
