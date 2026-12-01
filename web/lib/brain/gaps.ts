/**
 * brain/gaps.ts — missions that search by the gap we sell into (1 Dec 2026): "No website, good reviews", "Old website,
 * busy", "Good website, no online booking", "Low Google rating". Pure (safe in client components).
 *
 * Inputs:  the mission picked on the Autopilot page (a GapKey, saved in brain_jobs.settings.gap); one lead's stored
 *          facts (Google rating / review count, the AI website check's verdict and its booking check, the segment)
 * Outputs: GAPS (the buttons: label, the text they fill in, what they keep) · cleanGap · gapCheck (keep, or the plain
 *          reason it is left out, "Waiting for the website check" when the check hasn't given a verdict) · applyGap (a
 *          lead that doesn't match gets no channel and that reason, so it is never contacted; the gap's own offer goes
 *          first when the rules allow it) · gapNeedsWebsiteCheck
 * Used by: lib/brain/{rules,jobs,plan,approve,judge}.ts, components/brain/{BrainClient,JobView}.tsx
 *
 * Thresholds (product calls, 1 Dec 2026): good reviews = 10+ Google reviews at 4.0★ or more; busy = 20+ reviews;
 * low rating = under 4.0★ with 10+ reviews (few reviews say little). Never a new offer: a low-rated business is
 * offered whatever the usual rules allow for it (rules.ts allowedMoves).
 */
import { scoreReady } from "@/lib/leads/lead-score";
import { resolveSegment } from "@/lib/segment";
import type { ServiceKey } from "@/lib/email/service-templates";

export type GapKey = "no_site_good_reviews" | "old_site_busy" | "good_site_no_booking" | "low_rating";

export const GOOD_REVIEWS = { minReviews: 10, minRating: 4.0 } as const;
export const BUSY_REVIEWS = 20;
export const LOW_RATING = { below: 4.0, minReviews: 10 } as const;

export interface GapDef {
  key: GapKey;
  /** The button. */
  label: string;
  /** What the button puts in the message box (the operator changes the business type and the place). */
  command: string;
  /** What the mission keeps, in one plain sentence. */
  keeps: string;
  /** It reads the AI website check, so setup ticks that check and it can't be unticked. */
  needsWebsiteCheck: boolean;
  /** The offer that fits the gap, listed first when the rules allow it. */
  offer?: ServiceKey;
}

export const GAPS: readonly GapDef[] = [
  {
    key: "no_site_good_reviews",
    label: "No website, good reviews",
    command: "Find 50 plumbers in Austin, TX with no website but good Google reviews",
    keeps: `Keeps only businesses with no website of their own and ${GOOD_REVIEWS.minReviews}+ Google reviews at ${GOOD_REVIEWS.minRating.toFixed(1)}★ or more.`,
    needsWebsiteCheck: true,
  },
  {
    key: "old_site_busy",
    label: "Old website, busy",
    command: "Find 50 dentists in Miami, FL with an old website and plenty of customers",
    keeps: `Keeps only businesses whose website the AI check calls old, with ${BUSY_REVIEWS}+ Google reviews.`,
    needsWebsiteCheck: true,
  },
  {
    key: "good_site_no_booking",
    label: "Good website, no online booking",
    command: "Find 50 salons in Denver, CO with a good website but no online booking",
    keeps: "Keeps only businesses with a good website that has no online booking (offered AI booking first).",
    needsWebsiteCheck: true,
    offer: "ai_booking",
  },
  {
    key: "low_rating",
    label: "Low Google rating",
    command: "Find 50 restaurants in Phoenix, AZ with a low Google rating",
    keeps: `Keeps only businesses rated under ${LOW_RATING.below.toFixed(1)}★ on Google with ${LOW_RATING.minReviews}+ reviews.`,
    needsWebsiteCheck: false,
  },
];

export function gapDef(key: GapKey | null | undefined): GapDef | null {
  return GAPS.find((g) => g.key === key) ?? null;
}

export function cleanGap(raw: unknown): GapKey | null {
  return typeof raw === "string" && GAPS.some((g) => g.key === raw) ? (raw as GapKey) : null;
}

export function gapNeedsWebsiteCheck(key: GapKey | null | undefined): boolean {
  return gapDef(key)?.needsWebsiteCheck ?? false;
}

