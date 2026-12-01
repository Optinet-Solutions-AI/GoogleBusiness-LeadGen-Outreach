import { describe, expect, it } from "vitest";
import { fileFor, linkedPaths, mirrorable, sampleSlug } from "./mirror-rules";

const PAGE = "https://joes.pages.dev/services/";

describe("linkedPaths", () => {
  it("finds same-site files in a page, nothing else", () => {
    const html = `
      <link rel="stylesheet" href="/_astro/index.abc.css">
      <script type="module" src='/_astro/hoisted.js'></script>
      <a href="../about/">About</a><a href="drains?x=1#top">Drains</a>
      <img src="https://lh3.googleusercontent.com/p/x.jpg"><img srcset="/img/a.webp 1x, /img/a@2x.webp 2x">
      <a href="mailto:joe@x.com">Mail</a><a href="tel:+1555">Call</a><a href="#contact">Jump</a>
      <div style="background:url('/img/bg.jpg')"></div>
      <a href="/cdn-cgi/l/email-protection">x</a><a href="/compare">Compare</a>
      <img src="data:image/png;base64,AAA">`;
    expect(linkedPaths(html, "html", PAGE).sort()).toEqual(
      ["/_astro/index.abc.css", "/_astro/hoisted.js", "/about/", "/services/drains", "/img/a.webp", "/img/a@2x.webp", "/img/bg.jpg"].sort(),
    );
  });
  it("finds fonts and imports in a stylesheet", () => {
    const css = `@import "/_astro/base.css"; @font-face{src:url(/fonts/inter.woff2) format("woff2")} .x{background:url("../img/y.png")}`;
    expect(linkedPaths(css, "css", "https://joes.pages.dev/_astro/index.css").sort()).toEqual(["/_astro/base.css", "/fonts/inter.woff2", "/img/y.png"]);
  });
});

describe("linkedPaths in scripts", () => {
  it("finds the chunks a script loads", () => {
    const js = `import{a as b}from"./client.Bx1.js";const c=()=>import("/_astro/page.D2.js");const u="https://cdn.x.com/a.js";const t="not/a/path.js"`;
    expect(linkedPaths(js, "js", "https://joes.pages.dev/_astro/hoisted.js").sort()).toEqual(["/_astro/client.Bx1.js", "/_astro/page.D2.js"]);
  });
});

describe("sampleSlug", () => {
  it("only a sample's own pages.dev address (not a deploy alias, not their domain)", () => {
    expect(sampleSlug("https://joes-plumbing.pages.dev")).toBe("joes-plumbing");
    expect(sampleSlug("https://joes-plumbing.pages.dev/")).toBe("joes-plumbing");
    expect(sampleSlug("https://abc123.joes-plumbing.pages.dev")).toBeNull();
    expect(sampleSlug("https://joesplumbing.com")).toBeNull();
    expect(sampleSlug(null)).toBeNull();
  });
});

describe("fileFor", () => {
  it("maps addresses the way Cloudflare Pages serves them", () => {
    expect(fileFor("/", "text/html; charset=utf-8")).toBe("index.html");
    expect(fileFor("/about/", "text/html")).toBe("about/index.html");
    expect(fileFor("/about", "text/html")).toBe("about.html");
    expect(fileFor("/_astro/x.css", "text/css")).toBe("_astro/x.css");
    expect(fileFor("/img/My Photo.jpg", "image/jpeg")).toBe("img/My Photo.jpg");
  });
  it("a missing file answered with the home page is not saved", () => {
    expect(fileFor("/robots.txt", "text/html")).toBeNull();
    expect(fileFor("/favicon.svg", "text/html")).toBeNull();
  });
  it("never Cloudflare's own files, our compare page or odd paths", () => {
    expect(fileFor("/cdn-cgi/scripts/x.js", "application/javascript")).toBeNull();
    expect(fileFor("/compare", "text/html")).toBeNull();
    expect(mirrorable("/a/../b")).toBe(false);
    expect(mirrorable("relative")).toBe(false);
  });
});
