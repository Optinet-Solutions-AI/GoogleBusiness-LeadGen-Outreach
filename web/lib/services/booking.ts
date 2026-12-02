/**
 * booking.ts — find small independent places to stay on Booking.com (B&Bs, guest houses, holiday homes…) through the
 * Apify robot voyager~booking-scraper (2 Dec 2026; a paid test run in Knoxville returned real places with the email and
 * phone each property publishes on Booking: 98% of its 320,000 runs in 30 days succeeded, about $0.01 a place with
 * details).
 *
 * Chains and management companies are left out (lib/booking-types.ts isIndependent), so the robot is asked for 3x the
 * limit. The pitch is their own booking website (offer "direct_booking"), so guests book them without Booking's fee.
 *
 * Inputs:  property type, city ("Knoxville, TN" → "Knoxville, Tennessee"), lead limit, spending cap, stop check
 * Outputs: { leads: NormalizedLead[], usageUsd, found, cutShort }
 * Used by: lib/pipeline/stage-1-scrape.ts (scraper "booking"); workflows/find_leads_on_directories.md
 */
import "@/lib/server-guard";
import { isIndependent, type BookingType } from "../booking-types";
import { US_STATES } from "../data/us-states";
import { getLogger } from "../logger";
import { BOOKING_MAX_PER_QUERY } from "../pricing";
import { runActor } from "./apify-run";
import type { NormalizedLead } from "./types";

const log = getLogger("booking");
export const BOOKING_ACTOR = "voyager~booking-scraper";

type Item = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Booking.com understands "Knoxville, Tennessee" better than "Knoxville, TN". Pure. */
export function bookingDestination(city: string): string {
  const m = /^\s*([^,]+?)\s*,\s*([A-Za-z]{2})\s*$/.exec(city);
  const state = m ? US_STATES.find((s) => s.code === m[2].toUpperCase()) : undefined;
  return state && m ? `${m[1]}, ${state.name}` : city.trim();
}

/** The listing's stable id: Booking's hotel id, else the page path without its query. Pure. */
export function bookingPlaceId(item: Item): string {
  const id = item.hotelId;
  if (id !== null && id !== undefined && String(id)) return `booking:${String(id)}`;
  const url = str(item.url) ?? "";
  return `booking:${url.split(/[?#]/)[0].replace(/^https?:\/\/[^/]+/, "")}`;
}

/** One robot row → a lead; null without a name, or for a chain / management company. Pure. */
export function mapBookingItem(item: Item): NormalizedLead | null {
  const name = str(item.name);
  const url = str(item.url);
  if (!name || !url) return null;
  const trader = obj(item.traderInfo);
  const host = obj(item.hostInfo);
  const email = str(trader.email);
  if (!isIndependent({ name, email, company: str(trader.companyName), managed: num(host.managedProperties) })) return null;
  const addr = obj(item.address);
  const loc = obj(item.location);
  const score = num(item.rating);
  const type = str(item.type);
  const photos = [str(item.image), ...(Array.isArray(item.images) ? item.images.map(str) : [])]
    .filter((u): u is string => !!u && /^https?:\/\//.test(u))
    .slice(0, 10)
    .map((u) => ({ url: u }));
  return {
    business_name: name,
    phone: str(trader.phone),
    address: str(addr.full),
    category: type ? type.replace(/_/g, " ") : "place to stay",
    // Booking scores 0–10; our leads use Google's 0–5 stars.
    rating: score === null ? null : Math.round((score / 2) * 10) / 10,
    review_count: num(item.reviews),
    // Booking.com hides the place's own website: it's looked for during the checks (unknown ≠ none).
    has_website: false,
    website: null,
    website_kind: "none",
    email,
    business_status: null,
    is_service_area_only: false,
    photos,
    reviews: [],
    place_id: bookingPlaceId(item),
    latitude: num(loc.lat),
    longitude: num(loc.lng),
    country_code: str(addr.country)?.toUpperCase() ?? null,
    raw: { source: "booking", url: url.split("?")[0], booking_score: score, stars: item.stars ?? null },
  };
}

export async function searchBooking(opts: {
  type: BookingType;
  city: string;
  limit: number;
  maxChargeUsd: number;
  shouldStop?: () => boolean;
}): Promise<{ leads: NormalizedLead[]; usageUsd: number | null; found: number; cutShort: boolean }> {
  const want = Math.min(Math.max(1, opts.limit), BOOKING_MAX_PER_QUERY);
  const { items, usageUsd, cutShort } = await runActor<Item>({
    actor: BOOKING_ACTOR,
    input: {
      search: bookingDestination(opts.city),
      maxItems: Math.min(want * 3, BOOKING_MAX_PER_QUERY),
      // The email / phone each place publishes are in the "additional data".
      extractAdditionalHotelData: true,
      propertyType: opts.type,
      sortBy: "distance_from_search",
      currency: "USD",
      language: "en-gb",
    },
    maxChargeUsd: opts.maxChargeUsd,
    shouldStop: opts.shouldStop,
  });
  const leads = items.map(mapBookingItem).filter((l): l is NormalizedLead => l !== null).slice(0, want);
  log.info({ found: items.length, kept: leads.length, usage_usd: usageUsd }, "booking.search.done");
  return { leads, usageUsd, found: items.length, cutShort: Boolean(cutShort) };
}
