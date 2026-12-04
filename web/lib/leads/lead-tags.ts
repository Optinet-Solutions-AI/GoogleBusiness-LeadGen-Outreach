/**
 * leads/lead-tags.ts — three labels on every lead row, from data we already have (1 Dec 2026, operator, from the
 * competitor review: Artra's "Why this match", Maplo's one-line reason):
 *   the gap      — No website / Old website / No online booking / Low rating / Closing down / Exhibitor
 *   reach        — Email ready / Email not checked / Contact form / Phone only / Facebook only / No way to reach
 *   why          — one short line: "No website · 52 reviews at 4.8★", "No mobile layout · 31 reviews at 4.5★"
 * Pure (safe in client components). Nothing is paid or fetched here.
 *
 * Inputs:  a lead's rating, reviews, email + check, phone, website, contact page, social page, source, and the AI
 *          website check's verdict / online-booking flag / first finding
 * Outputs: gapTag · reachTag · whyLine · leadTags
 * Used by: components/LeadsTable.tsx, components/BatchLeadsTables.tsx (via components/leads/LeadTags.tsx),
 *          lib/leads/next-step-line.ts, app/(dashboard)/leads/[id]/page.tsx
 *
 * Claims nothing that wasn't measured: a website the AI hasn't checked gets no gap; "Low rating" needs 10+ reviews.
 */
import { classifyWebsite } from "@/lib/filters";
import type { WebsiteKind } from "@/lib/services/types";

export interface TagLead {
  rating: number | null;
  review_count: number | null;
  email: string | null;
  verification_status: string | null;
  phone: string | null;
  website_url: string | null;
  website_kind: WebsiteKind | null;
  has_website: boolean | null;
  contact_page_url: string | null;
  /** "Facebook" / "Instagram" when we know their social page (lib/leads/social-handoff.ts), else null. */
  social_page: string | null;
  signal_type: string | null;
  /** The AI website check (leads.website_review). */
  verdict: "no_website" | "old_website" | "good_website" | null;
  has_booking: boolean | null;
  /** The check's first finding, in its own words. */
  site_reason: string | null;
}

export type GapKey = "no_website" | "old_website" | "no_booking" | "low_rating" | "closing" | "exhibitor";
export type ReachKey = "email" | "email_unchecked" | "form" | "phone" | "social" | "none";

const LOW_RATING_BELOW = 4.0;
const LOW_RATING_MIN_REVIEWS = 10;
const SENDABLE = new Set(["valid", "likely", "catch-all"]);
const UNCHECKED = new Set(["", "unknown", "unchecked", "pending"]);
const WHY_MAX = 90;
const REASON_MAX = 48;

/** A real website of their own (a Facebook / Instagram page or a directory listing doesn't count). */
function ownSite(l: TagLead): boolean {
  if (!l.website_url) return false;
  const kind = l.website_kind ?? classifyWebsite(l.website_url);
  return kind === "real";
}

function lowRating(l: TagLead): boolean {
  return l.rating != null && l.rating > 0 && l.rating < LOW_RATING_BELOW && (l.review_count ?? 0) >= LOW_RATING_MIN_REVIEWS;
}

export function gapTag(l: TagLead): { key: GapKey; label: string } | null {
  if (l.signal_type === "review_site") return { key: "low_rating", label: "Low rating" };
  if (l.signal_type === "exhibitor") return { key: "exhibitor", label: "Exhibitor" };
  if (l.signal_type) return { key: "closing", label: "Closing down" };
  if (l.verdict === "no_website" || (!l.verdict && !ownSite(l))) return { key: "no_website", label: "No website" };
  if (l.verdict === "old_website") return { key: "old_website", label: "Old website" };
  if (l.verdict === "good_website" && l.has_booking === false) return { key: "no_booking", label: "No online booking" };
  if (l.verdict && lowRating(l)) return { key: "low_rating", label: "Low rating" };
  return null;
}

export function reachTag(l: TagLead): { key: ReachKey; label: string } {
  const status = (l.verification_status ?? "").toLowerCase();
  if (l.email?.trim()) {
    if (SENDABLE.has(status)) return { key: "email", label: "Email ready" };
    if (UNCHECKED.has(status)) return { key: "email_unchecked", label: "Email not checked" };
    // A bad address: fall through to the other ways in.
  }
  if (l.contact_page_url || ownSite(l)) return { key: "form", label: "Contact form" };
  if (l.phone?.trim()) return { key: "phone", label: "Phone only" };
  if (l.social_page) return { key: "social", label: `${l.social_page} only` };
  return { key: "none", label: "No way to reach" };
}

function reviewsText(l: TagLead): string | null {
  const n = l.review_count ?? 0;
  if (n <= 0) return null;
  const stars = l.rating != null && l.rating > 0 ? ` at ${l.rating.toFixed(1)}★` : "";
  return `${n} review${n === 1 ? "" : "s"}${stars}`;
}

