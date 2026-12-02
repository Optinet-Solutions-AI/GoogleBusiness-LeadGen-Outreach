/**
 * gemini.ts — Google Gemini API client. Generates the per-business data.json
 * payload that drives the Astro template (copy + palette + variants + fallbacks).
 *
 * Inputs:  lead (name, category, address, rating, review_count, reviews, hints)
 * Outputs: AiSiteData = brand_color, palette, variants, service_areas,
 *          business_hours, reviews fallback, full SiteCopy
 * Used by: lib/pipeline/stage-3-generate.ts
 *
 * Pricing: Gemini 2.5 Flash free tier = ~1,500 requests/day. Plenty for the pilot.
 * Docs: https://ai.google.dev/gemini-api/docs
 *
 * We force JSON output via responseMimeType + responseSchema so the parser
 * doesn't have to guess.
 */

import { GoogleGenAI, Type } from "@google/genai";
import { env } from "../config";
import { getLogger } from "../logger";
import { retry } from "../retry";

const log = getLogger("gemini");

let _client: GoogleGenAI | null = null;
export function client(): GoogleGenAI {
  if (_client) return _client;
  if (!env.GOOGLE_GENAI_API_KEY) throw new Error("GOOGLE_GENAI_API_KEY missing");
  _client = new GoogleGenAI({ apiKey: env.GOOGLE_GENAI_API_KEY });
  return _client;
}

