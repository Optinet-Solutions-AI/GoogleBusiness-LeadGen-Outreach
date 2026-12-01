"use client";

/**
 * batches/AiChecksRow.tsx — the three AI checks in the Find leads form, one row, the same words as Autopilot's Set up
 * card (merged Batches + Autopilot, 1 Dec 2026).
 *
 * Inputs:  which checks are ticked, which are locked (a gap mission needs the website check), onChange
 * Outputs: three tick cards; nothing is fetched or paid here
 * Used by: components/NewBatchModal.tsx
 *
 * Dumb: the form decides the defaults (manual = all ticked, as before; Autopilot = none unless the mission needs one).
 */
import { Check } from "lucide-react";
import { cx } from "@/lib/cx";
import type { AiChecks } from "@/lib/brain/setup";

const CARDS: { key: keyof AiChecks; title: string; hint: string }[] = [
  { key: "website", title: "Check their websites with AI", hint: "No, old or good website · about 1¢ a lead" },
  { key: "lookup", title: "AI Lookup", hint: "Finds emails, phones and the owner · about 2–5¢ a lead" },
  { key: "analysis", title: "AI analysis of each lead", hint: "A score with its reasons (uses the other two) · about 0.5¢ a lead" },
];

export function AiChecksRow({ checks, locked = [], onChange, disabled }: { checks: AiChecks; locked?: (keyof AiChecks)[]; onChange: (next: AiChecks) => void; disabled?: boolean }) {
  return (
    <fieldset>
      <legend className="text-[12px] font-semibold text-ink mb-1.5">AI checks</legend>
      <div className="grid grid-cols-1 gap-2">
        {CARDS.map((c) => {
          const on = checks[c.key];
          const isLocked = locked.includes(c.key);
          return (
            <label
              key={c.key}
              className={cx(
                "flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px] cursor-pointer",
                on ? "border-action bg-action/5" : "border-rule bg-surface",
                (isLocked || disabled) && "cursor-default",
              )}
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={on}
                disabled={isLocked || disabled}
                onChange={(e) => onChange({ ...checks, [c.key]: e.target.checked })}
              />
              <span aria-hidden className={cx("mt-0.5 flex h-[15px] w-[15px] flex-none items-center justify-center rounded-[3px] border", on ? "border-action bg-action text-white" : "border-rule-strong bg-white")}>
                {on && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              <span>
                <span className="block font-semibold text-ink">{c.title}</span>
                <span className="block text-[11px] text-ink-muted">
                  {c.hint}
                  {isLocked ? " · needed for this mission" : ""}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
