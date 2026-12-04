/**
 * leads/research-review.ts — "AI Lookup" results as reviewable lines, and the swap rules. Pure.
 *
 * Inputs:  the saved research (leads.ai_profile, incl. the operator's decisions) + the lead's current contact fields
 * Outputs: reviewRows → one line per finding with its state (in use / matches / verified / new), removed ones left out;
 *          swapIn → the extra-contacts list after a new main email / phone is chosen (the old one is kept);
 *          verifyAllKeys → the lines Verify all may mark (never email / phone / website);
 *          sameSite / sameAddress / isServiceArea → the matching rules behind "matches" and the "Service area" label
 * Used by: components/leads/ResearchPanel.tsx, components/leads/ContactCard.tsx, lib/leads/research-decide.ts
 *
 * Verify on an email / phone / owner / contact page = "use it": it becomes the lead's main value and the previous
 * one moves to the extra list (never deleted). Verify on any other detail just marks it checked. Remove hides it.
 */
import type { ProfileView } from "./ai-profile-view";
import { hasRealWebsite } from "@/lib/filters";

export type Decision = "verified" | "removed";
export type ResearchView = ProfileView & { decisions?: Record<string, Decision> | null };
export type ReviewKind = "email" | "phone" | "owner" | "contact_page" | "detail";
/** in_use = already the lead's main value; matches = the same thing we already have; verified = operator checked it. */
export type ReviewState = "in_use" | "matches" | "verified" | "new";

export interface ReviewRow {
  key: string;
  kind: ReviewKind;
  label: string;
  /** What "use it" writes (email / phone / URL / owner name). */
  value: string;
  text?: string;
  links?: { label: string; url: string }[];
  state: ReviewState;
}

export interface CurrentContact {
  email: string | null;
  phone: string | null;
  contact_owner_name: string | null;
  contact_page_url: string | null;
  website_url?: string | null;
  address?: string | null;
  review_count?: number | null;
}

export interface OtherContact {
  value: string;
  source: "replaced" | "research" | string;
  added_at: string;
}

const lower = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const sameUrl = (a: string | null | undefined, b: string | null | undefined) =>
  lower(a).replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") === lower(b).replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

/** Phones match on their last 9 digits, so "+1 512 555 0123" and "(512) 555-0123" are the same number. */
export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = digits(a);
  const y = digits(b);
  return !!x && !!y && x.slice(-9) === y.slice(-9);
}

