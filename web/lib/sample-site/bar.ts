/**
 * sample-site/bar.ts — the "This sample was made for you" bar every sample site carries, and how it is put in. Pure.
 *
 * Inputs:  BarConfig (lead id + token, business name, our app's address, the mailbox that emailed them, which page)
 * Outputs: sampleBarSnippet(cfg) → the HTML block (style + bar + script) · injectSampleBar(html, snippet) → the page with
 *          the bar (replaces an older bar, so publishing again is safe) · stripSampleBar(html) · pageKind(file) ·
 *          replyAddress(...) · barAllowed(lead)
 * Used by: lib/pipeline/sample-publish.ts (every sample, at deploy), lib/sample-site/compare.ts (the compare page)
 *
 * Operator decisions (1 Dec 2026, competitor review items 5 / 7): a slim bar, no price, "Yes, I want it" + "Reply by
 * email". The same script counts a visit ONLY for a real person: never our screenshot / website-check worker
 * (navigator.webdriver), never a browser that opened the sample from our dashboard (#rateup-preview, remembered in that
 * site's storage), never an email program that pre-opens links (needs JS, ~10 s on screen or a scroll after a real
 * touch / wheel / key). The bar shows only on *.pages.dev (a handed-over site on their own domain stays clean) and
 * never inside a frame (the compare page shows the sample in one; the outer page counts).
 */

export type SamplePage = "home" | "compare" | "page";

export interface BarConfig {
  leadId: string;
  token: string;
  business: string;
  /** Our app's public address (env.PUBLIC_BASE_URL): the visit / claim calls go to <apiBase>/api/sites/*. */
  apiBase: string;
  /** The mailbox that emailed them (Reply by email); null = the link is left out. */
  replyEmail: string | null;
  page: SamplePage;
}

/** Seconds on screen that count as a real visit (when they don't scroll first). */
export const DWELL_SECONDS = 10;

export const BAR_TEXT = {
  thanks: "Thanks, we'll be in touch today.",
  failed: "That didn't go through. Please use Reply by email.",
  failedNoMail: "That didn't go through. Please try again in a minute.",
  preview: "Preview: this button tells us when the business clicks it. Nothing was sent.",
} as const;

const START = "<!--rateup-sample-bar-->";
const END = "<!--/rateup-sample-bar-->";
const BLOCK = /<!--rateup-sample-bar-->[\s\S]*?<!--\/rateup-sample-bar-->\s*/g;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

/** JSON safe inside a <script> (no "</script>", no line separators). */
function scriptJson(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c").split(LS).join("\\u2028").split(PS).join("\\u2029");
}

const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i;

/** The address "Reply by email" opens: the mailbox that emailed them, else the first active mailbox, else none. */
export function replyAddress(seqSender: string | null | undefined, firstActive: string | null | undefined): string | null {
  for (const a of [seqSender, firstActive]) {
    const v = (a ?? "").trim();
    if (EMAIL.test(v)) return v;
  }
  return null;
}

/** Stages where the site is being made theirs (after the meeting): no "want it?" bar any more. */
const THEIRS = new Set(["improved", "handed_over", "closed_won"]);

/** No bar once the sample is becoming their real site (Improve, handover, won) or has their domain attached. */
/**
 * Can a sample's bar reach our app at this address? Only a public https one (review fix, 1 Dec 2026): with the
 * localhost default every "Yes" would fail and every visit be lost, so the sample is published without a bar instead.
 */
export function appAddressUsable(base: string): boolean {
  try {
    const u = new URL(base);
    return u.protocol === "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1";
  } catch {
    return false;
  }
}

export function barAllowed(lead: { custom_domain?: string | null; stage?: string | null }): boolean {
  return !(lead.custom_domain ?? "").trim() && !THEIRS.has(lead.stage ?? "");
}

/** Which page a built file is (the visit says whether they opened the sample itself or the compare page). */
export function pageKind(relPath: string): SamplePage {
  const p = relPath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  if (p === "index.html") return "home";
  if (p === "compare.html") return "compare";
  return "page";
}

const CSS = [
  "#rateup-bar{position:fixed;left:0;right:0;bottom:0;z-index:2147483000;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 14px;",
  "margin:0;padding:8px 40px calc(8px + env(safe-area-inset-bottom,0px)) 14px;background:#111827;color:#f9fafb;",
  "font:14px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;text-align:center;box-shadow:0 -2px 10px rgba(0,0,0,.18)}",
  "#rateup-bar[hidden]{display:none!important}",
  "#rateup-bar *{box-sizing:border-box}",
  "#rateup-bar .rb-msg{margin:0;color:#f9fafb;font:inherit}",
  "#rateup-bar .rb-msg b{font-weight:600}",
  "#rateup-bar .rb-actions{display:inline-flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 14px}",
  "#rateup-bar button,#rateup-bar a{all:unset;cursor:pointer;font:inherit}",
  "#rateup-bar .rb-yes{background:#f9fafb;color:#111827;font-weight:600;padding:6px 14px;border-radius:999px;white-space:nowrap}",
  "#rateup-bar .rb-yes:hover{background:#e5e7eb}",
  "#rateup-bar .rb-yes[disabled]{opacity:.6;cursor:default}",
  "#rateup-bar .rb-mail{color:#f9fafb;text-decoration:underline;white-space:nowrap}",
  "#rateup-bar .rb-close{position:absolute;right:10px;top:50%;transform:translateY(-50%);width:24px;height:24px;line-height:24px;text-align:center;color:#9ca3af;font-size:18px}",
  "#rateup-bar .rb-close:hover{color:#f9fafb}",
  "#rateup-bar button:focus-visible,#rateup-bar a:focus-visible{outline:2px solid #93c5fd;outline-offset:2px}",
  "@media (max-width:480px){#rateup-bar{font-size:13px;padding-left:10px}}",
].join("");

