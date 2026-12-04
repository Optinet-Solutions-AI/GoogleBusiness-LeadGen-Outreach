/**
 * running/running.ts — what the sidebar's "Running now" panel lists (batches and Autopilot missions at work, ones
 * waiting for a person, ones that just finished), and which sidebar groups fold. Pure (safe in client components).
 *
 * Inputs:  batch rows (status, progress, times, brain_job_id), mission rows (status, progress, batch_id, command),
 *          the time now; for folding the nav groups, the page you're on, what you folded by hand, running / tour state
 * Outputs: runningItems → RunningItem[] (ordered: working, then waiting, then finished) · foldedGroups → {label: folded}
 * Used by: lib/running/running-load.ts (GET /api/running), components/SideNav.tsx, components/RunningPanel.tsx
 *
 * 1 Dec 2026 (operator: "use the side as progress, like Explee"): the panel follows you on every page. Missions that
 * are sending (running for days) are left out: they're watched on their batch page and on Needs you.
 *
 * 4 Dec 2026 (Meny: "if it is loading … we should be able to track it in the dashboard"): one-lead background jobs too
 * (taskItems): a sample website being built, a contact form being looked at / sent, a website being re-checked, each
 * linking to its lead, and for 10 minutes after it ends.
 */
import { BATCH_STEPS, brainProgress, progressAt, type Progress } from "@/lib/progress";
import { missionStage } from "@/lib/brain/merge";
import type { JobStatus } from "@/lib/brain/rules";

export interface RunningBatchRow {
  id: string;
  niche: string | null;
  city: string | null;
  status: string;
  progress?: Progress | null;
  created_at: string;
  updated_at: string;
  brain_job_id?: string | null;
}

export interface RunningMissionRow {
  id: string;
  command: string | null;
  status: JobStatus;
  progress?: Progress | null;
  batch_id: string | null;
  created_at: string;
  updated_at: string;
}

export type RunningState = "working" | "paused" | "ready" | "done" | "stopped";

/** A one-lead background job, as read by running-load.ts. */
export interface RunningTaskRow {
  /** Unique per job (e.g. "build:<lead id>", "form:<run id>"). */
  id: string;
  kind: "build" | "form" | "site_check";
  leadId: string;
  business: string | null;
  startedAt: string;
  /** Contact form run status (looking / sending / sent / blocked / …); builds and checks: undefined while working. */
  status?: string;
  /** Last change (a finished contact form: when it ended). */
  updatedAt?: string;
}

export interface RunningItem {
  key: string;
  kind: "batch" | "mission" | "task";
  title: string;
  href: string;
  state: RunningState;
  /** The words on its chip: Running, Starting, Paused, Done, Stopped, Cancelled, or the mission's stage. */
  label: string;
  progress: Progress | null;
  /** When the work started (the running clock). */
  since: string;
}

/** A batch that finished or stopped stays this long, so you see it end. */
export const FINISHED_FOR_MS = 10 * 60_000;
/** A batch queued longer than this never started (the worker didn't pick it up): not shown as running. */
const STALE_QUEUED_MS = 30 * 60_000;
/** A batch paused, or a plan waiting, longer than this is set aside: it stays on its page, Batches and Needs you. */
const PAUSED_FOR_MS = 24 * 3_600_000;
const TITLE_MAX = 60;

const MISSION_SHOWN: readonly JobStatus[] = ["searching", "planning", "review"];

function shorten(s: string): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= TITLE_MAX ? t : `${t.slice(0, TITLE_MAX - 1).trimEnd()}…`;
}

function batchTitle(b: RunningBatchRow): string {
  const parts = [b.niche?.trim(), b.city?.trim()].filter(Boolean) as string[];
  return parts.length ? shorten(parts.join(" · ")) : "Batch";
}

function batchItem(b: RunningBatchRow, now: Date): RunningItem | null {
  const base = { key: `batch:${b.id}`, kind: "batch" as const, title: batchTitle(b), href: `/batches/${b.id}`, since: b.created_at };
  const age = now.getTime() - Date.parse(b.created_at);
  const sinceEnd = now.getTime() - Date.parse(b.updated_at);
  switch (b.status) {
    case "running":
      return { ...base, state: "working", label: "Running", progress: b.progress ?? null };
    case "queued":
      if (age > STALE_QUEUED_MS) return null;
      return { ...base, state: "working", label: "Starting", progress: b.progress ?? progressAt(BATCH_STEPS, "search", "starting up…", now) };
    case "paused":
      if (sinceEnd > PAUSED_FOR_MS) return null;
      return { ...base, state: "paused", label: "Paused", progress: b.progress ? { ...b.progress, paused: true } : null };
    case "done":
      return sinceEnd <= FINISHED_FOR_MS ? { ...base, state: "done", label: "Done", progress: null } : null;
    case "failed":
    case "cancelled":
      return sinceEnd <= FINISHED_FOR_MS ? { ...base, state: "stopped", label: b.status === "failed" ? "Stopped" : "Cancelled", progress: null } : null;
    default:
      return null;
  }
}