const host = (u: string | null | undefined) => {
  const t = (u ?? "").trim();
  if (!t) return "";
  try {
    return new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};
/** Same site = same hostname, ignoring "www." and the path. */
export function sameSite(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = host(a);
  return !!x && x === host(b);
}
const isHomepage = (u: string) => {
  try {
    return new URL(/^https?:\/\//i.test(u.trim()) ? u.trim() : `https://${u.trim()}`).pathname.replace(/\/+$/, "") === "";
  } catch {
    return false;
  }
};

const ABBREV: Record<string, string> = {
  street: "st", road: "rd", avenue: "ave", drive: "dr", boulevard: "blvd", suite: "ste", highway: "hwy", lane: "ln", court: "ct", place: "pl",
};
const COUNTRY_TAIL = /( usa| united states| australia| uk| united kingdom| canada)+$/;
function addressTokens(a: string | null | undefined): string[] {
  const t = (a ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(COUNTRY_TAIL, "").trim();
  return t ? t.split(" ").map((w) => ABBREV[w] ?? w) : [];
}
/** Same address: the shorter one (3+ words, with a number) is fully inside the longer, after street-word shortening. */
export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = addressTokens(a);
  const y = addressTokens(b);
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 3 && short.some((w) => /\d/.test(w)) && short.every((w) => long.includes(w));
}
/** An address that names an area, not a place: "Serving ...", "Greater ..." / "Metro ..." without a street number, or no number at all. */
export function isServiceArea(text: string | null | undefined): boolean {
  const t = (text ?? "").trim().toLowerCase();
  const streetNo = /(^|\s)\d+[a-z]?\s+[a-z]/;
  return /^(serving|servicing|service area)\b/.test(t) || (/^(greater|metro)\b/.test(t) && !streetNo.test(t)) || !/\d/.test(t);
}

export function reviewRows(p: ResearchView, lead: CurrentContact): ReviewRow[] {
  const d = p.decisions ?? {};
  const rows: ReviewRow[] = [];
  const push = (r: Omit<ReviewRow, "state">, inUse: boolean, matches = false) => {
    if (d[r.key] === "removed") return;
    rows.push({ ...r, state: inUse ? "in_use" : matches ? "matches" : d[r.key] === "verified" ? "verified" : "new" });
  };
  const detail = (key: string, label: string, text: string | null | undefined) => {
    if (text && text.trim()) push({ key, kind: "detail", label, value: text.trim(), text: text.trim() }, false);
  };

  for (const e of p.emails) {
    const note = p.email_notes?.[lower(e)];
    push({ key: `email:${lower(e)}`, kind: "email", label: "Email", value: e, text: note ? `${e} — ${note}` : e }, lower(e) === lower(lead.email));
  }
  for (const ph of p.phones) push({ key: `phone:${digits(ph)}`, kind: "phone", label: "Phone", value: ph, text: ph }, samePhone(ph, lead.phone));
  if (p.owner_name) {
    push(
      { key: "owner", kind: "owner", label: "Owner", value: p.owner_name, text: p.owner_role ? `${p.owner_name} (${p.owner_role})` : p.owner_name },
      lower(p.owner_name) === lower(lead.contact_owner_name),
    );
  }
  if (p.contact_url) {
    push(
      { key: "contact_url", kind: "contact_page", label: "Contact page", value: p.contact_url, links: [{ label: "Open", url: p.contact_url }] },
      sameUrl(p.contact_url, lead.contact_page_url),
      isHomepage(p.contact_url) && (sameSite(p.contact_url, lead.contact_page_url) || sameSite(p.contact_url, lead.website_url)),
    );
  }
  detail("what_they_do", "What they do", p.what_they_do);
  detail("people", "Other people", p.people.map((x) => (x.role ? `${x.name} (${x.role})` : x.name)).join(", "));
  // Results saved before 20 Nov 2026 may hold a social homepage or a dead business.site link: not a website.
  if (p.website && hasRealWebsite(p.website)) {
    push({ key: "website", kind: "detail", label: "Website", value: p.website, links: [{ label: p.website.replace(/^https?:\/\//, "").replace(/\/$/, ""), url: p.website }] }, false, sameSite(p.website, lead.website_url));
  }
  if (p.address && p.address.trim()) {
    const text = p.address.trim();
    push({ key: "address", kind: "detail", label: isServiceArea(text) ? "Service area" : "Address", value: text, text }, false, sameAddress(text, lead.address));
  }
  detail("hours", "Hours", p.hours);
  if (p.socials.length) {
    push({ key: "socials", kind: "detail", label: "Social", value: p.socials.map((s) => s.url).join(" "), links: p.socials.map((s) => ({ label: s.platform, url: s.url })) }, false);
  }
  detail("services", "Services", p.services.join(", "));
  detail("founded", "Founded", p.founded);
  detail("size", "Size", p.size);
  if (p.reviews && p.reviews.trim()) {
    const text = p.reviews.trim();
    const count = lead.review_count ?? 0;
    const nums = [...text.replace(/,/g, "").matchAll(/(\d+)\s+(?:google\s+)?reviews?\b/gi)].map((m) => Number(m[1]));
    push({ key: "reviews", kind: "detail", label: "Reviews", value: text, text }, false, count > 0 && nums.includes(count));
  }
  return rows;
}

/** The lines "Verify all" marks checked: new details, an owner / contact page we have none of. Never email / phone / website. */
export function verifyAllKeys(rows: ReviewRow[], lead: CurrentContact): string[] {
  return rows
    .filter((r) => {
      if (r.state !== "new") return false;
      if (r.kind === "detail") return r.key !== "website";
      if (r.kind === "owner") return !lead.contact_owner_name;
      if (r.kind === "contact_page") return !lead.contact_page_url;
      return false;
    })
    .map((r) => r.key);
}

/**
 * The extra-contacts list after `next` becomes the main value: the old main one goes on top (if any and different),
 * `next` leaves the list, duplicates are dropped, newest first, at most 10.
 */
export function swapIn(
  list: OtherContact[] | null | undefined,
  oldMain: string | null,
  next: string,
  same: (a: string, b: string) => boolean,
  now = new Date().toISOString(),
): OtherContact[] {
  const out: OtherContact[] = [];
  if (oldMain && oldMain.trim() && !same(oldMain, next)) out.push({ value: oldMain.trim(), source: "replaced", added_at: now });
  for (const o of list ?? []) {
    if (!o?.value || same(o.value, next) || out.some((x) => same(x.value, o.value))) continue;
    out.push(o);
  }
  return out.slice(0, 10);
}

export const sameEmailValue = (a: string, b: string) => lower(a) === lower(b);
