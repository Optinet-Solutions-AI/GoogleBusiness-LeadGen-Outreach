/**
 * booking-types.ts — Booking.com source rules (2 Dec 2026). Pure, safe in client components.
 *
 * - bookingType: a Find leads niche ("B&B", "vacation rentals", "guest house") → the robot's property type.
 * - isIndependent: only small independent places are leads. Chains (Marriott, Hilton…) answer from a head office, and a
 *   host that manages many listings (Evolve: 323) is a management company, not the owner we pitch.
 *
 * Inputs:  niche text; a place's name, trader email and the host's number of managed listings
 * Outputs: the property type or null; true / false
 * Used by: lib/services/booking.ts, lib/pipeline/stage-1-scrape.ts, components/NewBatchModal.tsx
 */

export const BOOKING_TYPES = [
  "Bed and breakfasts",
  "Guest houses",
  "Holiday homes",
  "Homestays",
  "Villas",
  "Apartments",
  "Hotels",
  "Motels",
  "Hostels",
  "Resorts",
  "Campsites",
  "Holiday parks",
] as const;
export type BookingType = (typeof BOOKING_TYPES)[number];

const WORDS: Array<[RegExp, BookingType]> = [
  [/\bb ?& ?b|bed (and|&) breakfast|\binns?\b/, "Bed and breakfasts"],
  [/guest ?house|guesthouse|lodge/, "Guest houses"],
  [/holiday home|vacation (home|rental)|cabin|cottage|short.?term rental|airbnb/, "Holiday homes"],
  [/homestay/, "Homestays"],
  [/villa/, "Villas"],
  [/apartment|condo/, "Apartments"],
  [/motel/, "Motels"],
  [/hostel/, "Hostels"],
  [/resort/, "Resorts"],
  [/camp|glamp/, "Campsites"],
  [/holiday park|rv park/, "Holiday parks"],
  [/hotel|boutique/, "Hotels"],
];

export function bookingType(niche: string): BookingType | null {
  const n = niche.toLowerCase().trim();
  if (!n) return null;
  const exact = BOOKING_TYPES.find((t) => t.toLowerCase() === n);
  if (exact) return exact;
  for (const [re, t] of WORDS) if (re.test(n)) return t;
  return null;
}

/** Brands and booking networks whose places answer from a head office. Matched on the name and the email's domain. */
const CHAINS =
  /marriott|hilton|hyatt|holiday inn|best western|bestwestern|red roof|redroof|sonesta|wyndham|choice ?hotels|comfort (inn|suites)|quality inn|hampton inn|la quinta|motel 6|super 8|days inn|courtyard by|residence inn|embassy suites|tapestry|americas best value|\bihg\b|radisson|sheraton|westin|doubletree|homewood|home2|springhill|fairfield|towneplace|candlewood|staybridge|extended stay|travelodge|econo lodge|sleep inn|\bclarion\b|\baccor\b|\bibis\b|novotel|mercure|kimpton|\bevolve\b|vacasa|vrbo|airbnb|\bsonder\b|awaze|interhome|novasol|hometogo/i;

/** A host managing this many listings or more is a management company. */
export const MAX_MANAGED = 5;

export function isIndependent(p: { name: string; email?: string | null; company?: string | null; managed?: number | null }): boolean {
  if (CHAINS.test(p.name) || (p.company && CHAINS.test(p.company))) return false;
  const domain = (p.email ?? "").split("@")[1] ?? "";
  if (domain && CHAINS.test(domain.replace(/\./g, " "))) return false;
  if (typeof p.managed === "number" && p.managed >= MAX_MANAGED) return false;
  return true;
}