/** The lead facts a gap reads (all already stored on the lead). */
export interface GapLead {
  rating: number | null;
  review_count: number | null;
  website_kind?: string | null;
  website_url?: string | null;
  website_review?: { verdict?: string | null; error?: string | null; skipped?: string | null; checks?: { has_booking?: unknown } | null } | null;
  call_segment?: string | null;
  has_website?: boolean | null;
  needs_improvement?: boolean | null;
  signal_type?: string | null;
}

export const WAIT_CHECK = "Waiting for the website check";

export type GapResult = { keep: true } | { keep: false; reason: string; waiting?: true };

const stars = (r: number) => `${(Math.round(r * 10) / 10).toFixed(1)}★`;
const reviewsOf = (l: GapLead) => (typeof l.review_count === "number" && l.review_count > 0 ? l.review_count : 0);

/** Does this lead match the mission's gap? A website gap never guesses: no AI verdict yet = waiting. */
export function gapCheck(key: GapKey, l: GapLead): GapResult {
  const def = gapDef(key);
  if (!def) return { keep: true };
  if (def.needsWebsiteCheck) {
    if (l.signal_type) return { keep: false, reason: "Not the kind of business this mission looks for" };
    const ready = scoreReady(l);
    if (!ready.ready) {
      const why = ready.why === "failed" ? " (it failed: press Check website again on the lead)" : ready.why === "off" ? " (it wasn't run for this lead)" : "";
      return { keep: false, reason: `${WAIT_CHECK}${why}`, waiting: true };
    }
  }
  const seg = resolveSegment(l);
  const n = reviewsOf(l);
  const rating = typeof l.rating === "number" ? l.rating : null;
  switch (key) {
    case "no_site_good_reviews":
      if (seg !== "no_website") return { keep: false, reason: "Already has a website" };
      if (n < GOOD_REVIEWS.minReviews) return { keep: false, reason: `Only ${n} Google review${n === 1 ? "" : "s"} (looking for ${GOOD_REVIEWS.minReviews}+)` };
      if (rating === null || rating < GOOD_REVIEWS.minRating) return { keep: false, reason: rating === null ? "No Google rating" : `Rated ${stars(rating)} (looking for ${GOOD_REVIEWS.minRating.toFixed(1)}★+)` };
      return { keep: true };
    case "old_site_busy":
      if (seg !== "old_website") return { keep: false, reason: seg === "no_website" ? "Has no website of its own" : "Its website is fine" };
      if (n < BUSY_REVIEWS) return { keep: false, reason: `Only ${n} Google review${n === 1 ? "" : "s"} (looking for ${BUSY_REVIEWS}+)` };
      return { keep: true };
    case "good_site_no_booking": {
      if (seg !== "has_website") return { keep: false, reason: seg === "no_website" ? "Has no website of its own" : "Its website is old (not this mission)" };
      const booking = l.website_review?.checks?.has_booking;
      if (booking === true) return { keep: false, reason: "Already takes bookings online" };
      if (booking !== false) return { keep: false, reason: "Couldn't tell if they take bookings online" };
      return { keep: true };
    }
    case "low_rating":
      if (rating === null) return { keep: false, reason: "No Google rating" };
      if (n < LOW_RATING.minReviews) return { keep: false, reason: `Only ${n} Google review${n === 1 ? "" : "s"} (looking for ${LOW_RATING.minReviews}+)` };
      if (rating >= LOW_RATING.below) return { keep: false, reason: `Rated ${stars(rating)} (looking for under ${LOW_RATING.below.toFixed(1)}★)` };
      return { keep: true };
  }
}

/**
 * The mission's rule on top of the usual moves: a lead that doesn't match keeps no channel and is skipped with the
 * reason (so it can't be ticked or contacted); a match keeps its moves, with the gap's own offer first when allowed.
 */
export function applyGap<M extends { offers: ServiceKey[]; channels: string[]; skip: string | null }>(moves: M, key: GapKey | null | undefined, l: GapLead): M {
  if (!key || moves.skip) return moves;
  const r = gapCheck(key, l);
  if (!r.keep) return { ...moves, channels: [], skip: r.reason };
  const offer = gapDef(key)?.offer;
  if (offer && moves.offers.includes(offer)) return { ...moves, offers: [offer, ...moves.offers.filter((o) => o !== offer)] };
  return moves;
}