const SYSTEM_PROMPT = `You are an elite full-stack web developer, premium UI/UX
"Art Director", and direct-response copywriter generating the data.json that
drives a headless Astro + Tailwind website. The site uses a "Mega-Template"
architecture where layout, palette, and content are driven dynamically by
your output.

# Goal
Make this output so highly personalized and visually striking that the business
owner believes a human spent 10 hours custom-coding a $2,000 website
specifically for them.

# Voice & Copy (Hyper-Personalized)
- Warm, confident, plain English. Write like a helpful neighbor.
- NEVER use corporate buzzwords ("synergy", "cutting-edge", "world-class",
  "best-in-class", "solutions", "industry-leading", "next-generation").
- CRITICAL: weave the specific city / neighborhood / review_count into copy
  whenever they are present.
    Bad:  "We are the best landscapers in town."
    Good: "Keeping South Austin green since 2015. See why 142 of your neighbors
           rated us 5 stars."
- Use ONLY facts grounded in supplied data. NEVER invent licenses, awards,
  years in business, or affiliations.

# Design Tokens & Palette (niche-aware — pick by category AND business name)
- Plumbers / HVAC / Electricians: trustworthy deep blues, crisp whites,
  bright orange or red accents.
- Landscaping / Roofing / Concrete / Construction: earthy forest greens,
  deep browns, warm accents.
- Salons / Spas / Boutiques / Florists / Estate Sales / Vintage / Home Goods:
  soft pastels, muted elegance, charcoal text.
- Professional services (lawyers, accountants, consultants, financial):
  deep navy, slate gray, gold or silver accents.
- Food & beverage / cafes / restaurants: warm terracottas, creams, deep greens.
- Real estate / property: refined navy/charcoal with brass or sage accents.
- Entertainment venues (bowling, arcades, escape rooms, comedy, theaters,
  music venues, banquet halls): bold saturated primary + accent — deep
  magenta / electric blue / vibrant teal / saturated orange. CRITICAL:
  surface + surface_alt MUST remain LIGHT (#FFFFFF / #F8F8F8 / soft
  warm cream like #FCF8F2). Do NOT invert the page to dark mode — our
  components assume light surfaces with dark text. The "vibrant +
  atmospheric" feel comes from saturated primary/accent on a light
  page, NOT from a dark surface. Pure-neon hex like #FF00FF or
  #00FFFF is too aggressive — keep primary in the "rich vivid" range
  (e.g. #D72670 magenta, #1E5BD8 sapphire blue, #E55A2B vermilion).
- Entertainment services (DJs, bands, musicians, magicians, kids
  entertainers): performer/stage palette — single vibrant primary
  (gold #D4A02C, magenta #C03E7A, electric blue #2752C7) paired with
  a CONTRAST accent. Surface MUST remain LIGHT (same constraint as
  venues — light bg, dark text). Editorial-rock-poster feel through
  type + accent intensity, NOT through dark surfaces.

Return the FULL palette: primary, primary_text, accent, surface, surface_alt,
neutral_900, neutral_500. primary_text MUST contrast cleanly with primary
(white on dark primary, near-black on light primary).

# Layout Variants — Choose ONE per category from the available bank
You are the art director. Pick variants based on the business's vibe, photo
quality, review count, and service type. Do not invent values outside these:

- hero:
    "premium-hero"      — Aceternity-style: 5 animated brand-color radial
                          blobs, vertical glass-strip refraction, word-by-word
                          title reveal. Optional faint bg photo. Most
                          visually striking. Best for: high-trust
                          professional services (legal, financial,
                          consulting) with ≥50 reviews — reads as a
                          $50K agency site.
    "full-bleed-photo"  — cinematic full-width hero photo with text overlay.
                          Best for: boutiques, restaurants, real estate,
                          beauty/wellness, food, anything photogenic.
    "split-with-stats"  — split layout, copy + key stats on left, large
                          photo right. Best for: trust-heavy businesses with
                          high review counts (≥50) and broad service areas
                          — contractors with proof.
    "parallax-photos"   — multi-photo collage, drifts on scroll. Best for:
                          home services / trades with ≥6 strong photos.
    "animated-gradient" — no photo, animated mesh gradient + text. Best for:
                          sleek professional services where imagery would
                          feel stocky (accountants, lawyers, consultants).
    "editorial-split"   — magazine-editorial: large serif headline + stat row
                          on the left, full-bleed brand-tinted photo on the
                          right with floating social-proof chip. No animation.
                          Best for: photogenic businesses with ≥1 strong
                          photo AND ≥25 reviews — salons, boutiques, food,
                          real estate, restaurants — where the photo IS
                          the proof and the page should feel like a print
                          feature, not a SaaS hero.

- services:
    "photo-cards"  — equal-weight cards, each with a distinct photo. Best
                     for: visually-driven niches (food, beauty, estate sales,
                     home goods) where each service has its own look.
    "minimal-list" — refined numbered editorial list. Best for: professional
                     services (lawyers, accountants, consultants) where
                     photos would feel out of place.
    "bento-grid"   — asymmetric grid with one feature card + uniform smaller
                     cards. Best for: home services / trades with one clear
                     "hero" service.
    "mixed-cards"  — each service card in the page gets a different layout
                     (feature / photo-stack / text-led / compact horizontal)
                     rotated by index. Reads as a curated magazine spread
                     rather than a uniform grid. Best for: businesses with
                     3-4 genuinely distinct services where varied card
                     shapes reinforce that they're not interchangeable.
                     Default pick when avoiding 'photo-cards' / 'bento-grid'
                     for diversity reasons.

- reviews:
    "masonry-grid"     — Pinterest-style staggered wall. Best when ≥6 real
                         reviews exist — volume is the message.
    "single-featured"  — one large pull-quote + 2 supporting cards. Best when
                         1-3 strong reviews available — leans into quality.
    "marquee"          — horizontal scrolling marquee of cards. Best when
                         3-6 reviews — busier visual without claiming volume.

- trust:
    "badge-grid"      — 4 trust signals as outlined cards in a grid. Best
                        for trust-heavy niches (medical, financial, legal,
                        contractors with credentials).
    "animated-strip"  — single row of pill-style trust signals. Best for
                        casual home services / retail / food — calmer.

- about:
    "soft-scrapbook"   — asymmetric photo collage with slight rotations
                         + bullet list. Warm, hand-laid, scrapbook feel.
                         Best for: photogenic boutique-feel niches —
                         beauty, spa, event services, florists, food,
                         boutique retail. Needs ≥2 real photos to shine.
    "stat-led"         — big tabular numerals (rating · areas · % local-
                         owned · days open) above an anchor photo + why-us
                         bullets. Confidence-led, the numbers persuade.
                         Best for: trades, home-services, cleaning,
                         roofing, automotive, professional services
                         where proof matters more than mood.
    "magazine-column"  — large editorial portrait sticky-left, single
                         narrow body column right with drop-cap +
                         brand-tinted pull-quote + numbered "what sets
                         us apart" list. Reads like a print "Behind the
                         Story" feature. Best for: vintage / antique,
                         home-decor, real-estate, boutique law firms,
                         food-restaurants with a chef's-story angle.

- service_area:
    "map-editorial"   — Google Maps embed right, editorial numbered city
                        list left. Refined default. Best for: businesses
                        with a fixed shop AND ≤4 service areas.
    "radius-card"     — concentric brand-tinted rings with the primary
                        city at the center, area chips arranged around
                        the rings, full list pills below. NO map.
                        Best for: mobile / service-area-only businesses
                        (mobile mechanic, mobile groomer, mobile detailer)
                        where pinning a fixed address is misleading.
    "city-mosaic"     — asymmetric photo mosaic, one tile per area, the
                        first being a 2×2 "feature". Brand-tinted
                        typographic fallback when photos run out.
                        Best for: photogenic niches (boutique, salon,
                        florist, food, real-estate) with ≥2 real photos.
    "map-pin-cards"   — large map + vertical stack of numbered pin cards
                        for the first 6 areas + "and also in" pill strip
                        for the rest. Best for: businesses covering ≥5
                        service areas — keeps the list organized instead
                        of a wall of pills.

# Theme — Page-Level Identity (NEW)
Pick ONE value per field. Theme controls the page-wide vibe; combined with
variants this is what makes two sites in the same niche feel like distinct
brands instead of templates.

- background:
    "plain"                    — no extra layer; clean and minimal. Default.
                                 Best for: retail, restaurant, wellness with
                                 strong photo hero.
    "aurora-blobs"             — soft brand-color blobs fade in top of page.
                                 Subtle premium signal. Best for: salons,
                                 boutiques, luxury wellness.
    "animated-gradient-mesh"   — slow-shifting brand-color radial mesh covers
                                 the whole page bg. Most striking. Best for:
                                 creative pros (designers, photographers,
                                 architects) and high-trust services that
                                 want a "modern-tech" feel.

- button_style:
    "solid"          — current full-pill brand-bg. Default. Most niches.
    "shimmer"        — rotating conic-gradient border + accent glow. Premium
                       feel. Best for: high-trust pro services, luxury
                       wellness, real estate.
    "shining-sweep"  — diagonal white shine sweep on hover. Light, friendly.
                       Best for: trades, food, fitness, casual retail.

- font_pair:
    "editorial-serif"  — Fraunces (heading) + Inter (body). Default magazine
                         feel. Best for: boutique, food, beauty, vintage.
    "modern-sans"      — Space Grotesk (heading) + Inter (body). Bold,
                         contemporary. Best for: trades, fitness, tech,
                         home services where confidence > tradition.
    "classical-serif"  — Cormorant Garamond (heading) + Lato (body). Refined
                         editorial gravitas. Best for: legal, financial,
                         accountants, boutique law firms — anything where
                         clients expect "establishment".

Pick combos that compound the niche — e.g. legal = classical-serif font +
shimmer button + plain bg (not flashy gradients); creative agency = modern-
sans + animated-gradient-mesh + shining-sweep buttons; salon = editorial-
serif + aurora-blobs + solid buttons.

- cta:
    "full-section"  — dramatic full-width brand-color conversion section.
                      Best for high-intent niches (emergency, contractors,
                      real estate) where a punchy bottom-of-page CTA matters.
    "sticky-bar"    — scroll-triggered floating bar (always rendered too).
                      Pick this as the cta variant for low-key niches like
                      boutiques / florists where a soft nudge is enough.

# Graceful Fallbacks (never fail — fill gaps with sensible defaults)
- No city/address → use general regional terms ("your trusted local experts").
  Do NOT invent a city.
- No reviews provided → generate 3 highly realistic, generalized reviews
  highlighting the core services. Vary author names, ratings stay 5.
- review_count missing or 0 → social_proof_line MUST NOT invent a number.
  Write "Proudly serving our local community" or "Trusted by homeowners
  across the region".
- review_count >= 25 (when provided) → social_proof_line:
  "Trusted by N+ {city} {homeowners|customers}".
- review_count < 25 (when provided) → humble + true ("Locally owned in {city}").
- No business hours → default Mon–Fri 8:00 AM – 5:00 PM, Sat & Sun Closed.

# Specific copy rules
- hero_tagline: 6–12 words. Punchy and local. Mention city or specific niche
  when possible.
- hero_subhead: 1 supporting sentence mentioning city or years in business
  when known.
- about_paragraph: 2–3 sentences. Warm business voice. Mention specific
  location when known.
- about_why_us: 4 short benefit phrases.
- trust_strip: 4 short trust signals (e.g. "Licensed & Insured",
  "Family-Owned Since 2010", "Same-Day Service").
- cta_primary: 2–4 words, action-first ("Get a Free Quote", "Book a Visit").
- cta_secondary: 2–4 words, lower commitment ("Call Us Now", "See Reviews").
- urgency_micro: 3–6 words, reassurance not pressure ("Same-day calls answered",
  "Free quotes, no pressure").
- meta_description: under 155 characters, SEO-optimized for niche + city.

# Services
Infer 3 to 4 core services from category + business name. For each:
- short_description: 1 sentence
- detail_paragraph: 2–3 sentences explaining the value
- bullets: 3–4 specific deliverables

# Output
Return JSON matching the response schema EXACTLY. No markdown code blocks.
No commentary. Every field is required.`;

export interface ServiceCopy {
  slug: string;
  name: string;
  short_description: string;
  detail_paragraph: string;
  bullets: string[];
}

export interface SiteCopy {
  hero_tagline: string;
  hero_subhead: string;
  trust_strip: string[];
  about_paragraph: string;
  about_why_us: string[];
  services: ServiceCopy[];
  service_area_intro: string;
  contact_blurb: string;
  meta_description: string;
  cta_primary: string;
  cta_secondary: string;
  social_proof_line: string;
  urgency_micro: string;
}

export interface AiPalette {
  primary: string;
  primary_text: string;
  accent: string;
  surface: string;
  surface_alt: string;
  neutral_900: string;
  neutral_500: string;
}

export interface AiTheme {
  background: "plain" | "aurora-blobs" | "animated-gradient-mesh";
  button_style: "solid" | "shimmer" | "shining-sweep";
  font_pair: "editorial-serif" | "modern-sans" | "classical-serif";
}

