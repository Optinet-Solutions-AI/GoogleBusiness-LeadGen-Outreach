/**
 * photo-selector.ts — pick the pictures for a lead's sample site: which one goes at the top, which go in the gallery,
 * which are left out, and whether the logo really is theirs.
 *
 * Since 2 Dec 2026 (operator: "some of the images don't fit"): every picture (up to 12, Google Maps + their own site)
 * is measured for free (real width / height) and labelled by ONE Gemini call (work / team / van / logo / sign /
 * "Now hiring" graphic / award / screenshot…). lib/sample-site/photo-pick.ts places them: logos, signs, flyers,
 * awards and screenshots never go on the site, the top picture must be wide and sharp, tiny pictures and banner
 * strips are dropped, nothing repeats. When Gemini fails, size alone decides. Niche stock only pads the general
 * (Astro) design, as before; the focus-niche designs pass an empty stock pool (real photos only).
 *
 * Inputs:  lead identity, niche, real-photo URLs, stock pool, the lead's logo
 * Outputs: { hero ("" = none good enough), ordered_photos, vision_score, source, logo_ok }
 * Used by: lib/pipeline/stage-3-generate.ts (caches hero + order on the lead so this runs once per lead)
 */
import { judgeSitePhotos } from "./gemini";
import { getLogger } from "../logger";
import type { NicheKey } from "../niche";
import { imageSize } from "../sample-site/image-dims";
import { arrangePhotos, PHOTO_KINDS, type PhotoItem, type PhotoKind } from "../sample-site/photo-pick";

const log = getLogger("photo-selector");
const TOTAL_PHOTOS = 6;
/** Most pictures shown to Gemini (Google gives ~8–10, their site adds a few). */
export const MAX_CANDIDATES = 12;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_BYTES = 8 * 1024 * 1024;

export interface PhotoSelectorInput {
  lead: { id: string; business_name: string; category: string | null };
  niche: NicheKey;
  realPhotos: string[];
  stockPool: string[];
  /** The lead's logo, checked against its name in the same Gemini call. */
  logo?: string | null;
}

export interface PhotoSelectorOutput {
  /** "" when no picture is good enough for the top of the page. */
  hero: string;
  ordered_photos: string[];
  vision_score: number;
  source: "vision" | "size-only" | "no-real-photos";
  /** false = the logo belongs to someone else / isn't a logo: show the name as text. null = not checked. */
  logo_ok: boolean | null;
}

async function measure(url: string): Promise<{ w: number; h: number } | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: "follow" });
    if (!r.ok) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) return null;
    return imageSize(buf);
  } catch {
    return null;
  }
}

const asKind = (k: string): PhotoKind | null => ((PHOTO_KINDS as readonly string[]).includes(k) ? (k as PhotoKind) : null);

/** Pad the gallery with stock (general design only); the top picture is never stock. */
function padWithStock(ordered: string[], stock: string[]): string[] {
  const out = [...ordered];
  for (const u of stock) {
    if (out.length >= TOTAL_PHOTOS) break;
    if (!out.includes(u)) out.push(u);
  }
  return out;
}

export async function selectPhotos(input: PhotoSelectorInput): Promise<PhotoSelectorOutput> {
  const urls = Array.from(new Set(input.realPhotos.filter((u) => /^https?:\/\//.test(u)))).slice(0, MAX_CANDIDATES);
  if (urls.length === 0) {
    const ordered = padWithStock([], input.stockPool);
    return { hero: ordered[0] ?? "", ordered_photos: ordered, vision_score: 0, source: "no-real-photos", logo_ok: null };
  }

  const [sizes, judged] = await Promise.all([
    Promise.all(urls.map(measure)),
    judgeSitePhotos({ business_name: input.lead.business_name, niche: input.niche, urls, logo: input.logo }).catch(
      (err) => {
        log.warn({ lead_id: input.lead.id, err: String(err).slice(0, 200) }, "photos.judge_failed");
        return null;
      },
    ),
  ]);

  const items: PhotoItem[] = urls.map((url, n) => {
    const j = judged?.photos?.find((x) => x.n === n);
    return {
      url,
      kind: j ? asKind(j.kind) : null,
      keep: j ? j.keep : null,
      quality: j ? Math.max(0, Math.min(100, j.quality)) : null,
      w: sizes[n]?.w ?? null,
      h: sizes[n]?.h ?? null,
    };
  });
  const aiHero = judged && judged.hero >= 0 ? urls[judged.hero] ?? null : null;
  const arranged = arrangePhotos(items, aiHero);
  const ordered = padWithStock(arranged.ordered, input.stockPool).slice(0, Math.max(TOTAL_PHOTOS, arranged.ordered.length));
  const heroItem = items.find((i) => i.url === arranged.hero);

  log.info(
    {
      lead_id: input.lead.id,
      candidates: urls.length,
      kept: arranged.ordered.length,
      hero: !!arranged.hero,
      dropped: items.filter((i) => !arranged.ordered.includes(i.url)).map((i) => i.kind ?? `${i.w}x${i.h}`),
      logo_ok: judged?.logo_ok ?? null,
    },
    "photos.arranged",
  );
  return {
    hero: arranged.hero,
    ordered_photos: ordered,
    vision_score: heroItem?.quality ?? 0,
    source: judged ? "vision" : "size-only",
    logo_ok: typeof judged?.logo_ok === "boolean" ? judged.logo_ok : null,
  };
}

/** Saved in leads.hero_photo_url when no picture is good enough for the top, so a rebuild doesn't ask again. */
export const NO_HERO = "none";
