/**
 * email/offer-menu.ts — the order of the "What are you offering?" list: this lead's recommended offers on top, the rest
 * after, "Write my own" last (operator, 1 Dec 2026: "put the recommendation on top so it gets the priority"). Pure
 * (safe in client components).
 *
 * Inputs:  the lead's segment (no_website / old_website / has_website / liquidation / exhibitor / reputation) and its
 *          default offer
 * Outputs: offerMenu → { recommended, others } — offer keys, each once · callOfferMenu → the callable ones, in order
 * Used by: components/outreach/ComposeFields.tsx (Send email, Contact page), lib/calls/load-call-preview.ts (Call with AI),
 *          components/LeadsTable.tsx (rowOffer: the offer under Reach out)
 */
import { allowedOffers } from "@/lib/brain/rules";
import { resolveSegment, type SegmentLead } from "@/lib/segment";
import { defaultServiceFor, SERVICES, type ServiceKey } from "./service-templates";

export function offerMenu(segment: string | null | undefined, defaultOffer: ServiceKey): { recommended: ServiceKey[]; others: ServiceKey[] } {
  const recommended: ServiceKey[] = [defaultOffer];
  for (const k of allowedOffers(segment ?? null)) if (!recommended.includes(k)) recommended.push(k);
  const others = SERVICES.map((s) => s.key).filter((k) => !recommended.includes(k) && k !== "custom");
  if (!recommended.includes("custom")) others.push("custom");
  return { recommended, others };
}

/** Call with AI: the offers that have a Voizo calling script, this lead's recommended ones first (1 Dec 2026). */
export function callOfferMenu(
  scriptOffers: readonly string[],
  segment: string | null | undefined,
  defaultOffer: ServiceKey,
): { key: ServiceKey; recommended: boolean }[] {
  const m = offerMenu(segment, defaultOffer);
  const has = (k: string) => scriptOffers.includes(k);
  return [
    ...m.recommended.filter(has).map((key) => ({ key, recommended: true })),
    ...m.others.filter(has).map((key) => ({ key, recommended: false })),
  ];
}

/** The offer Send email starts on for this lead, with a short label for the Leads list ("AI voice agent"). */
export function rowOffer(lead: SegmentLead & { place_id?: string | null }): { key: ServiceKey; label: string } {
  const key = defaultServiceFor(resolveSegment(lead), lead.place_id);
  const full = SERVICES.find((s) => s.key === key)?.label ?? key;
  return { key, label: full.replace(/\s*\(.*\)\s*$/, "").replace(/\s*\/.*$/, "").trim() };
}
