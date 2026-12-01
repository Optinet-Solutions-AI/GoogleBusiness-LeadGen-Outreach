import { describe, expect, it } from "vitest";
import vm from "node:vm";
import { appAddressUsable, BAR_TEXT, barAllowed, injectSampleBar, pageKind, replyAddress, sampleBarSnippet, stripSampleBar, type BarConfig } from "./bar";

const CFG: BarConfig = {
  leadId: "11111111-2222-3333-4444-555555555555",
  token: "a".repeat(32),
  business: "Joe's <Plumbing> & Sons",
  apiBase: "https://app.example.com/",
  replyEmail: "grace@rp.rateupdigital.com",
  page: "home",
};

describe("sampleBarSnippet", () => {
  it("names the business (escaped), offers Yes + Reply by email, and no price", () => {
    const s = sampleBarSnippet(CFG);
    expect(s).toContain("This sample was made for <b>Joe&#39;s &lt;Plumbing&gt; &amp; Sons</b>. Want it live on your own address?");
    expect(s).toContain("Yes, I want it");
    expect(s).toContain('href="mailto:grace@rp.rateupdigital.com?subject=');
    expect(s).not.toMatch(/\$\s?\d|price|per month/i);
  });
  it("leaves Reply by email out when there is no mailbox", () => {
    const s = sampleBarSnippet({ ...CFG, replyEmail: null });
    expect(s).not.toContain('class="rb-mail"');
    expect(s).not.toContain("mailto:");
  });
  it("never lets the business name break out of the script", () => {
    const s = sampleBarSnippet({ ...CFG, business: "</script><script>alert(1)</script> $& $'" });
    expect(s.match(/<\/script>/g)?.length).toBe(1);
    expect(s).toContain("$&");
  });
});

describe("injectSampleBar", () => {
  const snip = sampleBarSnippet(CFG);
  it("goes just before the last </body>", () => {
    const out = injectSampleBar("<html><body><p>Hi</p></BODY></html>", snip);
    expect(out.indexOf("rateup-sample-bar")).toBeLessThan(out.indexOf("</BODY>"));
    expect(out.startsWith("<html><body><p>Hi</p>")).toBe(true);
  });
  it("publishing again replaces the bar instead of adding a second one", () => {
    const once = injectSampleBar("<body>x</body>", snip);
    const twice = injectSampleBar(once, sampleBarSnippet({ ...CFG, business: "New name" }));
    expect(twice.match(/<!--rateup-sample-bar-->/g)?.length).toBe(1);
    expect(twice).toContain("New name");
    expect(stripSampleBar(twice)).toBe("<body>x</body>");
  });
  it("a page without </body> gets it at the end", () => {
    expect(injectSampleBar("<p>x</p>", snip).startsWith("<p>x</p>\n<!--rateup-sample-bar-->")).toBe(true);
  });
});

describe("small rules", () => {
  it("reply address: the mailbox that emailed them, else the first active one", () => {
    expect(replyAddress("ethan@rp.x.com", "grace@rp.y.com")).toBe("ethan@rp.x.com");
    expect(replyAddress(null, "grace@rp.y.com")).toBe("grace@rp.y.com");
    expect(replyAddress("not an email", "")).toBeNull();
  });
  it("no bar on a handed-over site", () => {
    expect(barAllowed({ custom_domain: "joes.com" })).toBe(false);
    expect(barAllowed({ custom_domain: null })).toBe(true);
    expect(barAllowed({ custom_domain: null, stage: "improved" })).toBe(false);
    expect(barAllowed({ custom_domain: null, stage: "outreached" })).toBe(true);
  });
  it("page kinds", () => {
    expect(pageKind("index.html")).toBe("home");
    expect(pageKind("/compare.html")).toBe("compare");
    expect(pageKind("about\\index.html")).toBe("page");
  });
});

