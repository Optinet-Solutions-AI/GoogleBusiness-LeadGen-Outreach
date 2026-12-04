/**
 * sample-site/compare.ts — the "your site beside our sample" page published with a sample. Pure.
 *
 * Inputs:  the lead's AI website check (leads.website_review: screenshot_url, checks, checked_at), its demo screenshot
 *          (leads.screenshot_url) and business name
 * Outputs: compareInput(lead) → what the page needs, or null when there is no page for this lead ·
 *          measuredProblems(checks) → only what we MEASURED that was bad (never the AI's opinion) ·
 *          comparePageHtml(input) → the whole page (compare.html) · compareUrlFrom(website_review) → its link, once
 *          published (lib/pipeline/sample-publish.ts saves it as website_review.compare_url)
 * Used by: lib/pipeline/sample-publish.ts (writes + records it), lib/email/compose-context.ts and
 *          lib/campaigns/batch-email.ts (the Website redesign follow-up links it)
 *
 * Operator decision (1 Dec 2026, competitor review item 6): their homepage today on the left, our sample on the right,
 * underneath only the measured problems (website-review.ts checkRows). Lives on the sample's own address
 * (<slug>.pages.dev/compare), stacks on phones. A check older than 90 days is not used (opening-fact.ts: sites change).
 * The link is saved inside website_review, so a new website check (or a changed website) drops it by itself and the
 * email goes back to asking.
 */
import { checkRows, type SiteSignals } from "@/lib/leads/website-review";
import { MAX_CHECK_AGE_DAYS } from "@/lib/email/opening-fact";
import { displayName } from "@/lib/business-name";

export const COMPARE_FILE = "compare.html";
export const COMPARE_PATH = "/compare";
const MARK = '<meta name="rateup" content="compare">';

/** Is this compare.html one we wrote (and may replace or remove), not a page of the template's own? */
export function isOurComparePage(html: string): boolean {
  return html.includes(MARK);
}

export interface CompareInput {
  business: string;
  /** Their homepage as the website check saw it (public Storage). */
  theirShot: string;
  /** Their site's host, shown under the picture ("joesplumbing.com"). */
  theirHost: string | null;
  /** Our sample's screenshot, when there is one; null = the live sample is shown in a frame. */
  ourShot: string | null;
  problems: string[];
  checkedAt: string;
}

const https = (v: unknown): v is string => typeof v === "string" && /^https:\/\/\S+$/i.test(v.trim());

/** The compare page's link, once it has been published with the sample (null = none, or a newer check replaced it). */
export function compareUrlFrom(websiteReview: unknown): string | null {
  if (!websiteReview || typeof websiteReview !== "object") return null;
  const u = (websiteReview as { compare_url?: unknown }).compare_url;
  return https(u) ? u.trim() : null;
}

/** The measured checks from a saved website check, or null when it isn't a complete one. */
function signalsFrom(raw: unknown): SiteSignals | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  if (typeof c.https !== "boolean" || typeof c.mobile_meta !== "boolean" || typeof c.has_booking !== "boolean") return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    final_url: typeof c.final_url === "string" ? c.final_url : "",
    https: c.https,
    mobile_meta: c.mobile_meta,
    load_seconds: num(c.load_seconds),
    copyright_year: num(c.copyright_year),
    has_contact_form: c.has_contact_form === true,
    has_booking: c.has_booking,
    platform: typeof c.platform === "string" ? c.platform : null,
    title: typeof c.title === "string" ? c.title : null,
  };
}

const PLAIN: Record<string, (value: string) => string> = {
  "Secure (https)": () => `Browsers mark it as "Not secure" (no https)`,
  "Works on phones": () => "The page doesn't adjust to a phone screen",
  "Load time": (v) => `It took ${v.replace(/\s*s$/, " seconds")} to load`,
  "Newest year on the page": (v) => `The most recent year on it is ${v}`,
  "Contact form": () => "No contact form on the homepage",
  "Online booking": () => "No way to book online on the homepage",
};

