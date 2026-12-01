/**
 * sample-site/visit-rules.ts — the rules for a sample site's visit and "Yes, I want it" calls. Pure.
 *
 * Inputs:  the call's body (lead id, token, seconds, scrolled, page), its Origin + User-Agent, the lead, the last
 *          recorded event of that kind, now
 * Outputs: SiteCallInput (zod) · parseSiteCall(text) · allowedOrigin(origin, appBase) · isBotAgent(ua) ·
 *          shortAgent(ua) · siteCallDecision(...) · visitSummary(...) · claimSummary(...)
 * Used by: lib/sample-site/events.ts, app/api/sites/{visit,claim}/route.ts
 *
 * Operator decisions (1 Dec 2026, competitor review items 5 / 7): one record per lead per 10 minutes; an opted-out
 * business's visits are not recorded; a claim always is (they asked us), with a note when they had opted out.
 */
import { z } from "zod";

/** At most one recorded visit (or claim) per lead in this window. */
export const RECORD_EVERY_MINUTES = 10;

export const SiteCallInput = z.object({
  lead: z.string().uuid(),
  token: z.string().regex(/^[0-9a-f]{32}$/i),
  seconds: z.number().int().min(0).max(86_400).optional(),
  scrolled: z.boolean().optional(),
  page: z.enum(["home", "compare", "page"]).optional(),
});
export type SiteCallInput = z.infer<typeof SiteCallInput>;

/** The call's body: sent as text/plain JSON (no CORS pre-flight). null when it isn't a valid call. */
export function parseSiteCall(text: string): SiteCallInput | null {
  if (!text || text.length > 2000) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const r = SiteCallInput.safeParse(raw);
  return r.success ? r.data : null;
}

/** Calls come only from a sample (*.pages.dev) or our own app / domains. Returns the origin to echo back, or null. */
export function allowedOrigin(origin: string | null | undefined, appBase: string): string | null {
  if (!origin) return null;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const appHost = (() => {
    try {
      return new URL(appBase).hostname.toLowerCase();
    } catch {
      return "";
    }
  })();
  const secure = u.protocol === "https:";
  if (secure && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.pages\.dev$/.test(host)) return u.origin;
  if (secure && (host === "rateupdigital.com" || host.endsWith(".rateupdigital.com"))) return u.origin;
  if (appHost && host === appHost) return u.origin;
  if (host === "localhost" || host === "127.0.0.1") return u.origin;
  return null;
}

const BOTS = /bot|crawl|spider|slurp|headless|phantom|puppeteer|playwright|lighthouse|preview|scanner|facebookexternalhit|python|curl|wget|java\/|go-http|okhttp|axios|node-fetch|proofpoint|mimecast|barracuda|safelinks/i;

/** Robots, link scanners and email-security tools (they sometimes run the page): never a person. */
export function isBotAgent(ua: string | null | undefined): boolean {
  const s = (ua ?? "").trim();
  return !s || BOTS.test(s);
}

/** "Chrome on Android" style, for the event and the alert. */
export function shortAgent(ua: string | null | undefined): string {
  const s = ua ?? "";
  const browser = /Edg\//.test(s)
    ? "Edge"
    : /OPR\/|Opera/.test(s)
      ? "Opera"
      : /SamsungBrowser/.test(s)
        ? "Samsung Internet"
        : /Firefox\//.test(s)
          ? "Firefox"
          : /Chrome\/|CriOS/.test(s)
            ? "Chrome"
            : /Safari\//.test(s)
              ? "Safari"
              : null;
  const os = /iPhone/.test(s)
    ? "iPhone"
    : /iPad/.test(s)
      ? "iPad"
      : /Android/.test(s)
        ? "Android"
        : /Windows/.test(s)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(s)
            ? "Mac"
            : /Linux/.test(s)
              ? "Linux"
              : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? (s.slice(0, 60) || "unknown");
}

export type SiteCallSkip = "opted_out" | "too_soon" | "robot" | "not_sent_yet";

/** Whether to record this call: null = record it, else why not. */
export function siteCallDecision(
  kind: "visit" | "claim",
  o: { lifecycleStage: string | null; lastAt: string | null; userAgent: string | null; now: Date; sent?: boolean },
): SiteCallSkip | null {
  if (kind === "visit" && isBotAgent(o.userAgent)) return "robot";
  // Nothing sent to the business yet (no email / contact form / text): they can't have the link, so it's one of us
  // opening it (1 Dec 2026: two "looking at their sample" alerts came from our own phone right after Autopilot built them).
  if (o.sent === false) return "not_sent_yet";
  if (kind === "visit" && (o.lifecycleStage === "unsubscribed" || o.lifecycleStage === "dnc")) return "opted_out";
  const last = o.lastAt ? Date.parse(o.lastAt) : NaN;
  if (Number.isFinite(last) && o.now.getTime() - last < RECORD_EVERY_MINUTES * 60_000) return "too_soon";
  return null;
}

function duration(seconds: number): string {
  if (seconds < 90) return `${seconds} seconds`;
  return `${Math.round(seconds / 60)} minutes`;
}

/** One line for the alert / timeline: what the sample saw. */
export function visitSummary(v: { seconds?: number; scrolled?: boolean; page?: string; agent: string }): string {
  const where = v.page === "compare" ? "the page comparing their website with our sample" : "their sample site";
  const how = [v.seconds ? `stayed ${duration(v.seconds)}` : null, v.scrolled ? "scrolled through it" : null].filter(Boolean).join(" and ");
  return `Opened ${where}${how ? ` and ${how}` : ""} (${v.agent}).`;
}

export function claimSummary(o: { optedOut: boolean; agent: string }): string {
  const base = `Clicked "Yes, I want it" on their sample site (${o.agent}).`;
  return o.optedOut ? `${base} They had opted out of our emails earlier: check before contacting them.` : base;
}
