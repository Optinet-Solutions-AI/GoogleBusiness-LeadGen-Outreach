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
 * Used by: components/LeadsTable.tsx, components/BatchLeadsTables.tsx (via components/leads/LeadTags.tsx)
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
