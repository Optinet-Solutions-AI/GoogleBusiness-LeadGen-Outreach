/**
 * test-mode-rules.ts — Test mode: while it's on, nothing reaches a real business: every send goes to a test contact
 * instead (operator, 26 Nov 2026: "safeguards so QA won't make a mistake"; redirect instead of block, 28 Nov 2026). Pure.
 *
 * Inputs:  the setting (on / off + the allowed emails, phones and website hosts) and one address to check
 * Outputs: allowEmail / allowPhone / allowUrl (true = may be sent to), the plain refusal text, parseTestMode,
 *          addContact / removeContact (QA edits the test list: emails and phones only; never on / off, never hosts),
 *          withHistory / testPeriods / inTestPeriod (when it was on: lib/analytics/cost-per-reply.ts leaves it out),
 *          testRecipient / testSubject (who a send goes to instead, and the "[TEST → real] subject" tag),
 *          testTagAddress / isTestSender (replies from a test inbox), testFormUrl (the test contact page), the texts
 * Used by: lib/test-mode.ts (loads the setting), every send point (email-sender, contact-form runs, call scheduler,
 *          quick calls, mobivate, batch email, brain approve), the dashboard banner
 *
 * Redirect (28 Nov 2026, spec docs/superpowers/specs/2026-11-28-test-mode-redirect-design.md): a real recipient is
 * swapped for a test contact chosen by the real address / number (stable), so real batches run end to end.
 * Fail-closed: a setting that can't be read is ON with empty lists, so there is no test contact and nothing is sent. Only the operator turns it
 * off: since 30 Nov 2026 with the chip's switch (components/TestModeChip.tsx), or web/scripts/test-mode.ts. QA adds their own email / phone on the Test
 * list page (operator, 26 Nov 2026).
 */

export interface TestMode {
  on: boolean;
  emails: string[];
  phones: string[];
  /** Website hosts whose contact forms may be filled (e.g. the app itself, for /test-form). */
  hosts: string[];
  /** When Test mode was switched on / off (27 Nov 2026; absent = on since TEST_MODE_SINCE, never switched). */
  history?: TestSwitch[];
}

export interface TestSwitch {
  on: boolean;
  at: string;
}

/** Test mode started with migration 075; activity before this was real. */
export const TEST_MODE_SINCE = "2026-11-26T00:00:00.000Z";
const HISTORY_MAX = 200;

/** What is used when the setting can't be read: everything blocked. */
export const CLOSED: TestMode = { on: true, emails: [], phones: [], hosts: [] };

export const TEST_MODE_TEXT =
  "Test mode is on and the Test list has no test contact for this, so nothing was sent (a real business is never contacted in Test mode). Add one on the Test list page.";

export const TEST_FORM_TEXT =
  "Test mode is on but the app's address isn't set on the worker (PUBLIC_BASE_URL), so the test contact page can't be used. Nothing was sent.";

export const TEST_BANNER_TEXT = "Test mode: everything is sent to the test list instead of the business.";

const cleanEmail = (e: string) => e.trim().toLowerCase();
/** The last 10 digits: "+1 (512) 555-0123", "5125550123" and "+15125550123" are the same number. */
const phoneKey = (p: string) => p.replace(/\D/g, "").slice(-10);
const cleanHost = (h: string) => h.trim().toLowerCase().replace(/^www\./, "");

function hostOf(url: string): string | null {
  try {
    return cleanHost(new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname);
  } catch {
    return null;
  }
}