function missionItem(m: RunningMissionRow, batches: Map<string, RunningBatchRow>, now: Date): RunningItem | null {
  if (!MISSION_SHOWN.includes(m.status)) return null;
  if (m.status === "review" && now.getTime() - Date.parse(m.updated_at) > PAUSED_FOR_MS) return null;
  const b = m.batch_id ? batches.get(m.batch_id) ?? null : null;
  const progress =
    m.status === "review" ? null : brainProgress(m.status, b?.progress ?? null, m.progress ?? null, now, { batchStatus: b?.status ?? null });
  return {
    key: `mission:${m.id}`,
    kind: "mission",
    title: shorten(m.command || "Autopilot mission"),
    href: m.batch_id ? `/batches/${m.batch_id}?tab=autopilot` : "/batches?mode=autopilot",
    state: m.status === "review" ? "ready" : "working",
    label: missionStage(m.status).label,
    progress,
    since: m.status === "searching" && b ? b.created_at : m.created_at,
  };
}

/** A build longer than this has died (Cloud Run stops a job at 30 minutes). */
const BUILD_STALE_MS = 40 * 60_000;
/** A contact form look / send older than this is not running any more (lib/contact-form/rules.ts STALE_MS). */
const FORM_STALE_MS = 10 * 60_000;
/** A website re-check older than this has died. */
const CHECK_STALE_MS = 15 * 60_000;

const FORM_DONE: Record<string, { state: RunningState; label: string }> = {
  sent: { state: "done", label: "Contact form sent" },
  ready: { state: "done", label: "Contact form ready to send" },
  no_form: { state: "stopped", label: "No contact form found" },
  blocked: { state: "stopped", label: "Contact form needs you (CAPTCHA)" },
  failed: { state: "stopped", label: "Contact form failed" },
  unknown: { state: "stopped", label: "Contact form: not confirmed" },
};

/** One-lead jobs → items: working while fresh, finished ones for 10 minutes, dead ones never. Pure. */
export function taskItems(rows: RunningTaskRow[], now: Date = new Date()): RunningItem[] {
  const out: RunningItem[] = [];
  const t = now.getTime();
  for (const r of rows) {
    const name = shorten(r.business?.trim() || "A lead");
    const base = { key: `task:${r.id}`, kind: "task" as const, title: name, href: `/leads/${r.leadId}`, progress: null, since: r.startedAt };
    const age = t - Date.parse(r.startedAt);
    if (r.kind === "build") {
      if (age <= BUILD_STALE_MS) out.push({ ...base, state: "working", label: "Building website" });
    } else if (r.kind === "site_check") {
      if (age <= CHECK_STALE_MS) out.push({ ...base, state: "working", label: "Checking website" });
    } else if (r.status === "looking" || r.status === "sending") {
      const last = Date.parse(r.updatedAt ?? r.startedAt);
      if (t - last <= FORM_STALE_MS) out.push({ ...base, state: "working", label: r.status === "looking" ? "Looking at contact form" : "Sending contact form" });
    } else {
      const done = r.status ? FORM_DONE[r.status] : undefined;
      const ended = Date.parse(r.updatedAt ?? r.startedAt);
      if (done && t - ended <= FINISHED_FOR_MS) out.push({ ...base, state: done.state, label: done.label, since: r.updatedAt ?? r.startedAt });
    }
  }
  return out;
}

const RANK: Record<RunningState, number> = { working: 0, paused: 1, ready: 1, done: 2, stopped: 2 };

export function runningItems(batches: RunningBatchRow[], missions: RunningMissionRow[], now: Date = new Date(), tasks: RunningTaskRow[] = []): RunningItem[] {
  const byId = new Map(batches.map((b) => [b.id, b]));
  const shownMissions = missions.filter((m) => MISSION_SHOWN.includes(m.status));
  // A mission's batch is shown once, as that mission (its search, or the search it just finished).
  const coveredBatches = new Set(shownMissions.filter((m) => m.batch_id).map((m) => m.batch_id as string));
  const items: { item: RunningItem; at: number }[] = [];
  for (const b of batches) {
    if (coveredBatches.has(b.id)) continue;
    const item = batchItem(b, now);
    if (item) items.push({ item, at: Date.parse(item.state === "done" || item.state === "stopped" ? b.updated_at : b.created_at) });
  }
  for (const m of shownMissions) {
    const item = missionItem(m, byId, now);
    if (item) items.push({ item, at: Date.parse(item.since) });
  }
  for (const item of taskItems(tasks, now)) items.push({ item, at: Date.parse(item.since) });
  return items
    .sort((a, b) => {
      const r = RANK[a.item.state] - RANK[b.item.state];
      if (r) return r;
      // Working / waiting: the oldest first. Finished: the newest first.
      return RANK[a.item.state] === 2 ? b.at - a.at : a.at - b.at;
    })
    .map((x) => x.item);
}

/** The section the person opened (or closed: `open` null) by hand, on the page they were on when they did it. */
export interface GroupPick {
  open: string | null;
  path: string;
}

/**
 * Which sidebar sections are folded: one open at a time (operator, 1 Dec 2026: "expand one section and the others
 * should be collapsed"). Open = the section picked by hand on this page, else the section holding the page you're on
 * (a pick lasts until you move to another page). During the guided tour every section is open (it points at Batches,
 * Leads and Campaigns).
 */
export function foldedGroups(
  groups: { label: string; hrefs: string[] }[],
  pathname: string | null,
  pick: GroupPick | null,
  opts: { touring: boolean },
): Record<string, boolean> {
  const path = pathname ?? "";
  const holds = (hrefs: string[]) => hrefs.some((h) => (h === "/" ? path === "/" : path === h || path.startsWith(`${h}/`)));
  const open = pick && pick.path === path ? pick.open : (groups.find((g) => holds(g.hrefs))?.label ?? null);
  const out: Record<string, boolean> = {};
  for (const g of groups) out[g.label] = opts.touring ? false : g.label !== open;
  return out;
}
