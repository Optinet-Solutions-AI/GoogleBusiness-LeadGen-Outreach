/**
 * sample-site/secret.ts — the secret sample-site tokens are made with.
 *
 * Inputs:  SITE_BEACON_SECRET, else SUPABASE_SERVICE_KEY (lib/config.ts)
 * Outputs: beaconSecret() → string (never shown anywhere)
 * Used by: lib/pipeline/sample-publish.ts, lib/sample-site/events.ts
 *
 * Works before setup: with no SITE_BEACON_SECRET it is derived from the service key, which Vercel (checks the token)
 * and the Cloud Run job (writes it into the sample) both have.
 */
import "@/lib/server-guard";
import { env } from "@/lib/config";

export function beaconSecret(): string {
  const own = env.SITE_BEACON_SECRET.trim();
  if (own) return own;
  const key = env.SUPABASE_SERVICE_KEY.trim();
  return key ? `sample-beacon:${key}` : "rateup-sample-beacon-dev";
}
