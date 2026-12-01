/**
 * brain/view.ts — what the Brain page says about a job: its status in plain words, the plan's totals, the progress.
 * Pure (safe in client components).
 *
 * Inputs:  a job (status, notice, spend, budget), the plan rows, the operator's ticks
 * Outputs: statusText, planTotals (what Approve would start), progressOf (what has happened so far), spendText;
 *          reasonLabels / planSteps / liveSteps / dayWord (each row's reasons and steps, 1 Dec 2026)
 * Used by: components/brain/{BrainClient,JobView,PlanTable}.tsx
 */
import type { Channel, JobStatus } from "./rules";
import { SAMPLE_TEXT, needsSample, sampleBlocks } from "./samples";

export interface ViewJob {
  status: JobStatus;
  notice: string | null;
  spent_usd: number;
  settings: { budgetUsd: number };
}

export interface ViewRow {
  lead_id: string;
  decision: "contact" | "skip";
  channels: Channel[];
  allowed_channels: Channel[];
  approved: boolean;
  form_state: string | null;
  call_state: string | null;
  outcome: string | null;
  /** The sample website (migration 084, lib/brain/samples.ts) and whether the lead already has a demo. */
  sample_state?: string | null;
  demo_url?: string | null;
}

/** The flow's five steps (30 Nov 2026): one on screen at a time. */
export const FLOW = ["Describe", "Set up", "Find & check", "Review", "Running"] as const;

/**
 * Which step a job is on (no job yet = Describe). A mission that stopped early stays on the step it stopped at
 * (QA AP13, 30 Nov 2026: a search that failed showed Review and Running as done): a job only ever fails during
 * its search; a cancelled one stopped at the plan if it had one, and counts as run only once it was approved.
 */
export function stepOf(status: JobStatus | null, at: { planned?: boolean; approved?: boolean } = {}): number {
  if (!status) return 0;
  if (status === "asking") return 1;
  if (status === "searching" || status === "planning" || status === "failed") return 2;
  if (status === "review") return 3;
  if (status === "cancelled" && !at.approved) return at.planned ? 3 : 2;
  return 4;
}

/** One operator tick-set for a row of the plan table. */
export interface RowPick {
  approved: boolean;
  channels: Channel[];
  offer: string | null;
  /** A saved template chosen for this lead ("saved:<id>") instead of the offer's usual email (30 Nov 2026). */
  emailKey?: string | null;
  /** The email as the operator edited it for this lead; sent as approved. `key` / `sender` = the version and the
   *  mailbox the Email window showed, so the send uses the same ones (its name signs the email). */
  email?: { subject: string; body: string; key?: string; sender?: string } | null;
}

/**
 * The row's tick-box changed (review fix, 30 Nov 2026: it used to drop the lead's edited email and template).
 * Everything chosen for the lead is kept; a skipped lead ticked in starts with every channel it allows and its first
 * offer. Pure.
 */
export function tickRow(p: RowPick, r: { allowed_channels: Channel[]; allowed_offers?: string[] }, checked: boolean): RowPick {
  return {
    ...p,
    approved: checked,
    channels: checked && !p.channels.length ? r.allowed_channels : p.channels,
    offer: p.offer ?? r.allowed_offers?.[0] ?? null,
  };
}

/**
 * The Offer box changed. A saved template: the lead keeps its offer (mailbox, labels), gets that template, and is not
 * called (the AI call scripts follow the ready-made offers). A ready-made offer: that offer, no template. Either way
 * an email edited for the old choice is dropped. Pure.
 */
export function pickOffer(p: RowPick, value: string): RowPick {
  if (value.startsWith("saved:")) return { ...p, channels: p.channels.filter((c) => c !== "call"), emailKey: value, email: null };
  return { ...p, offer: value, emailKey: null, email: null };
}

const STATUS: Record<JobStatus, string> = {
  asking: "Setting up",
  searching: "Finding businesses",
  planning: "Picking the best leads",
  review: "Ready for you",
  running: "Running",
  paused: "Paused",
  done: "Done",
  cancelled: "Cancelled",
  failed: "Stopped",
};

/** The job's status for a person; a pause at the budget says so. */
export function statusText(job: ViewJob): string {
  if (job.status === "paused" && job.notice?.startsWith("Budget reached")) return "Paused: budget reached";
  return STATUS[job.status];
}

