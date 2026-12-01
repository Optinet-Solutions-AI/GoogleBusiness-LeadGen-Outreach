/**
 * ProgressSteps.tsx — a running job's step list with ticks and one live line ("checking websites… 12 of 42"), like
 * Explee's setup screen (27 Nov 2026).
 *
 * Inputs:  a Progress record (lib/progress.ts) saved by the worker; optional `since` (when the work started) to show a
 *          running clock beside the current step (30 Nov 2026: the search must never look stuck)
 * Outputs: the steps (done ✓, running spinner, waiting) and, under the running step, the live line with a bar
 * Used by: components/BatchProgressPoller.tsx (batch page), components/brain/JobView.tsx (Autopilot section),
 *          components/running/RunningPanel.tsx (the sidebar, `compact`)
 *
 * Dumb.
 */
"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, Pause } from "lucide-react";
import { clockText } from "@/lib/progress";

/** Minutes:seconds since `since` (or since it appeared on screen), ticking every second. */
function Clock({ since }: { since?: string | null }) {
  const [start] = useState(() => {
    const t = since ? Date.parse(since) : NaN;
    return Number.isFinite(t) ? t : Date.now();
  });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="font-mono text-[11px] tabular-nums text-ink-subtle" aria-label="time so far">
      {clockText(now - start)}
    </span>
  );
}
import type { Progress } from "@/lib/progress";

export function ProgressSteps({
  progress,
  since,
  clock = false,
  compact = false,
}: {
  progress: Progress;
  since?: string | null;
  clock?: boolean;
  /** The sidebar's "Running now" panel: smaller type, the bar fills the panel's width. */
  compact?: boolean;
}) {
  const pct = progress.total ? Math.min(100, Math.round(((progress.done ?? 0) / progress.total) * 100)) : null;
  return (
    <ol className={compact ? "space-y-1" : "space-y-1.5"} aria-live="polite">
      {progress.steps.map((s) => (
        <li key={s.key}>
          <div className={`flex items-center gap-2 ${compact ? "text-[12px]" : "text-[13px]"}`}>
            {s.state === "done" ? (
              <Check className="h-4 w-4 flex-none text-positive" strokeWidth={2.5} aria-label="done" />
            ) : s.state === "running" && progress.paused ? (
              <Pause className="h-4 w-4 flex-none text-warning" strokeWidth={2.5} aria-label="paused" />
            ) : s.state === "running" ? (
              <Loader2 className="h-4 w-4 flex-none animate-spin text-action" aria-label="running" />
            ) : (
              <span className="mx-[5px] h-1.5 w-1.5 flex-none rounded-full bg-rule-strong" aria-label="waiting" />
            )}
            <span className={s.state === "waiting" ? "text-ink-subtle" : s.state === "running" ? "font-semibold text-ink" : "text-ink-muted"}>{s.label}</span>
            {clock && s.state === "running" && !progress.paused && <Clock since={since} />}
          </div>
          {s.state === "running" && progress.line && (
            <div className="ml-6 mt-1 space-y-1">
              <p className={`font-mono text-ink-muted ${compact ? "break-words text-[11px]" : "text-[12px]"}`}>
                › {progress.line}
                {!progress.paused && <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-ink-subtle align-middle" aria-hidden />}
              </p>
              {pct !== null && (
                <div className={`h-1 overflow-hidden rounded bg-rule ${compact ? "w-full" : "w-48"}`} aria-hidden>
                  <div className="ap-bar h-full bg-action" style={{ width: `${pct}%` }} />
                </div>
              )}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