/** Only the checks that came out bad, in plain words. */
export function measuredProblems(checks: SiteSignals): string[] {
  return checkRows(checks)
    .filter((r) => r.ok === false)
    .map((r) => (PLAIN[r.label] ?? ((v: string) => `${r.label}: ${v}`))(r.value));
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** What the compare page needs, or null: no demo, no website check with a screenshot, a check that found no real
 *  website of theirs, or a check over 90 days old. */
export function compareInput(
  lead: { business_name: string; demo_url: string | null; screenshot_url: string | null; website_review: unknown },
  now: Date = new Date(),
): CompareInput | null {
  if (!lead.demo_url) return null;
  const r = lead.website_review as { screenshot_url?: unknown; checks?: unknown; checked_at?: unknown; verdict?: unknown } | null;
  if (!r || typeof r !== "object" || !https(r.screenshot_url)) return null;
  // The check found no real website of theirs (parked, a directory, another business): nothing to put "beside" ours.
  if (r.verdict === "no_website") return null;
  const checks = signalsFrom(r.checks);
  if (!checks || typeof r.checked_at !== "string") return null;
  const at = Date.parse(r.checked_at);
  if (!Number.isFinite(at) || now.getTime() - at > MAX_CHECK_AGE_DAYS * 86_400_000) return null;
  return {
    business: displayName(lead.business_name) || "your business",
    theirShot: r.screenshot_url.trim(),
    theirHost: hostOf(checks.final_url),
    ourShot: https(lead.screenshot_url) ? lead.screenshot_url.trim() : null,
    problems: measuredProblems(checks),
    checkedAt: r.checked_at,
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function day(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;background:#f4f4f5;color:#18181b;font:16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}
main{max-width:1120px;margin:0 auto;padding:28px 16px 40px}
h1{font-size:clamp(22px,3.2vw,30px);line-height:1.25;margin:0 0 20px}
h2{font-size:18px;margin:0 0 10px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}
figure{margin:0;background:#fff;border-radius:12px;padding:12px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
figcaption{font-weight:600;margin:2px 4px 10px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
figcaption span{font-weight:400;color:#71717a}
.shot{position:relative;aspect-ratio:4/5;overflow:hidden;border-radius:8px;border:1px solid #e4e4e7;background:#fafafa}
.shot img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
.shot iframe{position:absolute;top:0;left:0;width:1280px;height:1600px;border:0;transform-origin:0 0;pointer-events:none}
.open{display:inline-block;margin:10px 4px 2px;color:#1d4ed8;font-weight:600;text-decoration:none}
.open:hover{text-decoration:underline}
section{margin-top:22px;background:#fff;border-radius:12px;padding:18px 20px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
ul{margin:0;padding-left:20px}
li{margin:4px 0}
.note{color:#71717a;font-size:14px;margin:10px 0 0}
@media (max-width:720px){.grid{grid-template-columns:1fr}main{padding-top:20px}}
`;

/** Scales the live sample (1280 px wide) down to its box. */
const FIT = `(function(){function fit(){var f=document.querySelectorAll('.shot iframe');for(var i=0;i<f.length;i++){f[i].style.transform='scale('+(f[i].parentNode.clientWidth/1280)+')';}}window.addEventListener('resize',fit);fit();})();`;

/** The whole compare page. */
export function comparePageHtml(c: CompareInput): string {
  const biz = esc(c.business);
  const ours = c.ourShot
    ? `<img src="${esc(c.ourShot)}" alt="The sample website we made for ${biz}">`
    : `<iframe src="/" title="The sample website we made for ${biz}" loading="lazy" tabindex="-1" scrolling="no"></iframe>`;
  const problems = c.problems.length
    ? `<section><h2>What we measured on your current homepage</h2><ul>${c.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` +
      `<p class="note">Checked on ${day(c.checkedAt)}.</p></section>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
${MARK}
<title>${biz}: your website and our sample</title>
<style>${CSS}</style>
</head>
<body>
<main>
<h1>Your website today, beside the sample we made for ${biz}</h1>
<div class="grid">
<figure><figcaption>Your website today${c.theirHost ? ` <span>${esc(c.theirHost)}</span>` : ""}</figcaption><div class="shot"><img src="${esc(c.theirShot)}" alt="The ${biz} homepage today"></div></figure>
<figure><figcaption>Our sample for you</figcaption><div class="shot">${ours}</div><a class="open" href="/">Open the full sample &rarr;</a></figure>
</div>
${problems}
</main>
<script>${FIT}</script>
</body>
</html>
`;
}