/** The control a job shows before Approve (27 Nov 2026): Pause while it searches or judges, Resume once paused there.
 *  null = none here (an approved job keeps its own Pause / Resume / Cancel). */
export function earlyControl(job: { status: JobStatus; approved_at?: string | null; email_campaign_id?: string | null }): "pause" | "resume" | null {
  if (job.status === "searching" || job.status === "planning") return "pause";
  if (job.status === "paused" && !job.approved_at && !job.email_campaign_id) return "resume";
  return null;
}

export const isWorking = (status: JobStatus): boolean => status === "searching" || status === "planning";
export const isLive = (status: JobStatus): boolean => status === "running" || status === "paused";

export function spendText(job: ViewJob): string {
  return `$${job.spent_usd.toFixed(2)} spent of $${job.settings.budgetUsd.toFixed(2)}`;
}

/** What pressing Approve would start: only ticked rows, and only their ticked channels. */
export function planTotals(rows: ViewRow[], picks: Record<string, RowPick>): { leads: number; emails: number; forms: number; calls: number; skipped: number } {
  const t = { leads: 0, emails: 0, forms: 0, calls: 0, skipped: 0 };
  for (const r of rows) {
    const p = picks[r.lead_id];
    const channels = (p?.channels ?? []).filter((c) => r.allowed_channels.includes(c));
    if (!p?.approved || !channels.length) {
      t.skipped++;
      continue;
    }
    t.leads++;
    if (channels.includes("email")) t.emails++;
    if (channels.includes("form")) t.forms++;
    if (channels.includes("call")) t.calls++;
  }
  return t;
}

const AI_VERDICT: Record<string, string> = { good_website: "Good website", old_website: "Old website", no_website: "No website" };

/**
 * The plan's Website column: the AI website check's verdict when there is one, else what the scrape found (a batch made
 * before the AI check, QA 26 Nov 2026: every row showed "—"). `segment` = the lead's resolved segment.
 */
export function siteLabel(verdict: string | null | undefined, segment: string | null | undefined): string {
  if (verdict && AI_VERDICT[verdict]) return AI_VERDICT[verdict];
  if (segment === "has_website") return "Has a website (not checked by AI)";
  if (segment === "old_website") return "Old website (not checked by AI)";
  if (segment === "no_website") return "No website";
  return "—";
}

/** What Approve sends: only the ticked rows (an unticked row is "not approved" on the server anyway). */
export function approvePayload(
  rows: ViewRow[],
  picks: Record<string, RowPick>,
): { leadId: string; approved: true; channels: Channel[]; offer: string | null; emailKey?: string; email?: { subject: string; body: string; key?: string; sender?: string } }[] {
  return rows
    .filter((r) => picks[r.lead_id]?.approved)
    .map((r) => {
      const p = picks[r.lead_id];
      return {
        leadId: r.lead_id,
        approved: true as const,
        channels: p.channels.filter((c) => r.allowed_channels.includes(c)),
        offer: p.offer,
        ...(p.emailKey ? { emailKey: p.emailKey } : {}),
        ...(p.email ? { email: p.email } : {}),
      };
    });
}

const ORDER: Channel[] = ["email", "form", "call"];

/**
 * The plan's "How to contact them" switch for one channel (Meny, 27 Nov 2026: choose after seeing the leads). Off →
 * removed from every row; on → back on the rows where the Brain had chosen it (from `original`). Pure.
 */
export function switchChannel(picks: Record<string, RowPick>, original: Record<string, RowPick>, channel: Channel, on: boolean): Record<string, RowPick> {
  return Object.fromEntries(
    Object.entries(picks).map(([id, p]) => {
      const had = original[id]?.channels.includes(channel) ?? false;
      const set = new Set(p.channels);
      if (on && had) set.add(channel);
      if (!on) set.delete(channel);
      return [id, { ...p, channels: ORDER.filter((c) => set.has(c)) }];
    }),
  );
}

/** The ticks the page starts from: what the Brain decided. */
export function initialPicks(rows: (ViewRow & { offer: string | null })[]): Record<string, RowPick> {
  return Object.fromEntries(rows.map((r) => [r.lead_id, { approved: r.approved, channels: r.channels, offer: r.offer }]));
}