// ── The browser script, run against a tiny fake page ─────────────────────────
type Listener = (e?: unknown) => void;
function fakePage(o: { host?: string; hash?: string; webdriver?: boolean; framed?: boolean; stored?: Record<string, string>; noStorage?: boolean } = {}) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const winL: Record<string, Listener[]> = {};
  const docL: Record<string, Listener[]> = {};
  let clock = 1_000_000;
  let timer: (() => void) | null = null;
  const store: Record<string, string> = { ...(o.stored ?? {}) };
  const el = (extra: Record<string, unknown> = {}) => ({ style: {} as Record<string, string>, textContent: "", disabled: false, onclick: null as null | (() => void), ...extra });
  const msg = el();
  const yes = el();
  const mail = el();
  const close = el();
  const bar = { hidden: true, offsetHeight: 44, querySelector: (s: string) => ({ ".rb-msg": msg, ".rb-yes": yes, ".rb-mail": mail, ".rb-close": close })[s] ?? null };
  const doc = {
    visibilityState: "visible",
    getElementById: (id: string) => (id === "rateup-bar" ? bar : null),
    createElement: () => ({ style: {} as Record<string, string>, setAttribute() {} }),
    body: { appendChild() {} },
    documentElement: { scrollTop: 0 },
    addEventListener: (t: string, f: Listener) => (docL[t] ??= []).push(f),
  };
  const win: Record<string, unknown> = {
    pageYOffset: 0,
    addEventListener: (t: string, f: Listener) => (winL[t] ??= []).push(f),
  };
  win.self = win;
  win.top = o.framed ? {} : win;
  const fetch = (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return Promise.resolve({ ok: true });
  };
  win.fetch = fetch;
  const storage = o.noStorage
    ? { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } }
    : { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v) };
  const ctx = vm.createContext({
    document: doc,
    window: win,
    navigator: { webdriver: !!o.webdriver },
    location: { hostname: o.host ?? "joes-plumbing.pages.dev", hash: o.hash ?? "", pathname: "/", search: "" },
    history: { replaceState() {} },
    localStorage: storage,
    fetch,
    Date: { now: () => clock },
    setInterval: (f: () => void) => ((timer = f), 1),
    clearInterval: () => void (timer = null),
    JSON,
    Math,
    Error,
  });
  const code = /<script>([\s\S]*)<\/script>/.exec(sampleBarSnippet(CFG))![1];
  vm.runInContext(code, ctx);
  return {
    calls,
    bar,
    msg,
    yes,
    store,
    wait(seconds: number) {
      for (let i = 0; i < seconds; i++) {
        clock += 1000;
        timer?.();
      }
    },
    fire(target: "win" | "doc", type: string) {
      for (const f of (target === "win" ? winL : docL)[type] ?? []) f();
    },
    scrollTo(y: number) {
      win.pageYOffset = y;
      for (const f of winL.scroll ?? []) f();
    },
    hide() {
      doc.visibilityState = "hidden";
      for (const f of docL.visibilitychange ?? []) f();
    },
  };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("the bar's script", () => {
  it("shows the bar and counts one visit after 10 seconds on screen", () => {
    const p = fakePage();
    expect(p.bar.hidden).toBe(false);
    p.wait(9);
    expect(p.calls).toHaveLength(0);
    p.wait(1);
    p.wait(30);
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0].url).toBe("https://app.example.com/api/sites/visit");
    expect(p.calls[0].body).toMatchObject({ lead: CFG.leadId, token: CFG.token, page: "home", seconds: 10, scrolled: false });
  });
  it("time with the tab hidden doesn't count", () => {
    const p = fakePage();
    p.hide();
    p.wait(60);
    expect(p.calls).toHaveLength(0);
  });
  it("a scroll counts at once, but only after a real touch / wheel / key", () => {
    const p = fakePage();
    p.scrollTo(400); // a scroll with no input first (e.g. jumping to an anchor) is not a person
    expect(p.calls).toHaveLength(0);
    p.fire("win", "wheel");
    p.scrollTo(500);
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0].body.scrolled).toBe(true);
  });
  it("our screenshot worker (webdriver) sees no bar and is never counted", () => {
    const p = fakePage({ webdriver: true });
    p.wait(60);
    expect(p.bar.hidden).toBe(true);
    expect(p.calls).toHaveLength(0);
  });
  it("inside a frame (the compare page) it does nothing", () => {
    const p = fakePage({ framed: true });
    p.wait(60);
    expect(p.bar.hidden).toBe(true);
    expect(p.calls).toHaveLength(0);
  });
  it("on their own domain (after handover) it does nothing", () => {
    const p = fakePage({ host: "joesplumbing.com" });
    p.wait(60);
    expect(p.bar.hidden).toBe(true);
    expect(p.calls).toHaveLength(0);
  });
  it("opened from our dashboard (#rateup-preview): remembered, never counted, the button sends nothing", () => {
    const p = fakePage({ hash: "#rateup-preview" });
    expect(p.store.rateup_preview).toBe("1");
    p.wait(60);
    p.yes.onclick!();
    expect(p.calls).toHaveLength(0);
    expect(p.msg.textContent).toBe(BAR_TEXT.preview);
    // Later visits from that browser (no hash) stay uncounted.
    const again = fakePage({ stored: { rateup_preview: "1" } });
    again.wait(60);
    expect(again.calls).toHaveLength(0);
  });
  it("storage blocked: still works, the preview hash still stops counting", () => {
    expect(() => fakePage({ noStorage: true })).not.toThrow();
    const p = fakePage({ noStorage: true, hash: "#rateup-preview" });
    p.wait(60);
    expect(p.calls).toHaveLength(0);
  });
  it("Yes, I want it: one claim call, then thanks", async () => {
    const p = fakePage();
    p.yes.onclick!();
    await flush();
    expect(p.calls.map((c) => c.url)).toEqual(["https://app.example.com/api/sites/claim"]);
    expect(p.msg.textContent).toBe(BAR_TEXT.thanks);
    expect(p.store[`rateup_claimed_${CFG.leadId}`]).toBe("1");
  });
});

describe("appAddressUsable (review fix, 1 Dec 2026)", () => {
  it("only a public https address: a bar that calls localhost would fail for every visitor", () => {
    expect(appAddressUsable("https://app.rateupdigital.com")).toBe(true);
    expect(appAddressUsable("http://localhost:3000")).toBe(false);
    expect(appAddressUsable("https://localhost:3000")).toBe(false);
    expect(appAddressUsable("http://app.example.com")).toBe(false);
    expect(appAddressUsable("")).toBe(false);
  });
});