function shorten(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim().replace(/[.;:,]+$/, "");
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

export function whyLine(l: TagLead): string {
  const gap = gapTag(l);
  const reviews = reviewsText(l);
  let line: string;
  switch (gap?.key) {
    case "no_website":
      line = `No website · ${reviews ?? "no Google reviews yet"}`;
      break;
    case "old_website":
      line = [l.site_reason ? shorten(l.site_reason, REASON_MAX) : "Old website", reviews].filter(Boolean).join(" · ");
      break;
    case "no_booking":
      line = ["Good website, no online booking", reviews].filter(Boolean).join(" · ");
      break;
    case "low_rating":
      line = l.rating != null && l.rating > 0 ? `Rated ${l.rating.toFixed(1)}★ over ${l.review_count ?? 0} reviews` : "Low rating on a review site";
      break;
    default:
      line = reviews && l.verdict === "good_website" ? `Good website · ${reviews}` : "";
  }
  return shorten(line, WHY_MAX);
}

export function leadTags(l: TagLead): { gap: ReturnType<typeof gapTag>; reach: ReturnType<typeof reachTag>; why: string } {
  return { gap: gapTag(l), reach: reachTag(l), why: whyLine(l) };
}

// ── What happens next (1 Dec 2026, operator: "do this also") ──────────────────────────────────────────────────────

export interface NextLead {
  stage: string | null;
  lifecycle_stage: string | null;
  inbox_status: string | null;
  /** The AI's label on their latest reply (migration 078). */
  reply_category: string | null;
  call_status: string | null;
  seq_status: string | null;
  seq_next_step_at: string | null;
  /** A follow-up date set by hand on the CRM board. */
  next_follow_up_at: string | null;
  /** Emails sent and when the last went (lib/leads/outreach-marks.ts). */
  emails: number;
  last_email_at: string | null;
  /** The newest contact form attempt. */
  form: { status: string; at: string } | null;
}

export type NextKey = "not_contacted" | "contacted" | "follow_up" | "due" | "replied" | "meeting" | "won" | "closed";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "28 Nov" in UTC, so the server and the browser write the same day. */
function day(iso: string | null): string {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : "";
}
const due = (iso: string | null, now: Date) => !!iso && Date.parse(iso) <= now.getTime();

/** One short status: where the lead stands and what is next. The most important thing wins. */
export function nextStep(l: NextLead, now: Date = new Date()): { key: NextKey; label: string } {
  // Never to be contacted again comes first.
  if (l.lifecycle_stage === "unsubscribed" || l.lifecycle_stage === "dnc" || l.reply_category === "stop") return { key: "closed", label: "Opted out" };
  if (l.reply_category === "not_interested") return { key: "closed", label: "Not interested" };
  if (l.stage === "closed_won") return { key: "won", label: "Won" };
  if (l.stage === "closed_lost") return { key: "closed", label: "Lost" };
  if (l.stage === "dead") return { key: "closed", label: "Closed" };
  if (l.stage === "meeting_booked") return { key: "meeting", label: "Meeting booked" };
  if (l.stage === "meeting_done") return { key: "meeting", label: "Meeting done" };

  // They answered.
  const waiting = l.inbox_status === "needs_reply" || (l.stage === "replied" && l.inbox_status !== "done" && l.inbox_status !== "archived");
  if (l.call_status === "qualified") return { key: "replied", label: "Interested on the call: call back" };
  if (l.reply_category === "not_now") return { key: "replied", label: "Not now: try later" };
  if (waiting) {
    if (l.reply_category === "interested") return { key: "replied", label: "Interested: answer them" };
    if (l.reply_category === "question") return { key: "replied", label: "Asked a question" };
    return { key: "replied", label: "Replied: answer them" };
  }
  if (l.stage === "replied") return { key: "replied", label: "Replied" };
  // A no on the call only counts while nothing newer (a meeting, a win, a reply) says otherwise.
  if (l.call_status === "not_interested") return { key: "closed", label: "Said no on the call" };

  // A follow-up planned.
  if (due(l.next_follow_up_at, now)) return { key: "due", label: "Follow-up due" };
  if (l.seq_status === "active" && l.seq_next_step_at) {
    return due(l.seq_next_step_at, now) ? { key: "due", label: "Follow-up due" } : { key: "follow_up", label: `Follow-up ${day(l.seq_next_step_at)}` };
  }

  // Contacted, nothing back yet.
  if (l.emails > 0 && l.last_email_at) return { key: "contacted", label: `Emailed ${day(l.last_email_at)}` };
  if (l.form?.status === "sent") return { key: "contacted", label: `Form sent ${day(l.form.at)}` };
  if (l.call_status === "no_answer") return { key: "contacted", label: "Called, no answer" };
  if (l.call_status === "completed") return { key: "contacted", label: "Called" };
  if (l.call_status === "voicemail") return { key: "contacted", label: "Called, voicemail" };
  if (l.call_status === "bad_number") return { key: "contacted", label: "Called, wrong number" };
  // Reached out some other way (a message on Facebook / Instagram marked sent): still contacted.
  if (l.stage === "outreached") return { key: "contacted", label: "Contacted" };
  return { key: "not_contacted", label: "Not contacted" };
}