/** What has happened so far in a running job. */
export function progressOf(rows: ViewRow[]): {
  leads: number;
  open: number;
  wins: number;
  stopped: number;
  formsSent: number;
  needsPerson: number;
  callsQueued: number;
  /** Sample websites still to build or building (1 Dec 2026). */
  samplesBuilding: number;
  /** Leads held because their sample site failed (the operator: Try again / Send without a sample). */
  samplesHeld: number;
} {
  const mine = rows.filter((r) => r.approved);
  const open = mine.filter((r) => !r.outcome);
  return {
    leads: mine.length,
    open: open.length,
    wins: mine.filter((r) => r.outcome === "win").length,
    stopped: mine.filter((r) => r.outcome === "stopped").length,
    formsSent: mine.filter((r) => r.form_state === "sent").length,
    needsPerson: mine.filter((r) => r.form_state === "needs_person").length,
    callsQueued: mine.filter((r) => r.call_state === "queued").length,
    samplesBuilding: open.filter((r) => r.sample_state === "waiting" || r.sample_state === "building").length,
    samplesHeld: open.filter((r) => r.sample_state === "failed").length,
  };
}

/* ---------------------------------------------------------------- reasons and steps (1 Dec 2026) --------------- */

const clipText = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const SIGNAL_LABEL: Record<string, string> = { exhibitor: "Had a stand at a show", review_site: "Low review-site rating" };
const SITE_LABEL: Record<string, string> = { no_website: "No website", old_website: "Old website", good_website: "Good website", has_website: "Has a website" };

/** The facts a row's reason labels are made from (lib/brain/plan.ts loadPlan reads them with the plan). */
export interface LabelRow {
  decision: "contact" | "skip";
  reason: string;
  verdict?: string | null;
  segment?: string | null;
  rating?: number | null;
  review_count?: number | null;
  has_booking?: boolean | null;
  signal_type?: string | null;
}

/**
 * 2–3 short labels beside a lead (why it is in the plan): its website, its Google reviews, no online booking, the kind
 * of signal; a lead left out shows why instead. Measured facts only, never a guess. Pure.
 */
export function reasonLabels(r: LabelRow): string[] {
  if (r.decision === "skip") return r.reason ? [clipText(r.reason, 56)] : [];
  const out: string[] = [];
  if (r.signal_type) out.push(SIGNAL_LABEL[r.signal_type] ?? "Closing business");
  const site = (r.verdict && SITE_LABEL[r.verdict]) || (!r.signal_type && r.segment ? SITE_LABEL[r.segment] : null);
  if (site) out.push(site);
  const n = typeof r.review_count === "number" ? r.review_count : 0;
  if (typeof r.rating === "number" && n > 0) {
    out.push(n >= 10 && r.rating < 4 ? `Low rating ${r.rating.toFixed(1)}★` : `${r.rating.toFixed(1)}★ · ${n} review${n === 1 ? "" : "s"}`);
  } else if (!r.signal_type && n === 0) out.push("No Google reviews");
  const hasSite = r.verdict === "good_website" || r.verdict === "old_website" || r.segment === "has_website" || r.segment === "old_website";
  if (r.has_booking === false && hasSite) out.push("No online booking");
  return out.length ? out.slice(0, 3) : r.reason ? [clipText(r.reason, 56)] : [];
}

export type StepTone = "done" | "waiting" | "held" | "off";
export interface Step {
  label: string;
  tone: StepTone;
}