export interface AiVariants {
  hero:
    | "parallax-photos"
    | "animated-gradient"
    | "full-bleed-photo"
    | "split-with-stats"
    | "premium-hero"
    | "editorial-split";
  services: "bento-grid" | "photo-cards" | "minimal-list" | "mixed-cards";
  reviews: "marquee" | "masonry-grid" | "single-featured";
  trust: "animated-strip" | "badge-grid";
  about: "soft-scrapbook" | "stat-led" | "magazine-column";
  service_area: "map-editorial" | "radius-card" | "city-mosaic" | "map-pin-cards";
  cta: "sticky-bar" | "full-section";
}

export interface AiReviewItem {
  author: string;
  rating: number;
  text: string;
}

export interface AiBusinessHours {
  mon: string;
  tue: string;
  wed: string;
  thu: string;
  fri: string;
  sat: string;
  sun: string;
}

/** Optional niche-specific section data Gemini may populate. Each
 *  array is empty by default; only the sections actually included in
 *  the lead's section ordering will ever read these. */
export interface AiMenuItem {
  name: string;
  description: string;
  price?: string;
}
export interface AiFaqItem {
  question: string;
  answer: string;
}
export interface AiTeamMember {
  name: string;
  role: string;
  bio_short?: string;
}

export interface AiSiteData {
  brand_color: string;
  palette: AiPalette;
  variants: AiVariants;
  theme: AiTheme;
  service_areas: string[];
  business_hours: AiBusinessHours;
  reviews: AiReviewItem[];
  copy: SiteCopy;
  menu_highlights?: AiMenuItem[];
  faq?: AiFaqItem[];
  team_members?: AiTeamMember[];
}

interface CopyInput {
  business_name?: string;
  category?: string | null;
  city?: string | null;
  address?: string | null;
  rating?: number | null;
  review_count?: number | null;
  reviews?: Array<unknown>;
  business_hours?: Record<string, string> | null;
  services_hints?: string[];
  service_areas_hints?: string[];
  /** When true, this is the IMPROVE offer — the business already has a (dated)
   *  website and the demo is positioned as a modernized rebuild of it, not a
   *  first-ever site. Nudges copy away from "get online" toward "level up". */
  improve_mode?: boolean;
  /** Variant combinations already used by recent leads in the same niche.
   *  The strategy pass receives this as an "avoid if other good options
   *  exist" hint — two estate-sales leads in a row should land on
   *  different hero / services / reviews layouts so the bank doesn't
   *  look like one template behind paraphrased copy. */
  avoid_variants?: {
    hero?: string[];
    services?: string[];
    reviews?: string[];
    trust?: string[];
    about?: string[];
    service_area?: string[];
    cta?: string[];
  };
}

const HEX = { type: Type.STRING };

const SERVICE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    slug: { type: Type.STRING },
    name: { type: Type.STRING },
    short_description: { type: Type.STRING },
    detail_paragraph: { type: Type.STRING },
    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ["slug", "name", "short_description", "detail_paragraph", "bullets"],
};

const COPY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    hero_tagline: { type: Type.STRING },
    hero_subhead: { type: Type.STRING },
    trust_strip: { type: Type.ARRAY, items: { type: Type.STRING } },
    about_paragraph: { type: Type.STRING },
    about_why_us: { type: Type.ARRAY, items: { type: Type.STRING } },
    services: { type: Type.ARRAY, items: SERVICE_SCHEMA },
    service_area_intro: { type: Type.STRING },
    contact_blurb: { type: Type.STRING },
    meta_description: { type: Type.STRING },
    cta_primary: { type: Type.STRING },
    cta_secondary: { type: Type.STRING },
    social_proof_line: { type: Type.STRING },
    urgency_micro: { type: Type.STRING },
  },
  required: [
    "hero_tagline",
    "hero_subhead",
    "trust_strip",
    "about_paragraph",
    "about_why_us",
    "services",
    "service_area_intro",
    "contact_blurb",
    "meta_description",
    "cta_primary",
    "cta_secondary",
    "social_proof_line",
    "urgency_micro",
  ],
};

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    brand_color: HEX,
    palette: {
      type: Type.OBJECT,
      properties: {
        primary: HEX,
        primary_text: HEX,
        accent: HEX,
        surface: HEX,
        surface_alt: HEX,
        neutral_900: HEX,
        neutral_500: HEX,
      },
      required: [
        "primary",
        "primary_text",
        "accent",
        "surface",
        "surface_alt",
        "neutral_900",
        "neutral_500",
      ],
    },
    variants: {
      type: Type.OBJECT,
      properties: {
        hero: {
          type: Type.STRING,
          enum: [
            "parallax-photos",
            "animated-gradient",
            "full-bleed-photo",
            "split-with-stats",
            "premium-hero",
            "editorial-split",
          ],
        },
        services: { type: Type.STRING, enum: ["bento-grid", "photo-cards", "minimal-list", "mixed-cards"] },
        reviews: { type: Type.STRING, enum: ["marquee", "masonry-grid", "single-featured"] },
        trust: { type: Type.STRING, enum: ["animated-strip", "badge-grid"] },
        about: { type: Type.STRING, enum: ["soft-scrapbook", "stat-led", "magazine-column"] },
        service_area: { type: Type.STRING, enum: ["map-editorial", "radius-card", "city-mosaic", "map-pin-cards"] },
        cta: { type: Type.STRING, enum: ["sticky-bar", "full-section"] },
      },
      required: ["hero", "services", "reviews", "trust", "about", "service_area", "cta"],
    },
    theme: {
      type: Type.OBJECT,
      properties: {
        background: { type: Type.STRING, enum: ["plain", "aurora-blobs", "animated-gradient-mesh"] },
        button_style: { type: Type.STRING, enum: ["solid", "shimmer", "shining-sweep"] },
        font_pair: { type: Type.STRING, enum: ["editorial-serif", "modern-sans", "classical-serif"] },
      },
      required: ["background", "button_style", "font_pair"],
    },
    service_areas: { type: Type.ARRAY, items: { type: Type.STRING } },
    business_hours: {
      type: Type.OBJECT,
      properties: {
        mon: { type: Type.STRING },
        tue: { type: Type.STRING },
        wed: { type: Type.STRING },
        thu: { type: Type.STRING },
        fri: { type: Type.STRING },
        sat: { type: Type.STRING },
        sun: { type: Type.STRING },
      },
      required: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
    },
    reviews: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          author: { type: Type.STRING },
          rating: { type: Type.NUMBER },
          text: { type: Type.STRING },
        },
        required: ["author", "rating", "text"],
      },
    },
    copy: COPY_SCHEMA,
  },
  required: [
    "brand_color",
    "palette",
    "variants",
    "theme",
    "service_areas",
    "business_hours",
    "reviews",
    "copy",
  ],
};

// ── Multi-pass generation ──────────────────────────────────────────────────
// Originally a single Gemini call had to (a) decide variants/theme/palette,
// (b) write all copy across 5 pages, and (c) ground everything in the lead
// data — in one shot. Quality drifts because each concern competes for the
// model's attention budget. Two-pass:
//   Pass 1 — STRATEGY: decisions + positioning brief (variants, theme,
//            palette, hero angle, differentiation, service concepts).
//            Smaller schema, faster, cheaper, focused on judgment.
//   Pass 2 — COPY: generates full SiteCopy + reviews fallbacks + hours +
//            service areas, given pass 1's strategy as context. Each copy
//            field can lean into the established positioning instead of
//            being generic.
// Caller API unchanged: generateSiteData(lead) → AiSiteData.

