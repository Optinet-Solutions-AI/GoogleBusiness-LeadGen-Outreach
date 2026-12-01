/**
 * sample-mirror.ts — copy a live sample site (<slug>.pages.dev) into a local folder, file by file, exactly as served.
 *
 * Inputs:  the sample's live address, an empty output folder, limits (files, bytes)
 * Outputs: the site's files under outDir (index.html, other pages, CSS / JS / images / fonts on the same address);
 *          { files, bytes }. Throws when the home page can't be read or the site is over the limits (nothing is
 *          deployed then).
 * Used by: lib/pipeline/republish-samples.ts (existing samples get the bar without being generated again)
 *
 * Free (our own public pages). Rules for what to copy and where: lib/sample-site/mirror-rules.ts. Files on other
 * addresses (Google photos, fonts.googleapis.com) stay where they are, linked as before.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { getLogger } from "../logger";
import { retry } from "../retry";
import { MIRROR_SEEDS, fileFor, linkedPaths, mirrorable } from "../sample-site/mirror-rules";

const log = getLogger("sample-mirror");

export interface MirrorLimits {
  maxFiles: number;
  maxBytes: number;
}

const DEFAULT_LIMITS: MirrorLimits = { maxFiles: 400, maxBytes: 80 * 1024 * 1024 };

async function get(url: string): Promise<Response> {
  return retry(
    async () => {
      const res = await fetch(url, { redirect: "follow", headers: { "User-Agent": "RateUp sample republish" } });
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      return res;
    },
    { maxAttempts: 3, initialMs: 800 },
  );
}

export async function mirrorSite(liveUrl: string, outDir: string, limits: MirrorLimits = DEFAULT_LIMITS): Promise<{ files: number; bytes: number }> {
  const origin = new URL(liveUrl).origin;
  const queue: string[] = [...MIRROR_SEEDS];
  const seen = new Set<string>(queue);
  const saved = new Set<string>();
  let bytes = 0;
  let home: string | null = null;

  while (queue.length && saved.size < limits.maxFiles) {
    const pathname = queue.shift()!;
    const res = await get(new URL(pathname, origin).toString()).catch((err) => {
      log.warn({ url: `${origin}${pathname}`, err: String(err).slice(0, 160) }, "sample_mirror.fetch_failed");
      return null;
    });
    if (!res || !res.ok) {
      if (pathname === "/") throw new Error(`the sample's home page didn't load (${res?.status ?? "no answer"})`);
      continue;
    }
    const final = new URL(res.url || `${origin}${pathname}`);
    if (final.origin !== origin) continue; // redirected off the sample: not ours to copy
    const type = res.headers.get("content-type") ?? "";
    const finalPath = decodeURIComponent(final.pathname);
    const file = fileFor(finalPath, type);
    const body = Buffer.from(await res.arrayBuffer());
    if (pathname === "/") home = body.toString("utf-8");
    // Pages answers an unknown address with the home page when the site has no 404 page: not a real file.
    else if (/text\/html/i.test(type) && home !== null && body.toString("utf-8") === home) continue;
    if (!file || saved.has(file)) continue;
    if (bytes + body.length > limits.maxBytes) throw new Error(`the sample is larger than ${Math.round(limits.maxBytes / 1048576)} MB`);

    const root = path.resolve(outDir);
    const dest = path.resolve(root, ...file.split("/"));
    if (!dest.startsWith(root + path.sep)) continue;
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, body);
    saved.add(file);
    bytes += body.length;

    const kind = /text\/html/i.test(type) ? "html" : /text\/css/i.test(type) ? "css" : /javascript/i.test(type) ? "js" : null;
    if (kind) {
      for (const p of linkedPaths(body.toString("utf-8"), kind, final.toString())) {
        if (!seen.has(p) && mirrorable(p)) {
          seen.add(p);
          queue.push(p);
        }
      }
    }
  }
  if (!saved.has("index.html")) throw new Error("the sample's home page wasn't saved");
  // A half-copied site would go live with missing pages: refuse instead.
  if (queue.length) throw new Error(`the sample has more than ${limits.maxFiles} files`);
  log.info({ liveUrl, files: saved.size, bytes }, "sample_mirror.done");
  return { files: saved.size, bytes };
}
