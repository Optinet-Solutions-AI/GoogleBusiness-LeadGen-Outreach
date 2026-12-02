/**
 * photo-pick.ts — decide which of a business's pictures go on its sample site, and where (2 Dec 2026, operator:
 * "be more intelligent in creating sample websites, some of the images don't fit").
 *
 * Each picture comes with what the AI says it is (a photo of their work, their team, a logo, a "Now hiring" graphic…)
 * and its real size. Only real photos are used; logos, signs, flyers, awards and screenshots never are. The big top
 * picture must be wide and sharp; gallery pictures must not be tiny; nothing repeats. Too few good photos = fewer
 * tiles, never filler.
 *
 * Inputs:  PhotoItem[] (url, AI label, size), the AI's preferred top picture
 * Outputs: { hero, ordered } — ordered[0] is the top picture when one qualifies
 * Used by: lib/services/photo-selector.ts (pure; tests in photo-pick.test.ts)
 */

/** What a picture shows. The first group may go on a site; the rest never do. */
export const PHOTO_KINDS = [
  "work", // a job they did / their product (a fitted unit, a finished kitchen, a dish)
  "team", // their people, posed
  "vehicle", // their van / truck
  "storefront", // outside of their shop / office
  "interior", // inside their shop / office
  "logo",
  "sign", // a sign or lettering close-up
  "graphic", // flyer, "Now hiring", promo banner, anything mostly text
  "award", // badge, certificate, "Best of" seal
  "screenshot", // a screen, app, document, receipt
  "other", // anything unprofessional or unrelated
] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

const SITE_KINDS: ReadonlySet<PhotoKind> = new Set(["work", "team", "vehicle", "storefront", "interior"]);
/** The big top picture: a busy close-up of a van's lettering or a person reads badly behind a headline. */
const HERO_KINDS: ReadonlySet<PhotoKind> = new Set(["work", "storefront", "interior", "vehicle"]);

/** Top picture: at least this wide, and wider than tall by this much (it's shown full width). */
export const HERO_MIN_WIDTH = 1000;
export const HERO_MIN_RATIO = 1.2;
/** Gallery: the short side must be at least this, or it's blown up and blurry. */
export const GALLERY_MIN_SIDE = 400;
/** Gallery: very long strips (banners, headers) crop badly in any tile. */
export const GALLERY_MAX_RATIO = 2.4;

export interface PhotoItem {
  url: string;
  /** null = the AI didn't label it (its call failed): judged on size alone. */
  kind: PhotoKind | null;
  /** The AI said keep it (sharp, well framed, nothing embarrassing). null = not judged. */
  keep: boolean | null;
  /** 0–100, how good it looks; null = not judged. */
  quality: number | null;
  /** Real size; null = couldn't be read (kept, but never the top picture). */
  w: number | null;
  h: number | null;
}

const ratio = (p: PhotoItem) => (p.w && p.h ? p.w / p.h : null);

export function usable(p: PhotoItem): boolean {
  if (p.keep === false) return false;
  if (p.kind && !SITE_KINDS.has(p.kind)) return false;
  if (p.w && p.h) {
    if (Math.min(p.w, p.h) < GALLERY_MIN_SIDE) return false;
    const r = Math.max(p.w, p.h) / Math.min(p.w, p.h);
    if (r > GALLERY_MAX_RATIO) return false;
  }
  return true;
}

export function heroWorthy(p: PhotoItem): boolean {
  if (!usable(p)) return false;
  if (p.kind && !HERO_KINDS.has(p.kind)) return false;
  const r = ratio(p);
  return r !== null && (p.w ?? 0) >= HERO_MIN_WIDTH && r >= HERO_MIN_RATIO;
}

export interface Arranged {
  /** The top picture, or "" when no picture is good enough (the design then shows its own background). */
  hero: string;
  /** hero first (when there is one), then the gallery, best first, no repeats. */
  ordered: string[];
}

export function arrangePhotos(items: PhotoItem[], aiHero?: string | null): Arranged {
  const seen = new Set<string>();
  const good = items.filter((p) => {
    if (!p.url || seen.has(p.url)) return false;
    seen.add(p.url);
    return usable(p);
  });
  // Best first: the AI's quality, then size; an unjudged picture keeps its place.
  const score = (p: PhotoItem) => (p.quality ?? 50) * 10_000 + Math.min(p.w ?? 0, 4000);
  const sorted = good
    .map((p, i) => ({ p, i }))
    .sort((a, b) => score(b.p) - score(a.p) || a.i - b.i)
    .map((x) => x.p);
  const aiPick = sorted.find((p) => p.url === aiHero && heroWorthy(p));
  const hero = aiPick ?? sorted.find(heroWorthy) ?? null;
  const rest = sorted.filter((p) => p !== hero).map((p) => p.url);
  return hero ? { hero: hero.url, ordered: [hero.url, ...rest] } : { hero: "", ordered: rest };
}
