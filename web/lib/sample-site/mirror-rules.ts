/**
 * sample-site/mirror-rules.ts — which files of a live sample to copy, and where each one goes. Pure.
 *
 * Inputs:  a page's / stylesheet's text and its address; a fetched file's final address + content type
 * Outputs: linkedPaths(text, kind, pageUrl) → same-site paths it refers to · mirrorable(pathname) · fileFor(pathname,
 *          contentType) → the dist/ file it is saved as (null = don't save) · MIRROR_SEEDS · sampleSlug(demoUrl)
 * Used by: lib/services/sample-mirror.ts (lib/pipeline/republish-samples.ts: existing samples get the bar without being
 *          generated again, so no new Gemini call)
 *
 * Cloudflare Pages serves /about from about.html, and /about/ from about/index.html; /cdn-cgi/ is Cloudflare's own
 * (never copied); our compare page is made again on every publish (never copied).
 */

export type TextKind = "html" | "css" | "js";

/** Files a site may have that no page links to (each is skipped when it isn't really there). */
export const MIRROR_SEEDS = ["/", "/favicon.svg", "/favicon.ico", "/robots.txt", "/sitemap-index.xml", "/sitemap-0.xml", "/404.html"];

const ATTR = /\b(?:href|src|poster|data-src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const SRCSET = /\b(?:srcset|data-srcset)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)/gi;
const CSS_IMPORT = /@import\s+(?:"([^"]*)"|'([^']*)')/gi;
/** A script's own files: quoted relative / absolute paths to code, styles, fonts and images (Astro's chunks). */
const JS_FILE = /["'`]((?:\.{1,2}\/|\/)[^"'`\s<>]+?\.(?:m?js|css|woff2?|ttf|png|jpe?g|webp|avif|gif|svg|json))["'`]/gi;

function resolve(ref: string, pageUrl: string): string | null {
  const r = ref.trim();
  if (!r || /^(data|mailto|tel|javascript|blob|about|sms):/i.test(r) || r.startsWith("#") || r.includes("{{")) return null;
  try {
    const page = new URL(pageUrl);
    const u = new URL(r.replace(/&amp;/g, "&"), page);
    if (u.host !== page.host || !/^https?:$/.test(u.protocol)) return null;
    return decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
}

/** Same-site paths a page or stylesheet refers to (no duplicates, query / hash dropped). */
export function linkedPaths(text: string, kind: TextKind, pageUrl: string): string[] {
  const refs: string[] = [];
  const take = (re: RegExp, each: (m: RegExpExecArray) => string[]) => {
    for (const m of text.matchAll(re)) refs.push(...each(m as RegExpExecArray));
  };
  if (kind === "html") {
    take(ATTR, (m) => [m[1] ?? m[2] ?? ""]);
    take(SRCSET, (m) => (m[1] ?? m[2] ?? "").split(",").map((part) => part.trim().split(/\s+/)[0] ?? ""));
  }
  // Scripts (and a page's inline scripts) load their own chunks.
  if (kind !== "css") take(JS_FILE, (m) => [m[1] ?? ""]);
  if (kind !== "js") {
    // Inline <style> / style="" in a page use url() too.
    take(CSS_URL, (m) => [m[1] ?? m[2] ?? m[3] ?? ""]);
    take(CSS_IMPORT, (m) => [m[1] ?? m[2] ?? ""]);
  }
  const out = new Set<string>();
  for (const r of refs) {
    const p = resolve(r, pageUrl);
    if (p && mirrorable(p)) out.add(p);
  }
  return [...out];
}

/** Never copied: Cloudflare's own files, our compare page, anything odd. */
export function mirrorable(pathname: string): boolean {
  if (!pathname.startsWith("/") || pathname.length > 300) return false;
  if (pathname.split("/").some((s) => s === ".." || s === ".")) return false;
  if (/^\/cdn-cgi\//i.test(pathname)) return false;
  if (/^\/compare(\.html|\/)?$/i.test(pathname)) return false;
  return true;
}

/** The Pages project of a sample address ("https://joes-plumbing.pages.dev" → "joes-plumbing"), else null. */
export function sampleSlug(demoUrl: string | null | undefined): string | null {
  try {
    const u = new URL((demoUrl ?? "").trim());
    const m = /^([a-z0-9-]+)\.pages\.dev$/i.exec(u.hostname);
    return u.protocol === "https:" && m ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

const isHtml = (ct: string) => /text\/html/i.test(ct);

/**
 * The dist/ file for a fetched address (its path AFTER redirects). null = not saved: a missing file that came back as
 * the home page (Pages answers unknown addresses with index.html when there is no 404 page).
 */
export function fileFor(pathname: string, contentType: string): string | null {
  if (!mirrorable(pathname)) return null;
  const p = pathname.replace(/^\/+/, "");
  const last = p.split("/").pop() ?? "";
  const ext = /\.([a-z0-9]{1,8})$/i.exec(last)?.[1]?.toLowerCase() ?? null;
  if (p === "" || p.endsWith("/")) return isHtml(contentType) ? `${p}index.html` : null;
  if (!ext) return isHtml(contentType) ? `${p}.html` : p;
  if (isHtml(contentType) && ext !== "html" && ext !== "htm") return null;
  return p;
}