/** The browser script (ES5, no libraries). Reads its settings from the JSON in RATEUP_CFG. */
const SCRIPT = `(function(){
var C=RATEUP_CFG,d=document,w=window;
try{if(w.self!==w.top)return;}catch(e){return;}
var h=location.hostname;
if(!/\\.pages\\.dev$/i.test(h)&&h!=='localhost'&&h!=='127.0.0.1')return;
if(navigator.webdriver)return;
var bar=d.getElementById('rateup-bar');if(!bar)return;
var preview=false;
try{if(location.hash==='#rateup-preview'){localStorage.setItem('rateup_preview','1');try{history.replaceState(null,'',location.pathname+location.search);}catch(e){}}
preview=localStorage.getItem('rateup_preview')==='1';}catch(e){preview=location.hash==='#rateup-preview';}
var space=d.createElement('div');space.setAttribute('aria-hidden','true');d.body.appendChild(space);
function size(){space.style.height=bar.hidden?'0px':bar.offsetHeight+'px';}
bar.hidden=false;size();w.addEventListener('resize',size);
var msg=bar.querySelector('.rb-msg'),yes=bar.querySelector('.rb-yes'),mail=bar.querySelector('.rb-mail'),x=bar.querySelector('.rb-close');
function say(t,done){msg.textContent=t;if(done&&yes)yes.style.display='none';size();}
function post(kind,body){body.lead=C.lead;body.token=C.token;body.page=C.page;
if(!w.fetch)return{then:function(a,b){if(b)b();return this;},catch:function(){}};
return fetch(C.api+'/api/sites/'+kind,{method:'POST',mode:'cors',keepalive:true,headers:{'Content-Type':'text/plain'},body:JSON.stringify(body)});}
var ck='rateup_claimed_'+C.lead;
try{if(localStorage.getItem(ck)==='1')say(C.thanks,true);}catch(e){}
if(x)x.onclick=function(){bar.hidden=true;size();};
if(yes)yes.onclick=function(){
if(preview){say(C.previewText,false);return;}
yes.disabled=true;
post('claim',{}).then(function(r){if(!r||!r.ok)throw new Error('x');try{localStorage.setItem(ck,'1');}catch(e){}say(C.thanks,true);},
function(){yes.disabled=false;say(mail?C.failed:C.failedNoMail,false);});};
if(preview)return;
var sent=false,seen=0,since=d.visibilityState==='visible'?Date.now():0,touched=false,scrolled=false,t;
function add(){if(since){var n=Date.now();seen+=n-since;since=n;}}
d.addEventListener('visibilitychange',function(){if(d.visibilityState==='visible'){since=Date.now();}else{add();since=0;}});
function touch(){touched=true;}
var evs=['wheel','touchstart','pointerdown','keydown'];
for(var i=0;i<evs.length;i++)w.addEventListener(evs[i],touch,{passive:true,capture:true});
function send(){if(sent)return;sent=true;clearInterval(t);add();
var p=post('visit',{seconds:Math.round(seen/1000),scrolled:scrolled});if(p&&p.then)p.then(null,function(){});}
w.addEventListener('scroll',function(){var y=w.pageYOffset||(d.documentElement&&d.documentElement.scrollTop)||0;if(touched&&y>40){scrolled=true;send();}},{passive:true});
t=setInterval(function(){add();if(seen>=C.dwell*1000)send();},1000);
})();`;

/** The bar's whole HTML block (put just before </body>). */
export function sampleBarSnippet(cfg: BarConfig): string {
  const business = cfg.business.trim() || "your business";
  const subject = `Our sample website (${business})`;
  const mail = cfg.replyEmail
    ? `<a class="rb-mail" href="${esc(`mailto:${cfg.replyEmail}?subject=${encodeURIComponent(subject)}`)}">Reply by email</a>`
    : "";
  const json = scriptJson({
    lead: cfg.leadId,
    token: cfg.token,
    page: cfg.page,
    api: cfg.apiBase.replace(/\/+$/, ""),
    dwell: DWELL_SECONDS,
    thanks: BAR_TEXT.thanks,
    failed: BAR_TEXT.failed,
    failedNoMail: BAR_TEXT.failedNoMail,
    previewText: BAR_TEXT.preview,
  });
  return [
    START,
    `<style>${CSS}</style>`,
    `<div id="rateup-bar" role="region" aria-label="About this sample" hidden>` +
      `<p class="rb-msg">This sample was made for <b>${esc(business)}</b>. Want it live on your own address?</p>` +
      `<span class="rb-actions"><button type="button" class="rb-yes">Yes, I want it</button>${mail}</span>` +
      `<button type="button" class="rb-close" aria-label="Hide this bar">&times;</button>` +
      `</div>`,
    // A function replacer: a "$&" in a business name must stay text.
    `<script>${SCRIPT.replace("RATEUP_CFG", () => json)}</script>`,
    END,
  ].join("\n");
}

/** The page without any bar we put in earlier. */
export function stripSampleBar(html: string): string {
  return html.replace(BLOCK, "");
}

/** The page with the bar just before its last </body> (or at the end); an older bar is replaced, never doubled. */
export function injectSampleBar(html: string, snippet: string): string {
  const clean = stripSampleBar(html);
  const at = clean.toLowerCase().lastIndexOf("</body>");
  if (at === -1) return `${clean}\n${snippet}\n`;
  return `${clean.slice(0, at)}${snippet}\n${clean.slice(at)}`;
}