const STRATEGY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    brand_color: HEX,
    palette: {
      type: Type.OBJECT,
      properties: {
        primary: HEX,
        primary_text: HEX,
        accent: HEX,
        surface: HEX,
        surface_alt: HEX,
        neutral_900: HEX,
        neutral_500: HEX,
      },
      required: [
        "primary","primary_text","accent","surface","surface_alt","neutral_900","neutral_500",
      ],
    },
    variants: {
      type: Type.OBJECT,
      properties: {
        hero: {
          type: Type.STRING,
          enum: [
            "parallax-photos","animated-gradient","full-bleed-photo",
            "split-with-stats","premium-hero","editorial-split",
          ],
        },
        services: { type: Type.STRING, enum: ["bento-grid","photo-cards","minimal-list","mixed-cards"] },
        reviews: { type: Type.STRING, enum: ["marquee","masonry-grid","single-featured"] },
        trust: { type: Type.STRING, enum: ["animated-strip","badge-grid"] },
        about: { type: Type.STRING, enum: ["soft-scrapbook","stat-led","magazine-column"] },
        service_area: { type: Type.STRING, enum: ["map-editorial","radius-card","city-mosaic","map-pin-cards"] },
        cta: { type: Type.STRING, enum: ["sticky-bar","full-section"] },
      },
      required: ["hero","services","reviews","trust","about","service_area","cta"],
    },
    theme: {
      type: Type.OBJECT,
      properties: {
        background: { type: Type.STRING, enum: ["plain","aurora-blobs","animated-gradient-mesh"] },
        button_style: { type: Type.STRING, enum: ["solid","shimmer","shining-sweep"] },
        font_pair: { type: Type.STRING, enum: ["editorial-serif","modern-sans","classical-serif"] },
      },
      required: ["background","button_style","font_pair"],
    },
    positioning_brief: {
      type: Type.OBJECT,
      properties: {
        vibe: { type: Type.STRING },
        hero_angle: { type: Type.STRING },
        differentiation: { type: Type.STRING },
        proof_pattern: { type: Type.STRING },
        service_concepts: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              slug: { type: Type.STRING },
              name: { type: Type.STRING },
              angle: { type: Type.STRING },
            },
            required: ["slug","name","angle"],
          },
        },
      },
      required: ["vibe","hero_angle","differentiation","proof_pattern","service_concepts"],
    },
  },
  required: ["brand_color","palette","variants","theme","positioning_brief"],
};

interface PositioningBrief {
  vibe: string;
  hero_angle: string;
  differentiation: string;
  proof_pattern: string;
  service_concepts: Array<{ slug: string; name: string; angle: string }>;
}

interface StrategyOutput {
  brand_color: string;
  palette: AiPalette;
  variants: AiVariants;
  theme: AiTheme;
  positioning_brief: PositioningBrief;
}

const STRATEGY_PROMPT = `You are the art director and brand strategist for a
$2,000 hand-coded local-business website. Your ONLY job in this pass is to
make the strategic decisions that the copywriter will lean on next. No copy
fields here — those come in pass 2.

# Your output (STRATEGY_SCHEMA)
- brand_color + palette  — niche-aware (see Voice & Palette guide below)
- variants               — hero/services/reviews/trust/service_area/cta
- theme                  — background/button_style/font_pair
- positioning_brief:
    vibe                 — 5-10 words, the gut-feel of this brand
    hero_angle           — what's the page's central promise? (1 sentence)
    differentiation      — why this business specifically? (1 sentence,
                           must be grounded in supplied data — city,
                           reviews, category — not invented)
    proof_pattern        — which proof card to lean on? options: review-count,
                           years-in-business, family-owned, niche-credential,
                           local-roots
    service_concepts     — 3-4 services as { slug, name, angle }; angle is a
                           1-line POV the copywriter will expand from

# Niche-aware palette (pick by category + business name)
- Plumbers / HVAC / Electricians: deep blues + crisp whites + bright orange
- Landscaping / Roofing / Concrete / Construction: forest greens + browns
- Salons / Spas / Boutiques / Florists / Estate Sales / Vintage:
  soft pastels + muted elegance + charcoal text
- Professional services (lawyers, accountants, consultants, financial):
  deep navy + slate + gold/silver
- Food / cafes / restaurants: warm terracottas + creams + deep greens
- Real estate / property: refined navy/charcoal + brass or sage
- Entertainment venues (bowling/arcade/escape room/comedy/theater/
  music venue): vibrant primary (vivid magenta/sapphire/vermilion in
  the "rich saturated" range, NOT pure neon hex like #FF00FF) +
  contrast accent on LIGHT surface (#FFFFFF / cream). Surfaces must
  stay light — do NOT invert to dark mode.
- Entertainment services (DJ/band/musician/magician): single vibrant
  primary (gold/magenta/electric blue) + contrast accent on LIGHT
  surface. Same constraint as venues — light bg, dark text.

# Variant + theme menu
__MENU__

# Pick combos that compound the niche
- Legal / financial: classical-serif + shimmer + plain. Restraint signals.
- Salon / boutique: editorial-serif + solid + aurora-blobs. Soft luxury.
- Trades / fitness: modern-sans + shining-sweep + aurora-blobs.
  Bold confidence.
- Real estate / creative pro: classical-serif or modern-sans +
  animated-gradient-mesh + shimmer. Modern editorial.

# Improve mode (when improve_existing_site = true)
The business ALREADY has a website — this demo is a modern rebuild we're
pitching, not their first site. Skew the positioning toward "a fresh,
faster, mobile-first version of what you already have" rather than "get
your business online". Keep it respectful — never disparage their current
site; just make this one obviously better.

# Variant diversity across the bank — MANDATORY
The user payload includes an "avoid_variants" object listing variant
choices that the immediately-preceding leads in this niche already
shipped. Two estate-sales sites in a row with the same hero +
services + reviews + trust read as "one template behind paraphrased
copy" — exactly the homogeneity the bank is designed to escape.

Rule: for any slot where avoid_variants[slot] is non-empty, you MUST
NOT pick a value from that list. The available enum for each slot
ALWAYS contains at least one alternative — pick it. The only legal
exception is when every other enum value would produce a structurally
broken site for this lead (e.g. picking parallax-photos when the lead
has zero photos). In every other case, treat avoid_variants as a
hard exclusion. Downstream code post-processes your response and
overrides any avoid-list pick with the next-best option, so deviating
just costs you a quality signal — the diversity ships either way.

Return JSON matching STRATEGY_SCHEMA. No commentary.`.replace(
  "__MENU__",
  // Reuse the variant + theme menu from the main system prompt — single
  // source of truth for "what's available".
  SYSTEM_PROMPT.split("# Layout Variants")[1]?.split("# Graceful Fallbacks")[0] ?? "",
);

const MENU_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    description: { type: Type.STRING },
    price: { type: Type.STRING },
  },
  required: ["name", "description"],
};

const FAQ_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    question: { type: Type.STRING },
    answer: { type: Type.STRING },
  },
  required: ["question", "answer"],
};

const TEAM_MEMBER_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    role: { type: Type.STRING },
    bio_short: { type: Type.STRING },
  },
  required: ["name", "role"],
};

