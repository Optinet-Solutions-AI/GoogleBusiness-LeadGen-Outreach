/**
 * zip-codes.ts — a US city's ZIP codes from the free Zippopotam.us API (no key), for sources that search by ZIP code
 * (Angi, 2 Dec 2026). The city's central ZIPs come first.
 *
 * Inputs:  "Knoxville, TN" (city + 2-letter state)
 * Outputs: up to `max` ZIP codes; [] when the city isn't found; throws on a network failure after retries
 * Used by: lib/pipeline/stage-1-scrape.ts (scraper "angi")
 */
import "@/lib/server-guard";
import { getLogger } from "../logger";
import { retry } from "../retry";

const log = getLogger("zip-codes");

/** "Knoxville, TN" → { city: "knoxville", state: "tn" }; null without a 2-letter state. Pure. */
export function parseUsCity(text: string): { city: string; state: string } | null {
  const m = /^\s*([^,]+?)\s*,\s*([A-Za-z]{2})\b/.exec(text ?? "");
  return m ? { city: m[1].toLowerCase(), state: m[2].toLowerCase() } : null;
}

export async function zipsForCity(text: string, max = 5): Promise<string[]> {
  const where = parseUsCity(text);
  if (!where) return [];
  const url = `https://api.zippopotam.us/us/${where.state}/${encodeURIComponent(where.city)}`;
  const data = await retry(
    async () => {
      const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`zippopotam ${r.status}`);
      return (await r.json()) as { places?: Array<{ "post code"?: string }> };
    },
    { maxAttempts: 3 },
  );
  // Zippopotam lists a city's ZIPs in order; the low ones are usually downtown (PO-box-only ZIPs are mixed in, and the
  // robot simply finds nothing there).
  const zips = (data?.places ?? []).map((p) => p["post code"] ?? "").filter((z) => /^\d{5}$/.test(z));
  log.info({ city: text, found: zips.length }, "zip_codes.done");
  return Array.from(new Set(zips)).slice(0, max);
}
