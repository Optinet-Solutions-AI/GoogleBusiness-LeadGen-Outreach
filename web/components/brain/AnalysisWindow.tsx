/**
 * brain/AnalysisWindow.tsx — the AI's analysis of one lead, in a window (30 Nov 2026: it made the plan's rows too tall).
 *
 * Inputs:  the row (business name, the lead score with its reasons and what holds it back, Autopilot's own reason)
 * Outputs: the window; onClose (Esc, the backdrop, the X)
 * Used by: components/brain/PlanTable.tsx
 *
 * Dumb: reads only.
 */
"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import type { ScoreSummary } from "@/lib/leads/lead-score";
import { ScoreChip } from "@/components/leads/ScoreChip";

export function AnalysisWindow({
  businessName,
  score,
  reason,
  standardRule,
  onClose,
}: {
  businessName: string;
  score: ScoreSummary | null;
  reason: string;
  /** The AI's own answer wasn't usable (or it wasn't asked): the standard rule decided. */
  standardRule: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const scored = !!score && score.score !== null;
  return (
    <div className="ap-fade fixed inset-0 z-[60] flex items-end justify-center bg-ink/40 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`AI analysis of ${businessName}`}
        className="ap-rise flex max-h-[90vh] w-full flex-col rounded-t-xl border border-rule bg-white shadow-xl sm:max-w-[520px] sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-rule px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold text-ink">{businessName}</h2>
            <p className="text-[12px] text-ink-muted">AI analysis</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-ink-muted hover:bg-surface-alt hover:text-ink">
            <X className="h-4 w-4" strokeWidth={2} aria-hidden />
          </button>
        </header>
        <div className="space-y-4 overflow-y-auto px-5 py-4 text-[13px] text-ink">
          {scored && score ? (
            <div className="space-y-2">
              <ScoreChip score={score} className="flex w-fit" />
              {score.reasons.length > 0 && (
                <ul className="list-disc space-y-1 pl-5">
                  {score.reasons.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              )}
              {score.holding_back && (
                <p>
                  <span className="font-semibold">Holding it back:</span> {score.holding_back}
                </p>
              )}
            </div>
          ) : (
            <p className="text-ink-muted">This lead wasn&rsquo;t scored (the AI analysis wasn&rsquo;t ticked in setup, or its website couldn&rsquo;t be checked).</p>
          )}
          <div className="rounded-lg border border-rule bg-surface-alt px-3 py-2">
            <p className="text-[12px] font-semibold text-ink">Autopilot&rsquo;s decision</p>
            <p className="mt-0.5">{reason}</p>
            {standardRule && <p className="mt-1 text-[11px] text-ink-muted">Decided by the standard rule (the AI&rsquo;s own answer wasn&rsquo;t usable, or it wasn&rsquo;t asked).</p>}
          </div>
        </div>
      </section>
    </div>
  );
}
