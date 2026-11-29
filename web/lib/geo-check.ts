/**
 * geo-check.ts — which country an address is in, and whether a lead sits outside its batch's country.
 *
 * Inputs:  a Google-Maps style address ("…, 70126 Bari BA, Italy" / "…, Houston, TX 77043") + ISO country code
 * Outputs: addressCountry() → ISO code or null (unknown); isWrongCountryLead() → boolean;
 *          addressState() / isWrongState() → a US lead outside its "City, ST" batch's state (27 Nov 2026)
 * Used by: lib/suppression.ts (no outreach to wrong-country leads), lib/pipeline/build-gate.ts,
 *          lib/pipeline/stage-1-scrape.ts, scripts/flag-wrong-country.ts
 *
 * Why: a batch for Italy returned US shops ("Rome" → Rome, GA). The scraper is now pinned to the country,
 * but this check works from the saved address alone, so it guards every lead whatever scraped it.
 * Conservative: null (unknown) never blocks.
 */
import { COUNTRIES } from "./data/cities";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Country names as Google prints them at the end of an address (English + local spellings). */
const NAMES: Record<string, string> = (() => {
  const m: Record<string, string> = {};
  for (const c of COUNTRIES) m[fold(c.label)] = c.code;
  Object.assign(m, {
    italia: "it", espana: "es", deutschland: "de", osterreich: "at", austria: "at", schweiz: "ch", switzerland: "ch",
    suisse: "ch", mexico: "mx", brasil: "br", polska: "pl", sverige: "se", norge: "no", nederland: "nl",
    uk: "gb", england: "gb", scotland: "gb", wales: "gb", "northern ireland": "gb", belgium: "be", belgique: "be",
    usa: "us", "united states of america": "us", "united states": "us",
  });
  return m;
})();

/** US street format: "…, City, ST 12345" or "…, ST 12345-6789". */
const US_TAIL = /,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?\s*$/;

/** The ISO country an address names, or null when it can't tell. Pure. */
export function addressCountry(address: string | null | undefined): string | null {
  const a = (address ?? "").trim();
  if (!a) return null;
  const last = fold(a.split(",").pop() ?? "");
  if (NAMES[last]) return NAMES[last];
  if (US_TAIL.test(a)) return "us";
  return null;
}

/** The US state an address ends in ("…, Houston, TX 77043" → "TX"), or null. Pure. */
export function addressState(address: string | null | undefined): string | null {
  // Also without a zip, and with ", USA" / ", United States" / ", US" at the end (review fix, 29 Nov 2026).
  const s = (address ?? "").trim().replace(/,\s*(?:USA|US|United States(?: of America)?)\.?\s*$/i, "");
  return s.match(/,\s*(?:[^,]*\s)?([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/)?.[1] ?? null;
}

/**
 * True when a US batch searched one city ("Mobile, AL") and the lead's address is clearly in another state. A search
 * word can also be a place ("mobile locksmith"), so Google returns businesses across the country (QA, 27 Nov 2026).
 * Unknown → false: no state in the address, a batch that isn't "City, ST" (a whole state or "US"), or not the US. Pure.
 */
export function isWrongState(address: string | null | undefined, batchCity: string | null | undefined, region: string): boolean {
  if (region.toLowerCase() !== "us") return false;
  const want = (batchCity ?? "").trim().match(/,\s*([A-Za-z]{2})$/)?.[1]?.toUpperCase();
  if (!want) return false;
  const got = addressState(address);
  return got !== null && got !== want;
}

/** True when the lead's address is clearly in another country than its batch. Unknown → false. Pure. */
export function isWrongCountryLead(lead: { address?: string | null; country_code?: string | null }): boolean {
  const want = (lead.country_code ?? "").trim().toLowerCase();
  if (!want) return false;
  const got = addressCountry(lead.address);
  return got !== null && got !== want;
}