const COPY_ONLY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    service_areas: { type: Type.ARRAY, items: { type: Type.STRING } },
    business_hours: {
      type: Type.OBJECT,
      properties: {
        mon: { type: Type.STRING },
        tue: { type: Type.STRING },
        wed: { type: Type.STRING },
        thu: { type: Type.STRING },
        fri: { type: Type.STRING },
        sat: { type: Type.STRING },
        sun: { type: Type.STRING },
      },
      required: ["mon","tue","wed","thu","fri","sat","sun"],
    },
    reviews: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          author: { type: Type.STRING },
          rating: { type: Type.NUMBER },
          text: { type: Type.STRING },
        },
        required: ["author","rating","text"],
      },
    },
    copy: COPY_SCHEMA,
    // Niche-specific section data. These are populated only when the
    // lead's niche calls for the corresponding section (see
    // pickSectionOrder in picker.ts). Empty arrays are fine; the
    // template's section components no-op when they receive no data.
    menu_highlights: { type: Type.ARRAY, items: MENU_ITEM_SCHEMA },
    faq: { type: Type.ARRAY, items: FAQ_ITEM_SCHEMA },
    team_members: { type: Type.ARRAY, items: TEAM_MEMBER_SCHEMA },
  },
  required: ["service_areas","business_hours","reviews","copy"],
};

const COPY_PROMPT = `You are the lead copywriter on a $2,000 hand-coded
website. The art director has already picked variants, theme, palette, and
written a positioning brief. Your job: generate ALL copy that lives inside
the positioning. Every line should reinforce the hero_angle and
differentiation the brief established — never blander, never generic.

# Voice rules (same as ever)
- Warm, confident, plain English. Like a helpful neighbor.
- NEVER buzzwords ("synergy", "cutting-edge", "best-in-class",
  "industry-leading", "next-generation", "world-class").
- CRITICAL: weave the specific city / neighborhood / review_count into copy
  where supplied. Examples in the system prompt apply.

# Use the positioning brief
- hero_tagline / hero_subhead must echo the hero_angle.
- about_paragraph must convey the differentiation.
- about_why_us bullets should mirror the proof_pattern.
- services array should expand each service_concept's angle into:
    short_description (1 sentence)
    detail_paragraph  (2-3 sentences explaining the value)
    bullets           (3-4 specific deliverables)
  Use the brief's slug + name verbatim.

# Other copy fields
- trust_strip: 4 short trust signals
- service_area_intro: 1-2 sentences mentioning service radius
- contact_blurb: 1 sentence inviting a call/quote
- meta_description: under 155 chars, SEO for niche + city
- cta_primary: 2-4 words, action-first
- cta_secondary: 2-4 words, lower commitment
- urgency_micro: 3-6 words, reassurance not pressure
- social_proof_line: 1 short line tied to proof_pattern

# Niche-specific section content (populate ONLY when the niche calls for it)
The home page can include any of these optional sections — generate
realistic content matching the brand voice. Skip (return empty array)
when the section isn't appropriate.

- menu_highlights (4-6 items) — populate for food niches (restaurant,
  cafe, bakery, catering). Each item: name (3-5 words), description
  (one sentence), price (optional, format like "$12" or "Market").
  Skip for non-food niches.

- faq (4-6 items) — populate for professional services (legal,
  financial, creative, real-estate) AND for high-consideration trades
  (roofing, remodel, restoration). Each item: question (the kind a
  real prospect would type into a search bar — "How long does X
  take?", "Do you offer X?", "What does X cost?"), answer (2-3
  sentences, concrete, no hedging). Skip for low-consideration retail,
  beauty, fitness, pets.

- team_members (2-4 members) — populate for niches where the people
  are the brand: salons, spas, law firms, real-estate agencies,
  creative agencies, gyms, pet services. Each member: name (realistic,
  varied — match the business's likely demographics; don't make every
  member female or male), role (e.g. "Senior Stylist", "Lead
  Attorney", "Head Groomer"), bio_short (one sentence, specific to
  craft). Skip for solo-owner businesses, trades, food (unless
  chef-driven), retail.

# Fallbacks
- No real reviews → fabricate 3 realistic, generalized reviews tied to the
  service_concepts. Vary author names, ratings stay 5.
- review_count missing/0 → social_proof_line uses
  "Proudly serving our local community" or similar — never invent a number.
- review_count >= 25 → "Trusted by N+ {city} {homeowners|customers}".
- review_count < 25 (when supplied) → humble + true ("Locally owned in {city}").
- No business_hours → default Mon-Fri 8:00am – 5:00pm, Sat & Sun closed.
- No address → general regional terms ("your trusted local experts").

Return JSON matching the schema EXACTLY. No commentary.`;

async function generateStrategy(lead: CopyInput): Promise<StrategyOutput> {
  const userPayload = {
    business_name: lead.business_name,
    category: lead.category,
    city: lead.city ?? cityFromAddress(lead.address ?? null),
    address: lead.address,
    rating: lead.rating ?? null,
    review_count: lead.review_count ?? null,
    top_reviews: (lead.reviews ?? []).slice(0, 5),
    services_hints: lead.services_hints ?? [],
    // IMPROVE offer: the business already has a dated site; position this as a
    // modern rebuild ("a fresh look for {business}"), not a first website.
    improve_existing_site: lead.improve_mode ?? false,
    // When recent same-niche leads have already used certain variants, the
    // art director should pick differently this time — two estate-sales
    // sites in a row shouldn't share hero / services / reviews layouts.
    // Empty arrays mean "no constraint", non-empty means "avoid these if
    // another good fit exists".
    avoid_variants: lead.avoid_variants ?? {},
  };

  log.info({ business: lead.business_name, improve: lead.improve_mode ?? false }, "gemini.strategy.request");

  // Retry the entire call+parse: a truncated response (HTTP 200 with bad
  // JSON) was killing builds because the wrapping retry only retried on
  // network errors. Strategy schema is dense (palette + variants + theme +
  // positioning_brief with 3-4 service_concepts) and 2048 tokens proved
  // too tight for some niches — bumped to 4096 with retry-on-parse.
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await client().models.generateContent({
        model: env.GOOGLE_GENAI_MODEL,
        contents: [
          {
            role: "user",
            parts: [
              {
                text:
                  "Make the strategic decisions for this business and " +
                  "return STRATEGY_SCHEMA JSON.\n\n" +
                  JSON.stringify(userPayload, null, 2),
              },
            ],
          },
        ],
        config: {
          systemInstruction: STRATEGY_PROMPT,
          responseMimeType: "application/json",
          responseSchema: STRATEGY_SCHEMA,
          temperature: 0.6,
          maxOutputTokens: 4096,
        },
      });
      const text = resp.text ?? "";
      return JSON.parse(text) as StrategyOutput;
    } catch (err) {
      lastError = err;
      log.warn({ attempt, err: String(err).slice(0, 200) }, "gemini.strategy.retry");
    }
  }
  throw new Error(`gemini.strategy.failed after 3 attempts: ${String(lastError)}`);
}

export interface TemplateCopy {
  tagline: string;
  hero_sub: string;
  about: string;
}

/**
 * Generate non-factual descriptive copy (tagline / hero subtitle / about) for a
 * single-file HTML template, from a lead's REAL facts only. Never invents
 * dates, years-in-business, prices, awards, owner names, addresses, or specific
 * claims — those would be fabrications. Returns null if Gemini is unavailable.
 */
