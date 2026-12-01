/**
 * sample-site/token.ts — the token a sample site sends with its visit / "Yes, I want it" calls. Pure (node:crypto only).
 *
 * Inputs:  a lead id + the beacon secret (lib/sample-site/secret.ts)
 * Outputs: sampleToken(leadId, secret) → 32 hex characters; tokenMatches(leadId, token, secret) → boolean
 * Used by: lib/pipeline/sample-publish.ts (writes it into the sample), lib/sample-site/events.ts (checks it)
 *
 * An HMAC of the lead id: each sample can only report about its own lead, so nobody can fake visits for others.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const TOKEN_LENGTH = 32;

export function sampleToken(leadId: string, secret: string): string {
  return createHmac("sha256", secret).update(`sample:${leadId.toLowerCase()}`).digest("hex").slice(0, TOKEN_LENGTH);
}

export function tokenMatches(leadId: string, token: string, secret: string): boolean {
  if (typeof token !== "string" || token.length !== TOKEN_LENGTH) return false;
  const want = Buffer.from(sampleToken(leadId, secret));
  const got = Buffer.from(token.toLowerCase());
  return want.length === got.length && timingSafeEqual(want, got);
}
