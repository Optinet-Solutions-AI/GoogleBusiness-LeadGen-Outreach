/**
 * leads/social-handoff.ts — which Facebook / Instagram page we can message a lead on, when, and what to paste. Pure.
 *
 * Inputs:  the lead's contact fields (email + its check, website, contact page, sources, stage), the social pages AI
 *          Lookup found (leads.ai_profile.socials, unless the operator removed them), the offer's ready-made email
 * Outputs: socialPlatformOf (is this URL a business's own Facebook / Instagram page) · pickSocialPage (the page to use) ·
 *          socialHandoff (show the "Message on Facebook / Instagram" helper for this lead, or null) · dmFromEmail /
 *          dmMessage (the Send email window's ready-made email as a short plain-text message) · handoffNote (why, in words)
 * Used by: lib/leads/social-handoff-load.ts (lead page, GET /api/leads/:id/dm, the Leads list's Reach out column),
 *          components/leads/SocialDmModal.tsx, app/(dashboard)/leads/[id]/page.tsx
 *
 * Operator decision (1 Dec 2026): a business that lives on Facebook or Instagram (no usable email, no own website or
 * contact page) gets a copy-and-open helper. Never automated: a person pastes and sends by hand, then marks it sent
 * (POST /api/leads/:id/dm). Workflow: workflows/message_on_social.md.
 */
import { emailState } from "./contact-readiness";
import { leadHost } from "@/lib/contact-form/rules";
import { serviceEmail, type ServiceKey, type TemplateLead } from "@/lib/email/service-templates";
import { renderDmMessage } from "@/lib/dm-message";
import { isSocialKind, socialLabel } from "@/lib/social";

export type SocialPlatform = "facebook" | "instagram";

export interface SocialPage {
  url: string;
  /** facebook / instagram (or another social kind for an older social-page lead, e.g. tiktok). */
  platform: string;
  /** "Facebook", "Instagram", … */
  label: string;
  /** Where we found it: the lead's web address, its contact page, AI Lookup, or the contact sources. */
  source: "website" | "contact_page" | "ai_lookup" | "sources";
}

export interface SocialHandoffLead {
  email: string | null;
  verification_status: string | null;
  website_url: string | null;
  website_kind?: string | null;
  contact_page_url: string | null;
  contact_sources?: string[] | null;
  /** AI Lookup's social pages (leads.ai_profile.socials). */
  ai_socials?: { platform?: string | null; url?: string | null }[] | null;
  /** The operator pressed Remove on AI Lookup's "Social" line (ai_profile.decisions.socials = 'removed'). */
  ai_socials_removed?: boolean;
  lifecycle_stage?: string | null;
  stage?: string | null;
}

export interface SocialHandoff {
  page: SocialPage;
  /** social_only = their only web presence is that page (shown as before); no_other_way = no email, no own site. */
  why: "social_only" | "no_other_way";
}

const LABEL: Record<SocialPlatform, string> = { facebook: "Facebook", instagram: "Instagram" };

/** First path parts that are never a business's own page (share links, posts, logins, groups, …). */
const NOT_A_PAGE: Record<SocialPlatform, Set<string>> = {
  facebook: new Set([
    "sharer", "sharer.php", "share", "share.php", "dialog", "plugins", "login", "login.php", "tr", "policies", "policy.php",
    "help", "privacy", "legal", "home.php", "groups", "events", "hashtag", "search", "marketplace", "gaming", "watch",
    "photo", "photo.php", "photos", "story.php", "permalink.php", "pages", "l.php", "business", "ads", "settings",
  ]),
  instagram: new Set(["p", "reel", "reels", "explore", "accounts", "stories", "tv", "direct", "about", "legal", "developer"]),
};

/** The platform when the URL is a business's own Facebook / Instagram page; null for anything else. */
export function socialPlatformOf(url: string | null | undefined): SocialPlatform | null {
  const raw = (url ?? "").trim();
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|web|mobile|business)\./, "");
  const platform: SocialPlatform | null =
    host === "facebook.com" || host === "fb.com" ? "facebook" : host === "instagram.com" || host === "instagr.am" ? "instagram" : null;
  if (!platform) return null;
  const first = u.pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
  // profile.php?id=… is a real page with no name of its own.
  if (platform === "facebook" && first === "profile.php") return u.searchParams.get("id") ? platform : null;
  if (!first || NOT_A_PAGE[platform].has(first)) return null;
  return platform;
}

/** The page link to open: https, no tracking query (Facebook's profile.php keeps its id). */
function cleanUrl(url: string, platform: SocialPlatform): string {
  const raw = url.trim();
  const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  u.protocol = "https:";
  const id = platform === "facebook" ? u.searchParams.get("id") : null;
  u.search = "";
  if (id && u.pathname.toLowerCase().includes("profile.php")) u.searchParams.set("id", id);
  u.hash = "";
  return u.toString();
}

