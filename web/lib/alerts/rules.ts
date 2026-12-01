/**
 * alerts/rules.ts — the "they said yes" team alert: when it fires, how it's de-duplicated, what it says. Pure.
 *
 * Inputs:  a TeamAlert (who, why, what they said, the drafted answer, where to open it)
 * Outputs: replyAlertReason · alertKey (one alert per reply / call / claim, one a day per lead for sample views) ·
 *          alertTelegram (HTML text) · alertEmail (subject + HTML) · waitingLine (the banner's words)
 * Used by: lib/alerts/notify.ts, lib/email/reply-ai-run.ts, components/YesWaitingBanner.tsx, lib/today/*
 *
 * Operator decisions (1 Dec 2026, competitor review item 3): a reply the AI labels Interested or Question, an AI call
 * that ends interested, and (items 5 / 7) an owner opening or claiming their sample site alert the team at once by
 * Telegram and a team email, and a banner on every page counts who is waiting. Nothing is sent to the business.
 */

export type AlertReason = "reply_interested" | "reply_question" | "call_interested" | "sample_viewed" | "sample_claimed";

export interface TeamAlert {
  reason: AlertReason;
  leadId: string;
  business: string;
  /** What they said / did, one line (the AI's summary of the reply or call, or what the sample site saw). */
  summary: string;
  /** The drafted answer, when there is one (email only). */
  draft: string | null;
  /** Where to act: the lead's Inbox thread or lead page. */
  link: string;
  /** From Test mode (a tester's reply or call): the alert says [TEST]. */
  test: boolean;
  /** The reply / call attempt that caused it (null for sample-site alerts, keyed by lead). */
  sourceId: string | null;
}

/** The alert for a labelled reply, or null. Never for a Redraft, a reply older than the latest, or an opted-out lead. */
export function replyAlertReason(
  category: string,
  o: { redraft?: boolean; isLatest?: boolean; optedOut?: boolean },
): AlertReason | null {
  if (o.redraft || o.isLatest === false || o.optedOut) return null;
  if (category === "interested") return "reply_interested";
  if (category === "question") return "reply_question";
  return null;
}

/** The de-duplication key: a second alert with the same key is never sent. A test alert has its own (":test"), so a
 *  tester's click never uses up the business's real one (review fix, 1 Dec 2026). */
export function alertKey(a: Pick<TeamAlert, "reason" | "leadId" | "sourceId"> & { test?: boolean }, now: Date = new Date()): string {
  const base =
    a.reason === "sample_viewed"
      ? `sample_viewed:${a.leadId}:${now.toISOString().slice(0, 10)}`
      : a.reason === "sample_claimed"
        ? `sample_claimed:${a.leadId}`
        : `${a.reason}:${a.sourceId ?? a.leadId}`;
  return a.test ? `${base}:test` : base;
}

const HEADLINE: Record<AlertReason, (b: string) => string> = {
  reply_interested: (b) => `${b} replied: interested`,
  reply_question: (b) => `${b} replied with a question`,
  call_interested: (b) => `${b} is interested (AI call)`,
  sample_viewed: (b) => `${b} is looking at their sample site`,
  sample_claimed: (b) => `${b} wants their sample site`,
};

/** The alert's headline ("Joe's Plumbing replied: interested"), also the bell's title; "" for a reason not known. */
export function alertHeadline(reason: string, business: string): string {
  const f = (HEADLINE as Record<string, ((b: string) => string) | undefined>)[reason];
  return f ? f(business || "A business") : "";
}

const ACTION: Record<AlertReason, string> = {
  reply_interested: "Answer now",
  reply_question: "Answer now",
  call_interested: "Ring them back",
  sample_viewed: "Call or email them now",
  sample_claimed: "Get in touch now",
};

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const testTag = (a: TeamAlert) => (a.test ? "[TEST] " : "");

/** The Telegram message (parse_mode HTML). The drafted answer stays out: it goes in the email and the Inbox. */
export function alertTelegram(a: TeamAlert): string {
  const head = HEADLINE[a.reason]("\u0000").split("\u0000");
  return [
    `${testTag(a)}<b>${esc(a.business)}</b>${esc(head[1] ?? "")}`,
    a.summary ? `“${esc(a.summary.slice(0, 400))}”` : "",
    `<a href="${esc(a.link)}">${ACTION[a.reason]}</a>`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The team email: the headline as subject; what they said, the drafted answer, the link. */
export function alertEmail(a: TeamAlert): { subject: string; html: string } {
  const subject = `${testTag(a)}${HEADLINE[a.reason](a.business)}`;
  const para = (s: string) => `<p>${esc(s).replace(/\n/g, "<br>")}</p>`;
  const html = [
    a.summary ? para(`What they said: ${a.summary}`) : "",
    a.draft ? `<p><b>Drafted answer</b> (nothing has been sent):</p><blockquote>${para(a.draft)}</blockquote>` : "",
    `<p><a href="${esc(a.link)}">${ACTION[a.reason]}: ${esc(a.link)}</a></p>`,
  ]
    .filter(Boolean)
    .join("\n");
  return { subject, html };
}

/** The banner's words: how many businesses wait for an answer and for how long, or null when none. */
export function waitingLine(count: number, oldestAt: string | null, now: Date = new Date()): string | null {
  if (count <= 0) return null;
  const who = count === 1 ? "1 business said yes and is waiting for an answer" : `${count} businesses said yes and are waiting for an answer`;
  const t = oldestAt ? Date.parse(oldestAt) : NaN;
  if (!Number.isFinite(t)) return who;
  const mins = Math.max(0, Math.round((now.getTime() - t) / 60_000));
  const age = mins < 60 ? `${mins} min` : mins < 48 * 60 ? `${Math.round(mins / 60)} h` : `${Math.round(mins / 1440)} days`;
  return `${who} (${count === 1 ? "" : "oldest "}${age})`;
}

/**
 * Who still waits for an answer (review fix, 1 Dec 2026): each lead's LATEST alert (never a sample view alone), kept
 * only while its Inbox thread needs a reply and nothing went out to it after that alert. So an old "yes" that we answered
 * never comes back as "waiting 26 days" when the lead writes again.
 */
export function pickWaiting(
  alerts: { leadId: string; at: string; reason: string; summary: string | null }[],
  needsReply: Set<string>,
  lastOutbound: Record<string, string>,
): { leadId: string; since: string; reason: string; summary: string | null }[] {
  const latest = new Map<string, { at: string; reason: string; summary: string | null }>();
  for (const a of alerts) {
    if (a.reason === "sample_viewed") continue;
    const cur = latest.get(a.leadId);
    if (!cur || a.at > cur.at) latest.set(a.leadId, { at: a.at, reason: a.reason, summary: a.summary });
  }
  const out: { leadId: string; since: string; reason: string; summary: string | null }[] = [];
  for (const [leadId, a] of latest) {
    if (!needsReply.has(leadId)) continue;
    const sent = lastOutbound[leadId];
    if (sent && sent > a.at) continue;
    out.push({ leadId, since: a.at, reason: a.reason, summary: a.summary });
  }
  return out.sort((x, y) => x.since.localeCompare(y.since));
}
