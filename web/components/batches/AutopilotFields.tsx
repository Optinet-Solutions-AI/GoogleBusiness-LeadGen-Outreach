"use client";

/**
 * batches/AutopilotFields.tsx — what "Autopilot works them" adds to the Find leads form: budget, EU / UK, the gap
 * mission's rule (merged Batches + Autopilot, 1 Dec 2026).
 *
 * Inputs:  the budget, its floor (the estimate, rounded up), how many leads it covers, the EU / UK tick, the gap's rule
 * Outputs: the fields; every change goes back through the callbacks
 * Used by: components/NewBatchModal.tsx, components/batches/HandOverButton.tsx
 *
 * Dumb: the numbers come from lib/brain/setup.ts (the same as today's Set up card).
 */
import { cx } from "@/lib/cx";

export function AutopilotFields({
  budget,
  minBudget,
  enough,
  includeEu,
  mission,
  onBudget,
  onEu,
  disabled,
}: {
  budget: number;
  minBudget: number;
  /** "Enough for about N leads." (a new search only) */
  enough: number | null;
  includeEu: boolean;
  /** A gap mission's rule in one sentence, or null. */
  mission: string | null;
  onBudget: (usd: number) => void;
  onEu: (on: boolean) => void;
  disabled?: boolean;
}) {
  const chips = [...new Set([minBudget, 10, 20, 50])].filter((b) => b >= minBudget).sort((a, b) => a - b);
  return (
    <div className="space-y-3">
      {mission && (
        <div className="rounded-lg border border-action/20 bg-action/5 px-3 py-2 text-[12px] text-ink">
          <span className="font-semibold">This mission: </span>
          {mission}
        </div>
      )}
      <div>
        <span className="block text-[12px] font-semibold text-ink mb-1.5">Budget</span>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-9 w-28 items-center gap-1 rounded-md border border-rule-strong bg-white px-3 text-[13px]">
            <span className="text-ink-subtle">$</span>
            <input
              type="number"
              min={minBudget}
              max={500}
              value={budget}
              disabled={disabled}
              onChange={(e) => onBudget(Number(e.target.value))}
              aria-label="Budget in dollars"
              className="w-full outline-none"
            />
          </label>
          {chips.map((b) => (
            <button
              key={b}
              type="button"
              disabled={disabled}
              onClick={() => onBudget(b)}
              className={cx(
                "h-7 rounded-full border px-2.5 text-[12px] font-semibold",
                budget === b ? "border-action bg-action/10 text-action" : "border-rule text-ink-muted hover:border-rule-strong",
              )}
            >
              ${b}
              {b === minBudget ? " min" : ""}
            </button>
          ))}
        </div>
        {enough !== null && <p className="mt-1.5 text-[11px] text-ink-muted">Enough for about {enough} leads.</p>}
      </div>
      <label className="flex items-start gap-2 text-[12px] text-ink">
        <input type="checkbox" className="mt-0.5" checked={includeEu} disabled={disabled} onChange={(e) => onEu(e.target.checked)} />
        <span>Include EU / UK leads (email and contact form only, never called)</span>
      </label>
    </div>
  );
}
