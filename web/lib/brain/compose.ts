/**
 * brain/compose.ts — the exact email (and contact form message) one lead of an Autopilot plan gets (30 Nov 2026). Pure.
 *
 * Inputs:  what was loaded for the lead (lib/brain/compose-load.ts: the lead, the batch's city, the sending mailboxes,
 *          the saved templates, each offer's kept starting email), the offer, and the lead's own choice from the plan
 *          (a saved template "saved:<id>" and / or the operator's edited subject / body)
 * Outputs: composeEmail → { subject, body, label, key, senderEmail, senderName }, or a plain reason it can't be made
 * Used by: lib/brain/compose-load.ts (the plan's Email window preview), lib/brain/runner.ts (the contact form message)
 *
 * The same pieces the batch email uses (lib/campaigns/batch-email.ts emailFor / applyOverride), so the preview, the
 * email and the contact form say the same thing. No wording-test turn is taken here (a preview must not count).
 */
import { applyOverride, emailFor, makeEmailPicker, poolFor, type BatchLead, type SavedTpl } from "@/lib/campaigns/batch-email";
import type { ServiceKey } from "@/lib/email/service-templates";

export interface ComposeData {
  lead: BatchLead | null;
  city: string | null;
  boxes: { email: string; from_name: string | null }[];
  saved: SavedTpl[];
  /** offer → the email kept as its starting one after a wording test ("saved:<id>"). */
  winners: Record<string, string>;
}

/** The lead's own choice on the plan. */
export interface OwnEmail {
  key?: string | null;
  subject?: string;
  body?: string;
  /** The mailbox the wording was written from (its name signs the email): the send uses the same one. */
  sender?: string | null;
}

export type Composed =
  | { ok: true; subject: string; body: string; label: string; key: string; edited: boolean; senderEmail: string; senderName: string | null }
  | { ok: false; message: string };

export function composeEmail(d: ComposeData, leadId: string, offer: ServiceKey, own?: OwnEmail | null): Composed {
  if (!d.lead) return { ok: false, message: "Lead not found." };
  if (!d.boxes.length) return { ok: false, message: "No sending mailbox is connected." };
  const pool = poolFor(offer, d.boxes);
  // The same mailbox for a lead every time (the preview and the form must sign with the same name); an edited
  // email keeps the one it was written from while that mailbox can still send.
  const pinned = (own?.sender ?? "").trim().toLowerCase();
  const box = (pinned ? pool.find((m) => m.email.toLowerCase() === pinned) : undefined) ?? pool[Math.abs(leadId.charCodeAt(0) + leadId.charCodeAt(1)) % pool.length];
  const key = own?.key || makeEmailPicker({ tests: [], winners: d.winners }).pick(offer, "auto").key;
  const filled = emailFor(key, offer, d.lead, { city: d.city, senderName: box.from_name }, d.saved);
  const { email, edited } = applyOverride(filled, own);
  return { ok: true, subject: email.subject, body: email.body, label: email.label, key: email.key, edited, senderEmail: box.email, senderName: box.from_name };
}