/** The stored JSON as a TestMode; anything unreadable → CLOSED (fail-closed). `on` is false only when it says so. */
export function parseTestMode(raw: unknown): TestMode {
  if (!raw || typeof raw !== "object") return CLOSED;
  const r = raw as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []);
  const history = Array.isArray(r.history)
    ? r.history.filter((h): h is TestSwitch => !!h && typeof h === "object" && typeof (h as TestSwitch).on === "boolean" && typeof (h as TestSwitch).at === "string" && Number.isFinite(Date.parse((h as TestSwitch).at)))
    : null;
  return {
    on: r.on !== false,
    emails: list(r.emails).map(cleanEmail),
    phones: list(r.phones).filter((p) => phoneKey(p).length >= 7),
    hosts: list(r.hosts).map(cleanHost),
    ...(history ? { history: history.map((h) => ({ on: h.on, at: h.at })) } : {}),
  };
}

/** The setting to save: `next`, keeping `prev`'s history, plus one entry when on / off changed. */
export function withHistory(prev: TestMode, next: TestMode, now: Date): TestMode {
  const history = [...(prev.history ?? [])];
  if (prev.on !== next.on) history.push({ on: next.on, at: now.toISOString() });
  const { history: _drop, ...rest } = next;
  void _drop;
  return history.length ? { ...rest, history: history.slice(-HISTORY_MAX) } : rest;
}

/** When Test mode was on, oldest first: from TEST_MODE_SINCE, opened / closed by each switch, the last one open until now. */
export function testPeriods(m: TestMode, now: Date): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  const switches = [...(m.history ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  // Before the first switch it was on (075 started it on), unless the first switch turned it on.
  let openFrom: string | null = switches[0]?.on === true ? null : TEST_MODE_SINCE;
  for (const s of switches) {
    const at = new Date(s.at).toISOString();
    if (s.on && openFrom === null) openFrom = at;
    else if (!s.on && openFrom !== null) {
      out.push({ from: openFrom, to: at });
      openFrom = null;
    }
  }
  if (openFrom !== null && m.on) out.push({ from: openFrom, to: now.toISOString() });
  return out;
}

export function inTestPeriod(at: string, periods: { from: string; to: string }[]): boolean {
  const t = Date.parse(at);
  return Number.isFinite(t) && periods.some((p) => t >= Date.parse(p.from) && t < Date.parse(p.to));
}

export function allowEmail(m: TestMode, email: string | null | undefined): boolean {
  if (!m.on) return true;
  return !!email && m.emails.includes(cleanEmail(email));
}

export function allowPhone(m: TestMode, phone: string | null | undefined): boolean {
  if (!m.on) return true;
  const k = phone ? phoneKey(phone) : "";
  return k.length >= 7 && m.phones.some((p) => phoneKey(p) === k);
}

/** A contact page / website: its host must be on the list (www. ignored). */
export function allowUrl(m: TestMode, url: string | null | undefined): boolean {
  if (!m.on) return true;
  const h = url ? hostOf(url) : null;
  return !!h && m.hosts.includes(h);
}

export type ContactKind = "email" | "phone";
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/** A phone number with its country code ("+1 512 555 0123"): "+" and 8–15 digits, kept as +digits. */
function cleanPhone(raw: string): string | null {
  const t = raw.trim();
  if (!t.startsWith("+")) return null;
  const digits = t.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 && /^[+\d\s().-]+$/.test(t) ? `+${digits}` : null;
}

/** Add a test email / phone. Test mode's on / off and the website list are never changed here. */
export function addContact(m: TestMode, kind: ContactKind, raw: string): { ok: true; mode: TestMode } | { ok: false; message: string } {
  if (kind === "email") {
    const e = cleanEmail(raw);
    if (!EMAIL_RX.test(e)) return { ok: false, message: "That doesn't look like an email address." };
    if (m.emails.includes(e)) return { ok: false, message: "That email is already on the test list." };
    return { ok: true, mode: { ...m, emails: [...m.emails, e] } };
  }
  const p = cleanPhone(raw);
  if (!p) return { ok: false, message: "Type the full number with its country code, starting with + (e.g. +63 917 123 4567)." };
  if (m.phones.some((x) => phoneKey(x) === phoneKey(p))) return { ok: false, message: "That number is already on the test list." };
  return { ok: true, mode: { ...m, phones: [...m.phones, p] } };
}

/** Remove a test email / phone (anything else is left as it is). */
export function removeContact(m: TestMode, kind: ContactKind, raw: string): TestMode {
  if (kind === "email") return { ...m, emails: m.emails.filter((e) => e !== cleanEmail(raw)) };
  const k = phoneKey(raw);
  return { ...m, phones: m.phones.filter((p) => phoneKey(p) !== k) };
}

/* ---------------------------------------------------------------- redirect (28 Nov 2026) ------------------------ */

/** 32-bit FNV-1a: a stable pick, so one business always goes to the same test contact. */
function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Who a send goes to. Off → the real one. On → the real one when it's on the test list, else a test contact of that
 * kind (chosen by the real value); null when there's none (nothing is sent). No real value → null in every mode.
 */
export function testRecipient(m: TestMode, kind: "email" | "phone", real: string | null | undefined): { to: string; redirected: boolean } | null {
  const value = (real ?? "").trim();
  if (!value) return null;
  if (!m.on) return { to: value, redirected: false };
  if (kind === "email" ? allowEmail(m, value) : allowPhone(m, value)) return { to: value, redirected: false };
  const list = kind === "email" ? m.emails : m.phones;
  if (!list.length) return null;
  const key = kind === "email" ? cleanEmail(value) : phoneKey(value);
  return { to: list[fnv(key) % list.length], redirected: true };
}

export function testSubject(subject: string, real: string): string {
  return `[TEST → ${real}] ${subject}`;
}

/** The real address in a "[TEST → x]" tag (also after "Re:"), lower-cased; null without one. */
export function testTagAddress(subject: string | null | undefined): string | null {
  const m = (subject ?? "").match(/\[TEST\s*→\s*([^\]\s]+)\s*\]/i);
  return m ? cleanEmail(m[1]) : null;
}

