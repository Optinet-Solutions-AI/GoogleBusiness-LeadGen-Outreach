/**
 * outreach-stop-rules.ts — the emergency stop's state and words (1 Dec 2026). Pure (safe in client components).
 *
 * Inputs:  the saved value (app_settings key 'outreach_stop'), who presses Stop / Resume, why, the time
 * Outputs: parseStop · applyStop / applyResume (the next saved value, with a short history) · STOP_TEXT (what a
 *          refused send says) · stopLine (the red strip's sentence) · UNREADABLE (fail closed)
 * Used by: lib/outreach-stop.ts, components/EmergencyStop.tsx, lib/notifications/notifications.ts, lib/watchdog/run.ts
 *
 * One switch for every channel: email, contact forms, AI calls, SMS (workflows/stop_outreach.md).
 */

export type StopBy = "operator" | "watchdog";

export interface StopEvent {
  at: string;
  action: "stop" | "resume";
  by: StopBy;
  reason: string | null;
}

export interface OutreachStop {
  on: boolean;
  /** When it was stopped (while on). */
  at: string | null;
  by: StopBy | null;
  reason: string | null;
  /** The last Resume: the watchdog only looks at what went out since. */
  resumedAt: string | null;
  /** The last changes, newest first (the bell shows them). */
  history: StopEvent[];
}

const HISTORY_MAX = 20;
const REASON_MAX = 300;

export const RUNNING: OutreachStop = { on: false, at: null, by: null, reason: null, resumedAt: null, history: [] };

/** The switch couldn't be read: nothing is sent (the same choice as Test mode). */
export const UNREADABLE: OutreachStop = {
  on: true,
  at: null,
  by: null,
  reason: "The stop switch can't be read right now, so nothing is sent.",
  resumedAt: null,
  history: [],
};

export const STOP_TEXT = "All outreach is stopped (emergency stop). Press Resume in the top bar to send again.";

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const by = (v: unknown): StopBy | null => (v === "operator" || v === "watchdog" ? v : null);

export function parseStop(value: unknown): OutreachStop {
  if (!value || typeof value !== "object") return RUNNING;
  const v = value as Record<string, unknown>;
  const history = Array.isArray(v.history)
    ? (v.history as unknown[])
        .map((h) => {
          const e = (h ?? {}) as Record<string, unknown>;
          const who = by(e.by);
          const at = str(e.at);
          if (!who || !at || (e.action !== "stop" && e.action !== "resume")) return null;
          return { at, action: e.action, by: who, reason: str(e.reason) } as StopEvent;
        })
        .filter((e): e is StopEvent => !!e)
        .slice(0, HISTORY_MAX)
    : [];
  return { on: v.on === true, at: str(v.at), by: by(v.by), reason: str(v.reason), resumedAt: str(v.resumedAt), history };
}

const clean = (reason: string | null | undefined): string | null => {
  const r = (reason ?? "").replace(/\s+/g, " ").trim();
  return r ? r.slice(0, REASON_MAX) : null;
};

/** Stop. Already stopped = unchanged (the first reason stays: it is the one that explains the stop). */
export function applyStop(cur: OutreachStop, o: { by: StopBy; reason?: string | null; now: Date }): OutreachStop {
  if (cur.on) return cur;
  const at = o.now.toISOString();
  const reason = clean(o.reason);
  return {
    ...cur,
    on: true,
    at,
    by: o.by,
    reason,
    history: [{ at, action: "stop" as const, by: o.by, reason }, ...cur.history].slice(0, HISTORY_MAX),
  };
}

/** Resume. Not stopped = unchanged. */
export function applyResume(cur: OutreachStop, o: { by: StopBy; now: Date }): OutreachStop {
  if (!cur.on) return cur;
  const at = o.now.toISOString();
  return {
    on: false,
    at: null,
    by: null,
    reason: null,
    resumedAt: at,
    history: [{ at, action: "resume" as const, by: o.by, reason: null }, ...cur.history].slice(0, HISTORY_MAX),
  };
}

/** "12 minutes ago", "3 hours ago", "2 days ago", "just now". */
export function ago(at: string | null, now: Date): string {
  const t = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return "";
  const min = Math.max(0, Math.floor((now.getTime() - t) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

/** The red strip's sentence. */
export function stopLine(s: OutreachStop, now: Date): string {
  const who = s.by === "watchdog" ? "The watchdog stopped all outreach" : s.by === "operator" ? "All outreach was stopped by hand" : "All outreach is stopped";
  const when = ago(s.at, now);
  // Always a full sentence (the strip goes on with another one).
  const reason = s.reason ? `: ${s.reason}${/[.!?]$/.test(s.reason) ? "" : "."}` : ".";
  return `${who}${when ? ` ${when}` : ""}${reason}`;
}