const ymd = (d: Date, tz?: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** "today" / "tomorrow" / "Thu" (this week) / "9 Dec", in the viewer's time (or `tz`). */
export function dayWord(iso: string, now: Date, tz?: string): string {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return "";
  const [a, b] = [ymd(at, tz), ymd(now, tz)].map((s) => Date.parse(`${s}T00:00:00Z`));
  const days = Math.round((a - b) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 7) return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(at);
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short" }).format(at);
}

/** What a ticked lead of the plan will go through (Review step). `samples` = sample websites at Approve are on (084). */
export function planSteps(channels: readonly Channel[], o: { offer: string | null; demoUrl?: string | null; followUps: number; samples: boolean }): Step[] {
  const out: Step[] = [];
  if (o.samples && needsSample({ offer: o.offer, channels, demoUrl: o.demoUrl })) out.push({ label: "Sample site first", tone: "waiting" });
  if (channels.includes("email")) out.push({ label: "Email", tone: "waiting" });
  if (channels.includes("form")) out.push({ label: "Contact form", tone: "waiting" });
  if (channels.includes("call")) out.push({ label: "Call 2 days later", tone: "waiting" });
  if (channels.includes("email") && o.followUps > 0) out.push({ label: `${o.followUps} follow-up${o.followUps === 1 ? "" : "s"}`, tone: "waiting" });
  return out;
}

/** A running lead's row, with what its email sequence has done (the lead's seq_* columns). */
export interface StepRow {
  channels: Channel[];
  first_touch_at?: string | null;
  call_due_at?: string | null;
  form_state: string | null;
  call_state: string | null;
  outcome: string | null;
  sample_state?: string | null;
  seq_status?: string | null;
  seq_step?: number | null;
  seq_next_step_at?: string | null;
  seq_max_step?: number | null;
}

const FORM_STEP: Record<string, Step> = {
  sending: { label: "Form sending", tone: "waiting" },
  sent: { label: "Form sent", tone: "done" },
  needs_person: { label: "Form needs you", tone: "held" },
  failed: { label: "Form not sent", tone: "off" },
  skipped: { label: "Form skipped", tone: "off" },
};

/**
 * Each step of a running lead with its status in plain words: "Sample site building", "Email sent", "Follow-up Mon",
 * "Form waiting", "Call Thu". A closed lead (won / stopped / done) has none: its outcome says it. Pure.
 */
export function liveSteps(r: StepRow, now: Date, tz?: string): Step[] {
  if (r.outcome) return [];
  const out: Step[] = [];
  const s = r.sample_state;
  if (s && s !== "skipped") out.push({ label: SAMPLE_TEXT[s as keyof typeof SAMPLE_TEXT] ?? s, tone: s === "failed" ? "held" : s === "built" ? "done" : "waiting" });
  const blocked = sampleBlocks({ sample_state: s, first_touch_at: r.first_touch_at ?? null });
  const future = (iso: string | null | undefined) => !!iso && Date.parse(iso) > now.getTime();
  if (r.channels.includes("email")) {
    const step = r.seq_step ?? 0;
    if (blocked) out.push({ label: "Email waits for the site", tone: "waiting" });
    else if (step >= 1) {
      out.push({ label: "Email sent", tone: "done" });
      const more = r.seq_max_step == null || step < r.seq_max_step;
      if ((r.seq_status === "active" || r.seq_status === "paused") && more && r.seq_next_step_at) out.push({ label: `Follow-up ${dayWord(r.seq_next_step_at, now, tz)}`, tone: "waiting" });
    } else if (r.seq_status === "stopped" || r.seq_status === "completed") out.push({ label: "Email stopped", tone: "off" });
    else if (future(r.first_touch_at)) out.push({ label: `Email ${dayWord(r.first_touch_at!, now, tz)}`, tone: "waiting" });
    else out.push({ label: "Email going out", tone: "waiting" });
  }
  if (r.channels.includes("form") && r.form_state) {
    if (r.form_state === "pending") {
      if (blocked || !r.first_touch_at) out.push({ label: "Form waits for the site", tone: "waiting" });
      else out.push({ label: future(r.first_touch_at) ? `Form ${dayWord(r.first_touch_at, now, tz)}` : "Form waiting", tone: "waiting" });
    } else out.push(FORM_STEP[r.form_state] ?? { label: `Form ${r.form_state}`, tone: "waiting" });
  }
  if (r.channels.includes("call") && r.call_state) {
    if (r.call_state === "pending") out.push({ label: r.call_due_at ? (future(r.call_due_at) ? `Call ${dayWord(r.call_due_at, now, tz)}` : "Call due") : "Call after first contact", tone: "waiting" });
    else if (r.call_state === "queued") out.push({ label: "Call queued", tone: "waiting" });
    else if (r.call_state === "skipped") out.push({ label: "Call skipped", tone: "off" });
  }
  return out;
}

/** A row of the plan that can be ticked: it has a way to be reached and an offer. */
type TickRow = ViewRow & { offer?: string | null; allowed_offers?: string[] };
const canTick = (r: TickRow) => r.allowed_channels.length > 0 && (r.allowed_offers?.length ?? 1) > 0;

/**
 * Select all / Unselect all (30 Nov 2026). On: every lead that can be contacted is ticked (a skipped one gets every
 * channel it allows and its first offer). Off: every lead is unticked, its choices kept. Pure.
 */
export function selectAll(rows: TickRow[], picks: Record<string, RowPick>, on: boolean): Record<string, RowPick> {
  const out: Record<string, RowPick> = { ...picks };
  for (const r of rows) {
    const p = picks[r.lead_id] ?? { approved: r.approved, channels: r.channels, offer: r.offer ?? null };
    if (!on) out[r.lead_id] = { ...p, approved: false };
    else if (canTick(r)) out[r.lead_id] = { ...p, approved: true, channels: p.channels.length ? p.channels : r.allowed_channels, offer: p.offer ?? r.allowed_offers?.[0] ?? null };
    else out[r.lead_id] = { ...p, approved: false };
  }
  return out;
}

/** Every lead that can be ticked is ticked (false when none can). */
export function allSelected(rows: TickRow[], picks: Record<string, RowPick>): boolean {
  const can = rows.filter(canTick);
  return can.length > 0 && can.every((r) => picks[r.lead_id]?.approved);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What the window shown before Approve says (30 Nov 2026): who is contacted and how, the offers, what was edited, the
 * follow-ups, the pace, what is left out. The same counting as planTotals. Pure.
 */
export function approveSummary(
  rows: ViewRow[],
  picks: Record<string, RowPick>,
  settings: { followUps: number; perDay: { emails: number; forms: number; calls: number }; samples?: boolean },
  offerLabel: (key: string) => string,
): { title: string; lines: string[] } {
  const t = planTotals(rows, picks);
  const offers = new Map<string, number>();
  let edited = 0;
  let samples = 0;
  for (const r of rows) {
    const p = picks[r.lead_id];
    const channels = (p?.channels ?? []).filter((c) => r.allowed_channels.includes(c));
    if (!p?.approved || !channels.length) continue;
    const name = p.emailKey ? "Saved template" : p.offer ? offerLabel(p.offer) : "No offer";
    offers.set(name, (offers.get(name) ?? 0) + 1);
    if (p.email && (channels.includes("email") || channels.includes("form"))) edited++;
    if (settings.samples && needsSample({ offer: p.offer, channels, demoUrl: r.demo_url })) samples++;
  }
  const how = [t.emails ? plural(t.emails, "email") : null, t.forms ? plural(t.forms, "contact form") : null, t.calls ? plural(t.calls, "AI call") : null].filter(Boolean);
  const lines: string[] = [`${how.join(", ") || "Nothing to send"}${t.calls ? " (2 days after the first contact)" : ""}.`];
  if (offers.size) lines.push(`Offers: ${[...offers.entries()].map(([k, n]) => `${k} (${n})`).join(", ")}.`);
  if (edited) lines.push(`${plural(edited, "email was", "emails were")} edited by you and ${edited === 1 ? "is" : "are"} sent as you left ${edited === 1 ? "it" : "them"}.`);
  if (samples) {
    lines.push(
      `${plural(samples, "sample website is", "sample websites are")} built first: ${samples === 1 ? "that lead's" : "those leads'"} email and contact form wait for it and include the link. A sample that fails holds its lead for you.`,
    );
  }
  if (t.emails) {
    const days = ["4", "4 and 8", "4, 8 and 12"][settings.followUps - 1];
    lines.push(settings.followUps > 0 ? `${plural(settings.followUps, "follow-up email")} if they don't reply (day ${days}).` : "No follow-up emails.");
  }
  lines.push(`Up to ${settings.perDay.emails} emails, ${settings.perDay.forms} contact forms and ${settings.perDay.calls} calls a day; everything stops for a lead as soon as they reply.`);
  if (t.skipped) lines.push(`${plural(t.skipped, "lead is", "leads are")} left out.`);
  return { title: `Contact ${plural(t.leads, "lead")}?`, lines };
}
