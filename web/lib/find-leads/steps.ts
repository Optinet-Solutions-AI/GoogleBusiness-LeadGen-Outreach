/**
 * find-leads/steps.ts — the Find leads form's four screens (1 Dec 2026, operator: "I don't want a long scrollbar"):
 * Source → Search → AI & next step → Start. Pure (safe in client components).
 *
 * Inputs:  the form's state (source, niche, the list, review-site fields, Autopilot choice, city)
 * Outputs: FL_STEPS · firstStep · searchReady (may the Search screen move on) · startRefusal (why Start is refused,
 *          in plain words) · wouldLoseWork (a click outside asks first)
 * Used by: components/NewBatchModal.tsx
 */

export type FlSource = "local" | "closing" | "exhibitors" | "reviews" | "list";

export const FL_STEPS = [
  { key: "source", label: "Source" },
  { key: "search", label: "Search" },
  { key: "work", label: "AI & next step" },
  { key: "start", label: "Start" },
] as const;

export const LAST_STEP = FL_STEPS.length - 1;

/** A form filled in for you (Describe it instead, a gap button, a list) opens on Search, so you check what was read. */
export function firstStep(prefilled: boolean): number {
  return prefilled ? 1 : 0;
}

export function searchReady(i: {
  source: FlSource;
  niche: string;
  list?: { ready: boolean; uploading: boolean };
  reviews?: { site: "trustpilot" | "tripadvisor"; category: string; city: string; minRating: number; maxRating: number };
}): boolean {
  switch (i.source) {
    case "list":
      return !!i.list?.ready && !i.list.uploading;
    case "reviews": {
      const r = i.reviews;
      if (!r || r.maxRating < r.minRating) return false;
      return r.site === "trustpilot" ? !!r.category.trim() : !!r.city.trim();
    }
    case "closing":
    case "exhibitors":
      return true;
    default:
      return !!i.niche.trim();
  }
}

/** Why Start can't go yet, or null. (The server checks again; this just says it before anyone presses.) */
export function startRefusal(i: { autopilot: boolean; list: boolean; anyNiche: boolean; city: string; needsCity?: string }): string | null {
  // A directory source (Yelp) searches one city (2 Dec 2026).
  if (i.needsCity && !i.list && !i.city.trim()) return `${i.needsCity} needs a city. Add one on Search.`;
  if (!i.autopilot || i.list) return null;
  if (i.anyNiche) return "Autopilot needs one kind of business. Pick a niche on Search.";
  if (!i.city.trim()) return "Autopilot needs a city. Add one on Search.";
  return null;
}

/** Closing would throw something away: a choice made, a form filled in from words, or a list already read. */
export function wouldLoseWork(i: { changed: boolean; prefilled: boolean; listRead: boolean }): boolean {
  return i.changed || i.prefilled || i.listRead;
}