/**
 * The Facebook / Instagram page to message: the lead's own web address first (the scraper found it as theirs), then its
 * contact page, then AI Lookup's pages (unless removed), then the contact sources. Null = none we can use.
 */
export function pickSocialPage(lead: SocialHandoffLead): SocialPage | null {
  const candidates: { url: string | null | undefined; source: SocialPage["source"] }[] = [
    { url: lead.website_url, source: "website" },
    { url: lead.contact_page_url, source: "contact_page" },
    ...(lead.ai_socials_removed ? [] : (lead.ai_socials ?? []).map((s) => ({ url: s?.url, source: "ai_lookup" as const }))),
    ...(lead.contact_sources ?? []).map((url) => ({ url, source: "sources" as const })),
  ];
  for (const c of candidates) {
    const platform = socialPlatformOf(c.url);
    if (platform && c.url) return { url: cleanUrl(c.url, platform), platform, label: LABEL[platform], source: c.source };
  }
  return null;
}

/** Leads we never reach out to again. */
const NO_CONTACT_LIFECYCLE = new Set(["unsubscribed", "dnc", "dead", "customer"]);
const CLOSED_STAGES = new Set(["closed_won", "closed_lost", "dead", "handed_over"]);

/** A usable email: anything but none / a bad address (Send email checks an unchecked one first). */
export function hasUsableEmail(lead: Pick<SocialHandoffLead, "email" | "verification_status">): boolean {
  const s = emailState(lead);
  return s !== "none" && s !== "bad";
}

/**
 * Show the "Message on Facebook / Instagram" helper for this lead, or null.
 * - A lead whose only web presence is a social page (website_kind facebook / instagram / …) keeps the helper it had.
 * - Any other lead gets it when it has no usable email and no website or contact page of its own (no contact form),
 *   and we know a Facebook or Instagram page.
 * Never for a lead that opted out, or a closed one.
 */
export function socialHandoff(lead: SocialHandoffLead): SocialHandoff | null {
  if (NO_CONTACT_LIFECYCLE.has(lead.lifecycle_stage ?? "")) return null;
  if (CLOSED_STAGES.has(lead.stage ?? "")) return null;
  const page = pickSocialPage(lead);
  if (isSocialKind(lead.website_kind)) {
    if (page) return { page, why: "social_only" };
    // An older social-page lead on another network (TikTok, X, …): its web address is the page.
    const url = (lead.website_url ?? "").trim();
    return /^https?:\/\//i.test(url)
      ? { page: { url, platform: lead.website_kind!, label: socialLabel(lead.website_kind), source: "website" }, why: "social_only" }
      : null;
  }
  if (!page) return null;
  if (hasUsableEmail(lead)) return null;
  if (leadHost({ website_url: lead.website_url, contact_page_url: lead.contact_page_url })) return null;
  return { page, why: "no_other_way" };
}

/** One line above the message: why this lead is messaged on that page, and what the message offers. */
export function handoffNote(h: { why: SocialHandoff["why"]; page: { label: string } }, offerLabel: string): string {
  const where =
    h.why === "social_only"
      ? `Their ${h.page.label} page is their only web presence.`
      : `No email and no website of their own, but we found their ${h.page.label} page.`;
  return `${where} The message offers: ${offerLabel}.`;
}

const SIGN_OFF_RX =/^(thanks|thank you|many thanks|best|best regards|kind regards|regards|cheers|all the best|warm regards|talk soon)[,.!]?$/i;
/** Email-only lines: "reply to this email", "I won't email again". */
const EMAIL_ONLY_RX = /\b(won'?t email|reply to this email|reply "no")/i;

/** An email body as a short message: no sign-off (the page we send from is the signature), no email-only lines. */
export function dmFromEmail(body: string): string {
  const lines = body.replace(/\r/g, "").split("\n");
  const bye = lines.findIndex((l) => SIGN_OFF_RX.test(l.trim()));
  const kept = (bye >= 0 ? lines.slice(0, bye) : lines).filter((l) => !EMAIL_ONLY_RX.test(l));
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * The message to paste: the offer's ready-made email (same as the Send email window) as plain text, never signed by a
 * mailbox. "Write my own" (no ready-made email) → the short generic note.
 */
export function dmMessage(key: ServiceKey, lead: TemplateLead): string {
  if (key !== "custom") {
    const text = dmFromEmail(serviceEmail(key, { ...lead, senderName: null }).body);
    if (text.replace(/^hi[^\n]*\n*/i, "").trim()) return text;
  }
  return renderDmMessage(lead.businessName, null);
}
