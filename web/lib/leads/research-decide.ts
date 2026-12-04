/**
 * leads/research-decide.ts — apply the operator's Verify / Remove on a "AI Lookup" line, or switch the main
 * email / phone to one from the extra list.
 *
 * Inputs:  lead id + { key, action: "verify" | "remove" } (a line from reviewRows), { all: true } (Verify all: every
 *          line verifyAllKeys allows, in one update) or { use: { kind, value } }
 * Outputs: updates the lead (email / phone / owner / contact page / website — a verified AI website becomes theirs and
 *          moves a normal lead off the "no website" pitch), moves the replaced email / phone into
 *          other_emails / other_phones (migration 062), and records the decision in leads.ai_profile.decisions.
 *          Returns { message } in plain words, or throws a plain-English error.
 * Used by: app/api/leads/[id]/ai-profile/decide/route.ts
 *
 * Never deletes a contact: a replaced email / phone is kept in the extra list. A new main email starts unchecked.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { isMissingColumn } from "@/lib/db-errors";
import { verificationResetFor } from "@/lib/verify/email-change";
import { reviewRows, swapIn, samePhone, sameEmailValue, verifyAllKeys, type OtherContact, type ResearchView, type ReviewRow } from "./research-review";
import { websiteVerifyPatch } from "./google-vs-ai";
import { updateLead } from "./save-lead";

const log = getLogger("research-decide");

type Row = {
  id: string;
  email: string | null;
  phone: string | null;
  contact_owner_name: string | null;
  contact_owner_role: string | null;
  contact_page_url: string | null;
  website_url?: string | null;
  address?: string | null;
  review_count?: number | null;
  signal_type?: string | null;
  ai_profile: ResearchView | null;
};

export type DecideInput = { key: string; action: "verify" | "remove" } | { all: true } | { use: { kind: "email" | "phone"; value: string } };

const NEEDS_062 = "Keeping more than one email or phone needs database update 062 first. Nothing was changed.";

async function loadOthers(leadId: string): Promise<{ emails: OtherContact[]; phones: OtherContact[] } | null> {
  const { data, error } = await getDb().from("leads").select("other_emails,other_phones").eq("id", leadId).maybeSingle();
  if (error) {
    if (isMissingColumn(error, "other_emails") || isMissingColumn(error, "other_phones")) return null;
    throw new Error(error.message);
  }
  const r = data as { other_emails: OtherContact[] | null; other_phones: OtherContact[] | null } | null;
  return { emails: r?.other_emails ?? [], phones: r?.other_phones ?? [] };
}

/** The patch that makes `value` the main email / phone and keeps the old one in the extra list. */
async function mainContactPatch(lead: Row, kind: "email" | "phone", value: string): Promise<Record<string, unknown>> {
  const others = await loadOthers(lead.id);
  if (!others) throw new Error(NEEDS_062);
  if (kind === "email") {
    return {
      ...verificationResetFor(lead.email, value),
      email: value,
      other_emails: swapIn(others.emails, lead.email, value, sameEmailValue),
    };
  }
  return { phone: value, other_phones: swapIn(others.phones, lead.phone, value, samePhone) };
}

/** What Verify does on one line: the lead patch it needs (none for a plain detail) and the plain-words message. */
async function verifyPatchFor(lead: Row, profile: ResearchView, row: ReviewRow): Promise<{ patch: Record<string, unknown>; message: string }> {
  const patch: Record<string, unknown> = {};
  let message = `${row.label} marked as checked.`;
  if (row.kind === "email" || row.kind === "phone") {
    Object.assign(patch, await mainContactPatch(lead, row.kind, row.value));
    message = `${row.value} is now the main ${row.kind}.${(row.kind === "email" ? lead.email : lead.phone) ? " The previous one is kept under More " + row.kind + "s." : ""}`;
  } else if (row.kind === "owner") {
    patch.contact_owner_name = profile.owner_name;
    patch.contact_owner_role = profile.owner_role;
    message = `${row.value} saved as the contact person.`;
  } else if (row.kind === "contact_page") {
    patch.contact_page_url = row.value;
    message = "Contact page saved.";
  } else if (row.key === "website") {
    // The operator opened the AI's website and confirmed it's theirs: it becomes the lead's website.
    const signalType = lead.signal_type ?? null;
    Object.assign(patch, websiteVerifyPatch({ signal_type: signalType }, row.value));
    message = signalType
      ? "Website saved as theirs."
      : "Website saved as theirs. This lead now counts as having a website, so it's pitched AI services, not a new website.";
  }
  return { patch, message };
}

export async function decideResearch(leadId: string, input: DecideInput): Promise<{ message: string }> {
  const db = getDb();
  const { data, error } = await db
    .from("leads")
    .select("id,email,phone,contact_owner_name,contact_owner_role,contact_page_url,website_url,address,review_count,ai_profile,signal_type")
    .eq("id", leadId)
    .maybeSingle();
  if (error) {
    if (isMissingColumn(error, "ai_profile")) throw new Error("Research results need database update 061 first.");
    throw new Error(error.message);
  }
  const lead = data as Row | null;
  if (!lead) throw new Error("Lead not found");

  // "Use this" on an extra email / phone from the Contact card.
  if ("use" in input) {
    const patch = await mainContactPatch(lead, input.use.kind, input.use.value.trim());
    const { error: e } = await db.from("leads").update(patch).eq("id", leadId);
    if (e) throw new Error(e.message);
    return { message: `${input.use.value} is now the main ${input.use.kind}. The previous one is kept under More ${input.use.kind}s.` };
  }

  const profile = lead.ai_profile;
  if (!profile) throw new Error("No research results for this lead yet. Click AI Lookup first.");
  const rows = reviewRows(profile, lead);
  const decisions = { ...(profile.decisions ?? {}) };
  const patch: Record<string, unknown> = {};
  let message: string;
  let keys: string[];

  if ("all" in input) {
    keys = verifyAllKeys(rows, lead);
    if (keys.length === 0) throw new Error("Nothing left to verify.");
    for (const key of keys) {
      const { patch: p } = await verifyPatchFor(lead, profile, rows.find((r) => r.key === key) as ReviewRow);
      Object.assign(patch, p);
      decisions[key] = "verified";
    }
    const saved = [keys.includes("owner") && "the owner", keys.includes("contact_url") && "the contact page"].filter(Boolean);
    message = `Checked ${keys.length} ${keys.length === 1 ? "detail" : "details"}.${saved.length ? ` Saved ${saved.join(" and ")}.` : ""}`;
  } else {
    const row = rows.find((r) => r.key === input.key);
    if (!row) throw new Error("That detail isn't in the research results any more. Refresh the page.");
    keys = [row.key];
    message = `${row.label} removed from the research results.`;
    if (input.action === "verify") {
      const v = await verifyPatchFor(lead, profile, row);
      Object.assign(patch, v.patch);
      message = v.message;
    }
    decisions[row.key] = input.action === "verify" ? "verified" : "removed";
  }
  patch.ai_profile = { ...profile, decisions };

  const { error: uErr } = await updateLead(db, leadId, patch);
  if (uErr) throw new Error(uErr.message);
  log.info({ lead_id: leadId, keys, action: "all" in input ? "verify_all" : input.action }, "research.decided");
  return { message };
}