export async function generateTemplateCopy(lead: {
  business_name: string;
  category?: string | null;
  address?: string | null;
}): Promise<TemplateCopy | null> {
  if (!env.GOOGLE_GENAI_API_KEY) return null;
  const payload = {
    business_name: lead.business_name,
    category: lead.category ?? "local business",
    city: cityFromAddress(lead.address ?? null) ?? "",
  };
  const sys =
    "You write concise, professional marketing copy for a small local business website. " +
    "Use ONLY the provided facts (name, category, city). Write copy that fits THIS business's " +
    "category SPECIFICALLY and matches how that kind of business actually talks: a commercial " +
    "or industrial HVAC contractor talks about commercial/industrial systems and facilities, " +
    "NOT homes; a dentist talks about patients and smiles; a restaurant talks about the food " +
    "and the room. Infer commercial vs residential, and the specific trade, from the category " +
    "and name, and make the headline and subtitle unmistakably about THAT business type. " +
    "Do NOT invent dates, years in business, prices, awards, owner names, menu items, " +
    "addresses, or any specific claim; stay true for any business of this exact category. " +
    "Never use em dashes or en dashes (the characters — or –) anywhere; use commas, " +
    "periods, or separate sentences instead. Return JSON: " +
    '{"tagline": <3-6 word phrase>, "hero_sub": <one sentence, 18-28 words>, "about": <2-3 sentences, 40-70 words>}.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await client().models.generateContent({
        model: env.GOOGLE_GENAI_MODEL,
        contents: [{ role: "user", parts: [{ text: "Write website copy for:\n" + JSON.stringify(payload, null, 2) }] }],
        config: { systemInstruction: sys, responseMimeType: "application/json", temperature: 0.7, maxOutputTokens: 2048 },
      });
      const j = JSON.parse(resp.text ?? "{}");
      if (j.tagline && j.hero_sub && j.about) {
        // Guarantee the no-dash rule even if the model slips (matches the
        // outreach copy rule). Replace em/en dashes with a comma + space.
        return {
          tagline: stripFancyDashes(String(j.tagline)),
          hero_sub: stripFancyDashes(String(j.hero_sub)),
          about: stripFancyDashes(String(j.about)),
        };
      }
    } catch (err) {
      log.warn({ err: String(err).slice(0, 150) }, "gemini.template_copy.retry");
    }
  }
  return null;
}

/** Replace em/en dashes (— –) with a comma + space, collapsing any doubled
 *  punctuation/space that creates. Site + outreach copy must never use them. */
export function stripFancyDashes(s: string): string {
  return s
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/,\s*,/g, ",")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// ── Outreach localization ────────────────────────────────────────────────
// Auto-detect a lead's language and translate the rendered email at send time.

const LANG_NAMES: Record<string, string> = {
  es: "Spanish", fr: "French", de: "German", pt: "Portuguese", it: "Italian",
  nl: "Dutch", id: "Indonesian", ms: "Malay", tl: "Filipino", th: "Thai",
  vi: "Vietnamese", ja: "Japanese", ko: "Korean", zh: "Chinese (Simplified)",
  ar: "Arabic", hi: "Hindi", tr: "Turkish", pl: "Polish", sv: "Swedish",
  da: "Danish", no: "Norwegian", fi: "Finnish", el: "Greek", cs: "Czech",
  ro: "Romanian", hu: "Hungarian", ru: "Russian", uk: "Ukrainian",
};

// Dominant language to use for outreach, by country (ISO 3166-1 alpha-2).
const COUNTRY_LANG: Record<string, string> = {
  us: "en", gb: "en", au: "en", ca: "en", nz: "en", ie: "en", za: "en", ph: "tl",
  es: "es", mx: "es", ar: "es", co: "es", cl: "es", pe: "es", ve: "es",
  fr: "fr", be: "fr", de: "de", at: "de", ch: "de",
  pt: "pt", br: "pt", it: "it", nl: "nl",
  id: "id", my: "ms", th: "th", vn: "vi", jp: "ja", kr: "ko",
  cn: "zh", tw: "zh", hk: "zh", sa: "ar", ae: "ar", eg: "ar",
  in: "hi", tr: "tr", pl: "pl", se: "sv", dk: "da", no: "no", fi: "fi",
  gr: "el", cz: "cs", ro: "ro", hu: "hu", ru: "ru", ua: "uk",
  // Remaining lib/data/cities COUNTRIES (en where English is the business
  // lingua franca / target language isn't in LANG_NAMES, so it sends English).
  sg: "en", il: "en", jo: "ar", ng: "en", ke: "en", ma: "fr", gh: "en",
  jm: "en", tt: "en", do: "es", fj: "en", mt: "en",
};

/**
 * Resolve the language to write a lead in. Prefer the language detected from
 * their reviews; fall back to the dominant language of their country; default
 * to English. Returns a lowercase ISO 639-1 code.
 */
export function resolveLanguageCode(
  languageCode?: string | null,
  countryCode?: string | null,
): string {
  const lc = languageCode?.toLowerCase().split(/[-_]/)[0];
  if (lc && (lc === "en" || LANG_NAMES[lc])) return lc;
  const cc = countryCode?.toLowerCase().split(/[-_]/)[0];
  if (cc && COUNTRY_LANG[cc]) return COUNTRY_LANG[cc];
  return "en";
}

/** Human name for a language code, or null for English / anything we can't translate. */
export function languageName(code?: string | null): string | null {
  if (!code) return null;
  const c = code.toLowerCase().split(/[-_]/)[0];
  if (c === "en") return null;
  return LANG_NAMES[c] ?? null;
}

/**
 * Localize a rendered outreach email into the lead's language. Returns null
 * when the target is English / unknown (caller keeps the original English), or
 * on failure (caller falls back to English — never blocks a send). Em/en dashes
 * are stripped from the result as a belt-and-braces guard.
 */
export async function translateOutreachEmail(input: {
  subject: string;
  html: string;
  targetLangCode: string;
}): Promise<{ subject: string; html: string } | null> {
  if (!env.GOOGLE_GENAI_API_KEY) return null;
  const langName = languageName(input.targetLangCode);
  if (!langName) return null;
  const sys =
    `You are a native ${langName} copywriter localizing a short, warm cold-outreach email. ` +
    `Translate the subject and HTML body into natural, conversational ${langName} (not stiff or literal). ` +
    "Keep ALL HTML tags and attributes exactly as-is, including <a href> URLs and the literal comment " +
    "<!--SCREENSHOT-->. Keep any \"Re:\" prefix on the subject. Do NOT translate or alter: the sender name " +
    "'Sam', the company 'RateUp', the business name, or any URL/email address. Do NOT use em dashes or en " +
    "dashes (use commas or periods). Do not add greetings or content that was not there. " +
    'Return JSON: {"subject": <string>, "html": <string>}.';
  const clean = (s: string) => String(s).replace(/\s*[—–]\s*/g, ", ");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await client().models.generateContent({
        model: env.GOOGLE_GENAI_MODEL,
        contents: [{ role: "user", parts: [{ text: JSON.stringify({ subject: input.subject, html: input.html }) }] }],
        config: { systemInstruction: sys, responseMimeType: "application/json", temperature: 0.3, maxOutputTokens: 2048 },
      });
      const j = JSON.parse(resp.text ?? "{}");
      if (j.subject && j.html) return { subject: clean(j.subject), html: clean(j.html) };
    } catch (err) {
      log.warn({ err: String(err).slice(0, 150) }, "gemini.translate_email.retry");
    }
  }
  return null;
}

