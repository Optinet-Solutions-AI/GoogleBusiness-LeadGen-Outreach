/**
 * angi-trades.ts — turn a Find leads niche ("plumber", "HVAC", "roofers") into one of Angi's trade names, which the
 * Angi robot needs (2 Dec 2026). Pure, safe in client components.
 *
 * Inputs:  the niche text
 * Outputs: Angi's trade slug ("plumbing", "hvac"…) or null when Angi has no such trade
 * Used by: lib/pipeline/stage-1-scrape.ts (scraper "angi"), components/NewBatchModal.tsx (says so before Start)
 */

/** The robot's trade list (igolaizola~angi-scraper input, read 2 Dec 2026). */
export const ANGI_TRADES = [
  "air-duct-cleaning", "animal-removal", "tv-antenna", "appliance-repair", "architects", "asbestos-removal", "awnings",
  "remodeling-basements", "basement-waterproofing", "basketball-goals", "bathtub-refinishing", "biohazard-remediation",
  "blind-cleaning", "cabinet-makers", "cabinet-refinishing", "carpet-cleaning", "carpet", "ceiling-fans",
  "central-vacuum-cleaners", "childproofing", "chimney-caps", "chimney-repair", "chimney-sweep", "cleaning", "closets",
  "computer-repair", "concrete-driveways", "concrete-repair", "countertops", "deck-maintenance", "decks-and-porches",
  "dock-building-repair", "pet-fencing", "doors", "drain-cleaning", "drain-pipe-installation", "drapery-cleaning",
  "driveway-gates", "driveways", "dryer-vent-cleaning", "drywall", "dumpster-rental", "earthquake-retrofit", "egress",
  "electrical", "epoxy-flooring", "excavating", "fencing", "fireplaces", "firewood", "buffing-and-polishing",
  "floor-cleaning", "flooring", "foundation-repair", "fountains", "furniture-refinishing", "garage-builders",
  "garage-doors", "gas-logs", "gas-leak-repair", "contractor", "generator-installers", "glass-block",
  "glass-and-mirrors", "gas-grill-repair", "gutter-cleaning", "gutter-repair-replacement", "handyman-service",
  "landscaping-hardscaping-and-pavers", "hardwood-flooring", "hauling", "heating-oil-companies", "holiday-decorating",
  "home-automation", "home-builders", "energy-audit", "home-inspection", "kitchen-and-bath-remodeling",
  "home-security-systems", "home-staging", "home-theater-systems", "home-warranty-companies", "house-cleaning",
  "exterior-painting", "hurricane-shutters", "hvac", "insulation", "interior-design", "interior-painting",
  "wrought-iron", "lawn-irrigation", "appraisals", "land-surveying", "landscaping-lighting", "appliance-sales",
  "landscaping", "lawn-and-yard-work", "lawn-mower-repair", "lawn-fertilization-and-treatment",
  "lead-testing-and-removal", "leaf-removal", "leather-and-vinyl-repair", "lighting", "locksmiths", "mailbox-repair",
  "marble-and-granite", "masonry", "metal-fabrication-and-restoration", "remodeling-modular-and-mobile-home",
  "mold-testing-and-remediation", "moving", "concrete-leveling", "mulch-and-topsoil", "plant-nurseries",
  "oriental-rug-cleaning", "outdoor-kitchens", "sunroom-and-patio-remodeling", "patios", "pest-control",
  "home-phone-service", "phone-repair", "piano-moving", "plaster-plaster-repair", "playground-equipment", "plumbing",
  "pool-and-spa-service", "swimming-pools", "pressure-washing", "home-and-garage-organization", "radon-testing",
  "real-estate-agents", "property-appraiser", "roof-cleaning", "roof-ice-and-snow-removal", "roofing", "roto-tilling",
  "satellite-tv-service", "screen-repair", "septic-tank", "sewer-cleaning", "siding", "skylights",
  "small-appliance-repair", "snow-removal", "solar-panels", "concrete-stamped-decorative", "stone-and-gravel",
  "structural-engineering", "stucco", "ceramic-tile", "garbage-collection", "tree-service", "upholstering",
  "upholstery-cleaning", "wallpapering", "wallpaper-removal", "water-and-smoke-damage", "water-heaters",
  "water-softeners", "welding", "wells-and-pumps", "window-cleaning", "windows", "hurricane-film", "window-tinting",
  "window-treatments", "woodworking",
] as const;
export type AngiTrade = (typeof ANGI_TRADES)[number];

/** Everyday words for a trade → Angi's name. Checked before the list itself; first match wins. */
const SYNONYMS: Array<[RegExp, AngiTrade]> = [
  [/\b(hvac|heating|air ?condition\w*|a\/?c repair|furnace|heat pump)/, "hvac"],
  [/\bplumb/, "plumbing"],
  [/\belectric/, "electrical"],
  [/\broof/, "roofing"],
  [/\blocksmith|\block\b|\bkeys?\b/, "locksmiths"],
  [/\bhandy ?m[ae]n/, "handyman-service"],
  [/\bpest|extermin|termite/, "pest-control"],
  [/\btree/, "tree-service"],
  [/\bgarage door/, "garage-doors"],
  [/\bfenc/, "fencing"],
  [/\bpool/, "pool-and-spa-service"],
  [/\bcarpet clean/, "carpet-cleaning"],
  [/\bpressure wash|power wash/, "pressure-washing"],
  [/\bmov(er|ing)/, "moving"],
  [/\bhouse ?clean|maid|cleaning service|cleaners?\b/, "house-cleaning"],
  [/\bpaint/, "interior-painting"],
  [/\blawn|mowing/, "lawn-and-yard-work"],
  [/\blandscap/, "landscaping"],
  [/\bgutter/, "gutter-cleaning"],
  [/\bconcrete/, "concrete-repair"],
  [/\bfloor/, "flooring"],
  [/\bremodel|renovat/, "kitchen-and-bath-remodeling"],
  [/\bgeneral contractor|\bcontractor/, "contractor"],
  [/\bsolar/, "solar-panels"],
  [/\bseptic/, "septic-tank"],
  [/\bmold/, "mold-testing-and-remediation"],
  [/\bwater damage|restoration/, "water-and-smoke-damage"],
  [/\bappliance/, "appliance-repair"],
  [/\bwindow clean/, "window-cleaning"],
  [/\bwindow/, "windows"],
  [/\bchimney/, "chimney-sweep"],
  [/\bdrywall/, "drywall"],
  [/\binsulat/, "insulation"],
  [/\bsiding/, "siding"],
  [/\bmason|brick/, "masonry"],
  [/\bjunk|haul/, "hauling"],
  [/\bfoundation/, "foundation-repair"],
  [/\bweld/, "welding"],
  [/\btile/, "ceramic-tile"],
  [/\bcabinet/, "cabinet-makers"],
  [/\bdeck/, "decks-and-porches"],
  [/\binspect/, "home-inspection"],
  [/\bsecurity|alarm/, "home-security-systems"],
];

export function angiTrade(niche: string): AngiTrade | null {
  const n = niche.toLowerCase().trim();
  if (!n) return null;
  const slug = n.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const exact = ANGI_TRADES.find((t) => t === slug || t === `${slug}s` || `${t}s` === slug);
  if (exact) return exact;
  for (const [re, trade] of SYNONYMS) if (re.test(n)) return trade;
  return null;
}
