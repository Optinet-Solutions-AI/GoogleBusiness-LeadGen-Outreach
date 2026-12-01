/**
 * watchdog/rules.ts — the outreach watchdog's fixed rules: what counts as a mistake worth stopping everything for, and
 * what only warns (1 Dec 2026, workflows/stop_outreach.md). Pure.
 *
 * Inputs:  what went out in the window (email texts, cold-email sends, bounce / complaint / failure / unsubscribe
 *          events, opt-out times, contact forms, AI calls), all mailboxes' daily caps together, the call retry limit
 * Outputs: checkOutreach → Finding[] (severity "stop" | "warn", plain title + detail, the leads, a stable key) ·
 *          leftoverText · shouldStop (never in Test mode) · newFindings (not reported before)
 * Used by: lib/watchdog/run.ts (which adds the AI's findings from lib/watchdog/ai-review.ts)
 *
 * Operator, 1 Dec 2026: "an AI that detects if there is an anomaly or mistake in our outreach and can stop the
 * campaign anytime". These rules are the part that needs no AI: they are exact, free and can't be talked out of it.
 */

export type Severity = "stop" | "warn";

export interface Finding {
  code: string;
  severity: Severity;
  /** One plain line (the bell's title, the stop's reason). */
  title: string;
  /** What exactly, for the person who has to fix it. */
  detail: string;
  leadIds: string[];
  /** Stable: the same evidence gives the same key, so it is reported once. */
  key: string;
}

export interface WatchInput {
  now: Date;
  /** Outgoing email texts (cold emails and follow-ups; the content checks). */
  messages: { id: string; leadId: string | null; subject: string | null; body: string | null }[];
  /** One per cold email / follow-up sent (outreach_events email_sent; never a hand-written Inbox answer). */
  sends: { leadId: string; at: string }[];
  /** email_bounced / email_complaint / email_send_failed / email_unsubscribe in the window. */
  events: { kind: string; leadId: string | null; at: string }[];
  /** When each opted-out lead opted out (the earliest unsubscribe / complaint / do-not-call). */
  optOuts: { leadId: string; at: string }[];
  forms: { leadId: string; status: string; at: string; message: string | null }[];
  calls: { leadId: string; at: string }[];
  /** All active mailboxes' daily caps added up (after warm-up ramp). */
  dailyCapTotal: number;
  maxCallAttempts: number;
}

export const LIMITS = {
  duplicateEmailHours: 12,
  bounceMinSends: 10,
  bounceRate: 0.2,
  bounceMin: 3,
  complaintsStop: 2,
  failuresInHour: 5,
  volumeFactor: 1.25,
  volumeFloor: 20,
  callsInHour: 3,
  unsubRate: 0.1,
  unsubMinSends: 20,
  formsMinTries: 6,
  formsFailRate: 0.5,
  emptyBodyChars: 20,
} as const;

const HOUR = 3_600_000;
const t = (iso: string) => Date.parse(iso);
const uniq = (ids: (string | null)[]) => [...new Set(ids.filter((x): x is string => !!x))].sort();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Unfilled template text: `{{…}}`, `{word}`, "undefined", "[object Object]". Null when the text is clean. */
export function leftoverText(text: string | null | undefined): string | null {
  if (!text) return null;
  const m =
    text.match(/\{\{[^{}\n]{0,60}\}\}/) ??
    text.match(/\{[A-Za-z_][A-Za-z0-9_.]{1,40}\}/) ??
    text.match(/\[object Object\]/) ??
    text.match(/\bundefined\b/);
  return m ? m[0] : null;
}

function finding(code: string, severity: Severity, title: string, detail: string, leadIds: (string | null)[], keyOf?: string): Finding {
  const ids = uniq(leadIds);
  return { code, severity, title, detail, leadIds: ids, key: `${code}:${keyOf ?? (ids.length ? ids.join(",") : "all")}` };
}