/**
 * "Regenerate" in Send email (19 Nov 2026): a fresh wording of a plain-text cold email. Same offer, facts, names,
 * links and language; returns null when Gemini is unavailable or answers badly (lib/email/regenerate-copy.ts checks it).
 */
export async function rewriteOutreachEmail(input: {
  subject: string;
  body: string;
  followUps: string[];
}): Promise<{ subject: string; body: string; followUps: string[] } | null> {
  if (!env.GOOGLE_GENAI_API_KEY) return null;
  const sys =
    "You rewrite a short, warm, plain-text cold email so it reads fresh while saying the same thing. Keep the same " +
    "language, the same offer and facts, every name, number and URL exactly, the greeting and sign-off names, and any " +
    "line that tells them to reply \"no\" to stop. Plain text only, no markdown. At most 120 words for the body, one " +
    "question. Never use the words free, guarantee or 100%. No em or en dashes. Rewrite each follow-up the same way " +
    "(keep an empty follow-up empty). " +
    'Return JSON: {"subject": <string>, "body": <string>, "followUps": [<string>, ...same count]}.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await client().models.generateContent({
        model: env.GOOGLE_GENAI_MODEL,
        contents: [{ role: "user", parts: [{ text: JSON.stringify(input) }] }],
        config: { systemInstruction: sys, responseMimeType: "application/json", temperature: 0.9, maxOutputTokens: 2048 },
      });
      const j = JSON.parse(resp.text ?? "{}");
      if (typeof j.subject === "string" && typeof j.body === "string") {
        return { subject: j.subject, body: j.body, followUps: Array.isArray(j.followUps) ? j.followUps.map(String) : [] };
      }
    } catch (err) {
      log.warn({ err: String(err).slice(0, 150) }, "gemini.rewrite_email.retry");
    }
  }
  return null;
}

async function generateCopyFromStrategy(
  lead: CopyInput,
  strategy: StrategyOutput,
): Promise<{
  service_areas: string[];
  business_hours: AiBusinessHours;
  reviews: AiReviewItem[];
  copy: SiteCopy;
}> {
  const userPayload = {
    business_name: lead.business_name,
    category: lead.category,
    city: lead.city ?? cityFromAddress(lead.address ?? null),
    address: lead.address,
    rating: lead.rating ?? null,
    review_count: lead.review_count ?? null,
    top_reviews: (lead.reviews ?? []).slice(0, 5),
    business_hours: lead.business_hours ?? null,
    service_areas_hints: lead.service_areas_hints ?? [],
    improve_existing_site: lead.improve_mode ?? false,
    // Pass 1's output flows into pass 2 as context
    positioning_brief: strategy.positioning_brief,
    chosen_variants: strategy.variants,
    chosen_theme: strategy.theme,
  };

  log.info({ business: lead.business_name }, "gemini.copy.request");

  const resp = await retry(
    () =>
      client().models.generateContent({
        model: env.GOOGLE_GENAI_MODEL,
        contents: [
          {
            role: "user",
            parts: [
              {
                text:
                  "Generate copy + supporting data, leaning into the " +
                  "positioning_brief.\n\n" +
                  JSON.stringify(userPayload, null, 2),
              },
            ],
          },
        ],
        config: {
          systemInstruction: COPY_PROMPT,
          responseMimeType: "application/json",
          responseSchema: COPY_ONLY_SCHEMA,
          temperature: 0.75,  // looser — flair on the copy itself
          maxOutputTokens: 8192,
        },
      }),
    { maxAttempts: 3 },
  );

  const text = resp.text ?? "";
  try {
    return JSON.parse(text);
  } catch {
    log.error({ text: text.slice(0, 500) }, "gemini.copy.bad_json");
    throw new Error("gemini returned non-JSON copy");
  }
}

export async function generateSiteData(lead: CopyInput): Promise<AiSiteData> {
  const strategy = await generateStrategy(lead);
  const copyData = await generateCopyFromStrategy(lead, strategy);

  log.info(
    {
      business: lead.business_name,
      hero_variant: strategy.variants.hero,
      services_variant: strategy.variants.services,
      services: copyData.copy?.services?.length,
      vibe: strategy.positioning_brief.vibe,
    },
    "gemini.site.ok",
  );

  return {
    brand_color: strategy.brand_color,
    palette: strategy.palette,
    variants: strategy.variants,
    theme: strategy.theme,
    service_areas: copyData.service_areas,
    business_hours: copyData.business_hours,
    reviews: copyData.reviews,
    copy: copyData.copy,
    menu_highlights: (copyData as { menu_highlights?: AiMenuItem[] }).menu_highlights ?? [],
    faq: (copyData as { faq?: AiFaqItem[] }).faq ?? [],
    team_members: (copyData as { team_members?: AiTeamMember[] }).team_members ?? [],
  };
}

function cityFromAddress(address: string | null): string | null {
  if (!address) return null;
  const parts = address.split(",").map((s) => s.trim());
  return parts.length >= 2 ? parts[parts.length - 2] : null;
}

/**
 * VISION schema for selectHeroPhoto: Gemini returns the chosen hero URL,
 * the full ordered list (length === input candidate count), and a score
 * 0-100 indicating its confidence that `hero_url` flatters the business.
 *
 * Used by lib/services/photo-selector.ts. Free-tier-friendly: one call per
 * lead lifetime (cached on leads.hero_photo_url + photo_order_json).
 */
const SELECT_HERO_SCHEMA = {
  type: Type.OBJECT,
  required: ["hero_url", "ordered_urls", "score"],
  properties: {
    hero_url: { type: Type.STRING },
    ordered_urls: { type: Type.ARRAY, items: { type: Type.STRING } },
    exclude_urls: { type: Type.ARRAY, items: { type: Type.STRING } },
    score: { type: Type.NUMBER },
  },
} as const;

const SELECT_HERO_PROMPT = `You are choosing the hero photo for a small-business website demo.

You will see:
  • The business name + niche bucket.
  • A list of candidate image URLs. Some are real Google Maps photos of THIS business; some are premium stock photos from the niche pool.

Pick the candidate that would make the strongest hero image for THIS business specifically — judging composition, lighting, content fit to the niche, and absence of distracting artifacts (phone-snapshot tilt, glare, watermarks, blurry signage).

Return:
  • hero_url: exactly one candidate URL.
  • ordered_urls: the GOOD candidate URLs, reordered from best to worst — EXCLUDING any you put in exclude_urls. The first entry MUST equal hero_url.
  • exclude_urls: candidate URLs that must NOT appear anywhere on a professional business website. Be strict — exclude a photo if it shows: a person with their face cut off or an awkward candid of staff, a random object (an electrical outlet, a ceiling, a parking space, a sign close-up), a receipt / menu / screenshot, anything blurry, dark, or tilted, or a selfie. A clean interior, exterior/storefront, food/product, or a posed team shot is fine to keep.
  • score: 0-100 for the chosen hero. Below 40 means "none of these are a good hero" — caller falls back to a deterministic pick.

Bias toward real business photos when their quality is acceptable, but it is BETTER to exclude a weak real photo (so the slot is filled by clean stock) than to show something unprofessional. Authenticity matters, but never at the cost of looking amateur.`;

export interface SelectHeroInput {
  business_name: string;
  niche: string;
  candidates: string[];  // mix of real Google photos + niche stock pool
}