/** A reply from a tester: the sender is on the test email list (on or off) and isn't the lead's own email. */
export function isTestSender(m: TestMode, from: string | null | undefined, leadEmail: string | null | undefined): boolean {
  const f = cleanEmail(from ?? "");
  return !!f && m.emails.includes(f) && f !== cleanEmail(leadEmail ?? "");
}

/** The RateUp test contact page on the app's own address; null when the address is unset or local. */
export function testFormUrl(baseUrl: string | null | undefined): string | null {
  const base = (baseUrl ?? "").trim().replace(/\/+$/, "");
  if (!base) return null;
  const h = hostOf(base);
  if (!h || h === "localhost" || h === "127.0.0.1") return null;
  return `${base}/test-form`;
}

/** What the test list lacks for these channels while Test mode is on (Brain Approve); null = nothing missing. */
export function testModeGap(m: TestMode, channels: ("email" | "form" | "call")[], o: { formsReady?: boolean } = {}): string | null {
  if (!m.on) return null;
  // Contact forms go to <PUBLIC_BASE_URL>/test-form in Test mode: without it every form would fail one by one.
  if (channels.includes("form") && o.formsReady === false)
    return "Test mode is on but the app's address isn't set (PUBLIC_BASE_URL), so contact forms can't go to the test page. Untick contact forms, or set it first.";
  if (channels.includes("email") && !m.emails.length) return "Test mode is on and the Test list has no test email, so nothing would be sent. Add one on the Test list page.";
  if (channels.includes("call") && !m.phones.length) return "Test mode is on and the Test list has no test phone, so no call would be made. Add one on the Test list page.";
  return null;
}

/** The rows that happened while Test mode was off (Templates → Results leaves test sends and replies out). */
export function outsideTestPeriods<T extends { at: string }>(rows: T[], periods: { from: string; to: string }[]): T[] {
  return periods.length ? rows.filter((r) => !inTestPeriod(r.at, periods)) : rows;
}

