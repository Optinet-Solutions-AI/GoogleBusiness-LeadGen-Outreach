/**
 * brain/Stepper.tsx — Autopilot's five steps across the top of the card: Describe → Set up → Find & check → Review →
 * Running (30 Nov 2026).
 *
 * Inputs:  the current step (lib/brain/view.ts stepOf), whether Autopilot is working right now (the dot pulses)
 * Outputs: the row of steps: finished ones ticked, the current one highlighted. Display only (no jumping back).
 * Used by: components/brain/BrainClient.tsx (Describe), components/brain/JobView.tsx (the rest)
 *
 * Dumb.
 */
"use client";

import { cx } from "@/lib/cx";
import { FLOW } from "@/lib/brain/view";

export function Stepper({ step, working = false, stopped = false }: { step: number; working?: boolean; stopped?: boolean }) {
  return (
    <ol className="flex items-center gap-1 sm:gap-2" aria-label="Steps">
      {FLOW.map((label, i) => {
        const done = i < step;
        const current = i === step;
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2" aria-current={current ? "step" : undefined}>
            <span
              className={cx(
                "flex h-5 w-5 flex-none items-center justify-center rounded-full text-[10px] font-bold transition-colors duration-300",
                done && "bg-positive text-white",
                current && !stopped && "bg-action text-white",
                current && stopped && "bg-ink-subtle text-white",
                !done && !current && "bg-rule text-ink-subtle",
                current && working && "ap-pulse",
              )}
            >
              {done ? (
                <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path className="ap-draw" d="M3.5 8.5l3 3 6-6.5" />
                </svg>
              ) : (
                i + 1
              )}
            </span>
            <span className={cx("truncate text-[11px] sm:text-[12px]", current ? "font-semibold text-ink" : done ? "text-ink-muted" : "text-ink-subtle")}>{label}</span>
            {i < FLOW.length - 1 && <span className={cx("h-px min-w-2 flex-1 transition-colors duration-300", done ? "bg-positive/60" : "bg-rule")} aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}