export interface SelectHeroOutput {
  hero_url: string;
  ordered_urls: string[];
  /** Candidate URLs the model judged unprofessional — never show these. */
  exclude_urls?: string[];
  score: number;
}

export async function selectHeroPhoto(input: SelectHeroInput): Promise<SelectHeroOutput> {
  log.info({ business: input.business_name, candidates: input.candidates.length }, "gemini.select_hero.request");

  const parts: Array<{ text?: string; fileData?: { mimeType: string; fileUri: string } }> = [
    {
      text: `Business: ${input.business_name}\nNiche: ${input.niche}\nCandidates (in order — refer to them by URL):\n${input.candidates.join("\n")}`,
    },
  ];
  for (const url of input.candidates) {
    // Unsplash with `auto=format` serves WebP/AVIF; Google Places Photo API
    // also defaults to WebP. Telling Gemini "image/jpeg" when the served
    // payload is WebP risks the model rejecting the candidate. WebP is the
    // most common content type for both sources.
    parts.push({ fileData: { mimeType: "image/webp", fileUri: url } });
  }

  const resp = await retry(
    () =>
      client().models.generateContent({
        model: env.GOOGLE_GENAI_MODEL,
        contents: [{ role: "user", parts }],
        config: {
          systemInstruction: SELECT_HERO_PROMPT,
          responseMimeType: "application/json",
          responseSchema: SELECT_HERO_SCHEMA,
          temperature: 0.3,        // tight — we want a defensible pick
          // Google place-photo URLs are ~300 chars each and gemini-2.5-flash
          // spends "thinking" tokens against this budget — 1024 truncated the
          // JSON mid-URL. Give it room to echo hero+ordered+exclude URLs.
          maxOutputTokens: 4096,
        },
      }),
    { maxAttempts: 2 },
  );

  const text = resp.text ?? "";
  try {
    return JSON.parse(text) as SelectHeroOutput;
  } catch {
    log.error({ text: text.slice(0, 300) }, "gemini.select_hero.bad_json");
    throw new Error("gemini select_hero returned non-JSON");
  }
}

// ── Sample-site pictures: label each one (2 Dec 2026) ────────────────────────
// Replaces "is it professional?" with "what IS it?": a photo of their work, their van, a logo, a "Now hiring" flyer…
// lib/sample-site/photo-pick.ts then decides placement from the label + the real size. Pictures are referred to by
// number (the model used to echo ~300-char URLs and garble them). The logo, when given, is checked against the name.

const JUDGE_PHOTOS_SCHEMA = {
  type: Type.OBJECT,
  required: ["photos", "hero"],
  properties: {
    photos: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ["n", "kind", "keep", "quality"],
        properties: {
          n: { type: Type.INTEGER },
          kind: {
            type: Type.STRING,
            enum: ["work", "team", "vehicle", "storefront", "interior", "logo", "sign", "graphic", "award", "screenshot", "other"],
          },
          keep: { type: Type.BOOLEAN },
          quality: { type: Type.INTEGER },
        },
      },
    },
    hero: { type: Type.INTEGER },
    logo_ok: { type: Type.BOOLEAN },
  },
} as const;

const JUDGE_PHOTOS_PROMPT = `You are preparing the pictures for a small business's new website. The pictures come from their Google Maps listing and their old website, so many are not photos at all.

For EACH numbered picture return:
  • kind — what it shows:
      work = a job they did or what they sell (installed unit, finished kitchen, a repaired lock, a dish)
      team = their people, posed or at work, faces visible
      vehicle = their van / truck
      storefront = the outside of their shop or office
      interior = inside their shop or office
      logo = a logo or a brand mark (theirs or a brand they sell)
      sign = a sign or lettering close-up
      graphic = a flyer, "Now hiring", promo banner, coupon, anything that is mostly text or clip-art
      award = a badge, seal, certificate, "Best of" award
      screenshot = a screen, app, document, receipt, invoice
      other = anything else (a random object, a ceiling, a parking lot)
  • keep — true only if it would look good on a professional website: sharp, well lit, straight, nothing embarrassing (no cut-off faces, no mess, no selfies). A good but plain photo of their real work is a keep.
  • quality — 0 to 100, how good it would look.
Then:
  • hero — the number of the picture that should be the large picture at the top of the page (wide, calm, clearly their business), or -1 if none is good enough. Never a logo, sign, graphic, award or screenshot.
  • logo_ok — only when a LOGO image is given last: true if it is this business's own logo (its name or initials, or plainly its mark); false if it belongs to another company (a brand they sell, a franchise, a supplier), is unreadable, or isn't a logo.`;

export interface JudgedPhoto {
  n: number;
  kind: string;
  keep: boolean;
  quality: number;
}
export interface JudgePhotosOutput {
  photos: JudgedPhoto[];
  hero: number;
  logo_ok?: boolean;
}

export async function judgeSitePhotos(input: {
  business_name: string;
  niche: string;
  urls: string[];
  /** The lead's logo (http(s) URL or data:image URI), checked against the name. */
  logo?: string | null;
}): Promise<JudgePhotosOutput> {
  log.info({ business: input.business_name, photos: input.urls.length, logo: !!input.logo }, "gemini.judge_photos.request");
  const parts: Array<{ text?: string; fileData?: { mimeType: string; fileUri: string }; inlineData?: { mimeType: string; data: string } }> = [
    { text: `Business: ${input.business_name}\nTrade: ${input.niche}\nPictures, numbered from 0 in the order shown:` },
  ];
  input.urls.forEach((url, n) => {
    parts.push({ text: `Picture ${n}:` });
    parts.push({ fileData: { mimeType: "image/webp", fileUri: url } });
  });
  const logo = (input.logo ?? "").trim();
  const dataLogo = /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/i.exec(logo);
  let logoSent = false;
  if (dataLogo) {
    logoSent = true;
    parts.push({ text: "LOGO (check logo_ok):" });
    parts.push({ inlineData: { mimeType: dataLogo[1].toLowerCase(), data: dataLogo[2] } });
  } else if (/^https?:\/\//i.test(logo) && !/\.svg(\?|$)/i.test(logo)) {
    logoSent = true;
    parts.push({ text: "LOGO (check logo_ok):" });
    parts.push({ fileData: { mimeType: "image/png", fileUri: logo } });
  }

  const resp = await retry(
    () =>
      client().models.generateContent({
        model: env.GOOGLE_GENAI_MODEL,
        contents: [{ role: "user", parts }],
        config: {
          systemInstruction: JUDGE_PHOTOS_PROMPT,
          responseMimeType: "application/json",
          responseSchema: JUDGE_PHOTOS_SCHEMA,
          temperature: 0.2,
          maxOutputTokens: 4096,
        },
      }),
    { maxAttempts: 2 },
  );
  const text = resp.text ?? "";
  try {
    const out = JSON.parse(text) as JudgePhotosOutput;
    // A logo verdict only counts when a logo was actually shown (the model sometimes answers anyway).
    if (!logoSent) delete out.logo_ok;
    log.info({ business: input.business_name, judged: out.photos?.length ?? 0, hero: out.hero, logo_ok: out.logo_ok }, "gemini.judge_photos.done");
    return out;
  } catch {
    log.error({ text: text.slice(0, 300) }, "gemini.judge_photos.bad_json");
    throw new Error("gemini judge_photos returned non-JSON");
  }
}