/**
 * A reply from a tester (review fix, 28 Nov 2026): the sender is on the test list, OR the reply carries a "[TEST → …]"
 * tag, OR we emailed this lead at the sender's address — and the sender isn't the lead's own email. So a tester who
 * left the list, or a failed settings read (empty list), still never opts a real business out.
 */
export function isTesterReply(m: TestMode, o: { from: string | null | undefined; subject: string | null | undefined; leadEmail: string | null | undefined; sentTo: string[] }): boolean {
  const f = cleanEmail(o.from ?? "");
  if (!f || f === cleanEmail(o.leadEmail ?? "")) return false;
  return m.emails.includes(f) || testTagAddress(o.subject) !== null || o.sentTo.map(cleanEmail).includes(f);
}

/** The number a queued call actually dials and whether it's a test call (Call logs label it). null = none (held). */
export function dialTarget(m: TestMode, testPhone: string | null, real: string | null): { phone: string; isTest: boolean } | null {
  const r = testRecipient(m, "phone", testPhone ?? real);
  if (!r) return null;
  return { phone: r.to, isTest: Boolean(testPhone) || r.redirected };
}

/**
 * Like testRecipient, with a daily cap per test inbox (Meny, 27 Nov 2026: "you're going to kill the domain"). The usual
 * test inbox while it's under `cap` sends in the last 24 h, else another test inbox under the cap (list order); every
 * inbox full → "full" (automatic emails wait, a hand send is refused). A lead whose own address is a test address is
 * never capped. No test email → null.
 */
export function testInbox(m: TestMode, real: string, sentToday: Record<string, number>, cap: number): { to: string; redirected: boolean } | "full" | null {
  const r = testRecipient(m, "email", real);
  if (!r || !r.redirected) return r;
  const under = (a: string) => (sentToday[cleanEmail(a)] ?? 0) < cap;
  if (under(r.to)) return r;
  const other = m.emails.find((a) => a !== r.to && under(a));
  return other ? { to: other, redirected: true } : "full";
}

export function TEST_INBOX_FULL_TEXT(addr: string, cap: number): string {
  return `Test mode: ${addr} already got ${cap} test emails today, so this one wasn't sent. Try tomorrow, or add another test address.`;
}

export function TEST_CAP_TEXT(cap: number): string {
  return `Each test inbox gets at most ${cap} emails a day; the rest wait for the next day.`;
}

/** Where the redirected emails of these leads go while Test mode is on: per test address, how many (29 Nov 2026). */
export function testInboxSummary(m: TestMode, emails: (string | null | undefined)[]): { address: string; count: number }[] {
  if (!m.on) return [];
  const counts = new Map<string, number>();
  for (const e of emails) {
    const r = testRecipient(m, "email", e);
    if (r?.redirected) counts.set(r.to, (counts.get(r.to) ?? 0) + 1);
  }
  return [...counts.entries()].map(([address, count]) => ({ address, count }));
}

/** The warning shown before the Test mode switch is flipped (30 Nov 2026: a switch in the app, operator decision). */
export function switchText(toOn: boolean): { title: string; body: string; confirm: string } {
  const lag = "It can take up to a minute to apply everywhere.";
  return toOn
    ? { title: "Back to Test mode?", body: `From now on everything goes to the test list instead of real businesses. ${lag}`, confirm: "Proceed" }
    : { title: "Go live?", body: `From now on emails, contact forms and AI calls go to real businesses, including jobs that are already running. ${lag}`, confirm: "Proceed" };
}

/** The text behind the Test mode chip's (i): what the old blue strip said. */
export function testModeInfo(on: boolean, contacts: number): string {
  return on
    ? `Nothing is sent to a real business. Everything goes to the test list instead (${contacts} test contact${contacts === 1 ? "" : "s"}): emails to a test address (subject "[TEST → the business's address]"), contact forms to the RateUp test form, AI calls to a test phone.`
    : "Live: emails, contact forms and AI calls go to real businesses.";
}