/** Leads with `n` or more timestamps inside any `withinMs` stretch. */
function clustered(rows: { leadId: string; at: string }[], n: number, withinMs: number): string[] {
  const by = new Map<string, number[]>();
  for (const r of rows) by.set(r.leadId, [...(by.get(r.leadId) ?? []), t(r.at)]);
  const out: string[] = [];
  for (const [lead, times] of by) {
    times.sort((a, b) => a - b);
    for (let i = 0; i + n - 1 < times.length; i++) {
      if (times[i + n - 1] - times[i] <= withinMs) {
        out.push(lead);
        break;
      }
    }
  }
  return out.sort();
}

export function checkOutreach(i: WatchInput): Finding[] {
  const out: Finding[] = [];
  const day = i.now.toISOString().slice(0, 10);
  const lastHour = (at: string) => i.now.getTime() - t(at) <= HOUR;

  // ---- what the messages say (emails and contact form messages)
  const texts: { id: string; leadId: string | null; what: string; subject: string | null; body: string | null }[] = [
    ...i.messages.map((m) => ({ ...m, what: "email" })),
    ...i.forms.filter((f) => f.message !== null && (f.status === "sent" || f.status === "sending")).map((f, n) => ({ id: `form${n}`, leadId: f.leadId, what: "contact form message", subject: null, body: f.message })),
  ];
  const leftovers = texts.map((m) => ({ m, hit: leftoverText(m.subject) ?? leftoverText(m.body) })).filter((x) => x.hit);
  if (leftovers.length) {
    const first = leftovers[0];
    out.push(
      finding(
        "leftover_text",
        "stop",
        `Leftover template text went out in ${plural(leftovers.length, "message", "messages")}`,
        `For example this ${first.m.what} contains "${first.hit}"${first.m.subject ? ` (subject: "${first.m.subject.slice(0, 80)}")` : ""}.`,
        leftovers.map((x) => x.m.leadId),
        leftovers.map((x) => x.m.id).sort().join(","),
      ),
    );
  }
  const empty = i.messages.filter((m) => (m.body ?? "").replace(/\s+/g, " ").trim().length < LIMITS.emptyBodyChars);
  if (empty.length) {
    out.push(finding("empty_message", "stop", `${plural(empty.length, "email", "emails")} went out almost empty`, "The body had fewer than 20 characters.", empty.map((m) => m.leadId), empty.map((m) => m.id).sort().join(",")));
  }

  // ---- the same business contacted twice
  const dupEmail = clustered(i.sends, 2, LIMITS.duplicateEmailHours * HOUR);
  if (dupEmail.length) {
    out.push(finding("duplicate_email", "stop", `${plural(dupEmail.length, "business was", "businesses were")} emailed twice within 12 hours`, "Follow-ups are days apart, so two emails this close is a mistake.", dupEmail));
  }
  const sentForms = new Map<string, number>();
  for (const f of i.forms) if (f.status === "sent") sentForms.set(f.leadId, (sentForms.get(f.leadId) ?? 0) + 1);
  const dupForm = [...sentForms].filter(([, n]) => n >= 2).map(([id]) => id);
  if (dupForm.length) {
    out.push(finding("duplicate_form", "stop", `${plural(dupForm.length, "business", "businesses")} got our contact form message twice`, "Each business gets the form once.", dupForm));
  }
  const callCount = new Map<string, number>();
  for (const c of i.calls) callCount.set(c.leadId, (callCount.get(c.leadId) ?? 0) + 1);
  const repeatCalls = uniq([...clustered(i.calls, LIMITS.callsInHour, HOUR), ...[...callCount].filter(([, n]) => n > i.maxCallAttempts).map(([id]) => id)]);
  if (repeatCalls.length) {
    out.push(finding("repeat_calls", "stop", `${plural(repeatCalls.length, "business was", "businesses were")} called again and again`, `Three or more calls in an hour, or more than ${i.maxCallAttempts} in a day.`, repeatCalls));
  }

  // ---- emailed after opting out
  const optAt = new Map(i.optOuts.map((o) => [o.leadId, t(o.at)]));
  const afterOptOut = uniq(i.sends.filter((s) => optAt.has(s.leadId) && t(s.at) > (optAt.get(s.leadId) as number)).map((s) => s.leadId));
  if (afterOptOut.length) {
    out.push(finding("sent_after_opt_out", "stop", `${plural(afterOptOut.length, "business was", "businesses were")} emailed after asking us to stop`, "An email went out after the unsubscribe / complaint was recorded.", afterOptOut));
  }

  // ---- deliverability
  const count = (kind: string) => i.events.filter((e) => e.kind === kind);
  const bounces = count("email_bounced");
  if (i.sends.length >= LIMITS.bounceMinSends && bounces.length >= LIMITS.bounceMin && bounces.length / i.sends.length >= LIMITS.bounceRate) {
    out.push(finding("bounce_storm", "stop", `${bounces.length} of ${i.sends.length} emails bounced`, "That many bad addresses hurts the mailboxes. Check the list and the email checker before sending more.", bounces.map((e) => e.leadId), day));
  }
  const complaints = count("email_complaint");
  if (complaints.length >= LIMITS.complaintsStop) {
    out.push(finding("spam_complaints", "stop", `${complaints.length} spam complaints`, "People marked our emails as spam. Look at who was emailed and what was said.", complaints.map((e) => e.leadId), day));
  } else if (complaints.length === 1) {
    out.push(finding("spam_complaint", "warn", "1 spam complaint", "One person marked our email as spam. A second one stops all outreach.", complaints.map((e) => e.leadId), day));
  }
  const failed = count("email_send_failed").filter((e) => lastHour(e.at));
  const sentLastHour = i.sends.filter((s) => lastHour(s.at)).length;
  if (failed.length >= LIMITS.failuresInHour && failed.length >= sentLastHour) {
    out.push(finding("send_failures", "stop", `${failed.length} emails failed to send in the last hour`, "Sending is failing more than it works (the mail service or a mailbox is refusing).", failed.map((e) => e.leadId), `${day}T${String(i.now.getUTCHours()).padStart(2, "0")}`));
  }
  const most = Math.max(LIMITS.volumeFloor, Math.floor(i.dailyCapTotal * LIMITS.volumeFactor));
  if (i.sends.length > most) {
    out.push(finding("too_many_emails", "stop", `${i.sends.length} emails went out in a day`, `All mailboxes together may send about ${i.dailyCapTotal} a day.`, [], day));
  }

  // ---- warnings
  const unsubs = count("email_unsubscribe");
  if (i.sends.length >= LIMITS.unsubMinSends && unsubs.length / i.sends.length >= LIMITS.unsubRate) {
    out.push(finding("many_unsubscribes", "warn", `${unsubs.length} of ${i.sends.length} asked us to stop`, "A high share of unsubscribes: the list or the wording is off.", unsubs.map((e) => e.leadId), day));
  }
  const tries = i.forms.filter((f) => ["sent", "blocked", "failed", "unknown"].includes(f.status));
  const bad = tries.filter((f) => f.status !== "sent");
  if (tries.length >= LIMITS.formsMinTries && bad.length / tries.length >= LIMITS.formsFailRate) {
    out.push(finding("forms_failing", "warn", `${bad.length} of ${tries.length} contact forms didn't go through`, "Blocked, failed or unclear. Look at a few before more are tried.", bad.map((f) => f.leadId), day));
  }
  return out;
}

/** Stop everything? Never in Test mode (nothing reaches a business; QA must not be blocked): it only reports. */
export function shouldStop(findings: Pick<Finding, "severity">[], o: { testMode: boolean }): boolean {
  return !o.testMode && findings.some((f) => f.severity === "stop");
}

/** The findings not reported before. */
export function newFindings<T extends { key: string }>(findings: T[], seenKeys: string[]): T[] {
  const seen = new Set(seenKeys);
  return findings.filter((f) => !seen.has(f.key));
}
