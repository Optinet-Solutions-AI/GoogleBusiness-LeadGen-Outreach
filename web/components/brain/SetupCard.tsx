/**
 * brain/SetupCard.tsx — Autopilot's "Set up the mission" step: leads and budget that follow each other, the AI checks
 * to pay for, EU / UK when the place is there, then Continue (30 Nov 2026).
 *
 * Inputs:  the setup the server sent (lib/brain/setup.ts JobSetup: leads, prices, which boxes to show; a gap mission's
 *          rule and the check it needs, ticked and locked, 1 Dec 2026), busy
 * Outputs: onStart({ budgetUsd, leads?, aiChecks?, includeEu }) — the server checks every number again
 * Used by: components/brain/JobView.tsx
 *
 * Dumb: every number comes from lib/brain/setup.ts (pure, the same functions the server uses).
 */
"use client";

import { useState } from "react";
import { cx } from "@/lib/cx";
import { Button } from "@/components/ui/Button";
import { InfoTip } from "@/components/ui/InfoTip";
import { costShort, initialSetup, keepLocked, leadsForBudget, minBudget, setupEstimate, withAllChecks, withBudget, withCheck, withLeads, type AiChecks, type JobSetup, type SetupState } from "@/lib/brain/setup";

const INPUT = "h-9 w-24 rounded-lg border border-rule-strong bg-white px-3 text-[14px] font-semibold text-ink outline-none focus:border-action focus:ring-2 focus:ring-action/20";
const cents = (usd: number) => (usd < 0.1 ? `${(usd * 100).toFixed(usd * 100 < 1 ? 1 : 0)}¢` : `$${usd.toFixed(2)}`);

const CHECKS: { key: keyof AiChecks; label: string; hint: string; price: (p: JobSetup["prices"]) => number }[] = [
  { key: "website", label: "Check their websites with AI", hint: "No, old or good website", price: (p) => p.websitePerLead },
  { key: "lookup", label: "AI Lookup", hint: "Finds emails, phones and the owner", price: (p) => p.lookupPerLead },
  { key: "analysis", label: "AI analysis of each lead", hint: "A score with its reasons (uses the other two)", price: (p) => p.analysisPerLead },
];

export interface SetupAnswer {
  budgetUsd: number;
  leads?: number;
  aiChecks?: AiChecks;
  includeEu: boolean;
}

export function SetupCard({ setup, busy, onStart }: { setup: JobSetup; busy: boolean; onStart: (a: SetupAnswer) => void }) {
  const p = setup.prices;
  const locked = setup.locked ?? [];
  // A gap mission's needed check starts ticked and stays ticked (1 Dec 2026): every change goes through keepLocked.
  const [s, setRaw] = useState<SetupState>(() => keepLocked(initialSetup(setup.leads, p, setup.checks), locked, p));
  const setS = (fn: (cur: SetupState) => SetupState) => setRaw((cur) => keepLocked(fn(cur), locked, p));
  const [includeEu, setIncludeEu] = useState(false);
  // What is being typed: the numbers follow each other when the field is left (or Enter), not on every key.
  const [draft, setDraft] = useState<{ leads?: string; budget?: string }>({});

  const est = setupEstimate(s.leads, s.checks, p);
  const min = minBudget(est.totalUsd);
  const enough = setup.leadsEditable ? leadsForBudget(s.budgetUsd, s.checks, p) : null;
  const chips = [...new Set([min, 10, 20, 50])].filter((b) => b >= min);

  const commitLeads = () => {
    if (draft.leads !== undefined) setS((cur) => withLeads(cur, Number(draft.leads), p));
    setDraft((d) => ({ ...d, leads: undefined }));
  };
  const commitBudget = () => {
    if (draft.budget !== undefined) setS((cur) => withBudget(cur, Number(draft.budget), p, setup.leadsEditable));
    setDraft((d) => ({ ...d, budget: undefined }));
  };
  const onEnter = (fn: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      fn();
    }
  };

  return (
    <div className="ap-rise space-y-4 rounded-lg border border-rule bg-surface p-4">
      <p className="text-[14px] font-semibold text-ink">Set up the mission</p>
      {setup.mission && <p className="rounded-lg border border-action/20 bg-action/5 px-3 py-2 text-[12px] text-ink">{setup.mission} Other leads are left out, never contacted.</p>}

      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <label className="space-y-1">
          <span className="block text-[12px] font-semibold text-ink">Leads</span>
          {setup.leadsEditable ? (
            <input
              type="number"
              min={1}
              max={p.maxLeads}
              value={draft.leads ?? s.leads}
              onChange={(e) => setDraft((d) => ({ ...d, leads: e.target.value }))}
              onBlur={commitLeads}
              onKeyDown={onEnter(commitLeads)}
              className={INPUT}
              aria-label="How many leads"
            />
          ) : (
            <span className="flex h-9 items-center text-[14px] font-semibold text-ink">{s.leads}</span>
          )}
        </label>

        <div className="space-y-1">
          <span className="block text-[12px] font-semibold text-ink">Budget</span>
          <div className="flex flex-wrap items-center gap-2">
            <span className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[14px] font-semibold text-ink-muted">$</span>
              <input
                type="number"
                min={min}
                max={500}
                value={draft.budget ?? s.budgetUsd}
                onChange={(e) => setDraft((d) => ({ ...d, budget: e.target.value }))}
                onBlur={commitBudget}
                onKeyDown={onEnter(commitBudget)}
                className={cx(INPUT, "pl-6")}
                aria-label="Budget in dollars"
              />
            </span>
            {chips.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => {
                  setDraft((d) => ({ ...d, budget: undefined }));
                  setS((cur) => withBudget(cur, b, p, setup.leadsEditable));
                }}
                className={cx(
                  "h-7 rounded-full border px-2.5 text-[12px] font-semibold transition-colors",
                  s.budgetUsd === b ? "border-action bg-action/10 text-action" : "border-rule text-ink-muted hover:border-rule-strong hover:text-ink",
                )}
              >
                ${b}
                {b === min && <span className="ml-1 font-normal">min</span>}
              </button>
            ))}
          </div>
        </div>

        {enough !== null && enough > s.leads && <p className="pb-2 text-[12px] text-ink-muted">Enough for about {enough} leads.</p>}
      </div>

      {setup.showChecks && (
        <fieldset className="space-y-1.5">
          <legend className="flex w-full items-center gap-1.5 text-[12px] font-semibold text-ink">
            AI checks
            <InfoTip label="About the AI checks">
              Off unless you tick them. Without AI Lookup only the contacts Google and the business&rsquo;s own website show are used. The analysis reads the other two, so
              ticking it ticks them too.
            </InfoTip>
            {(() => {
              const all = s.checks.website && s.checks.lookup && s.checks.analysis;
              return (
                <button type="button" className="ml-2 text-[12px] font-semibold text-action hover:underline" onClick={() => setS((cur) => withAllChecks(cur, !all, p))}>
                  {all ? "Uncheck all" : "Check all"}
                </button>
              );
            })()}
          </legend>
          <div className="grid gap-1.5 sm:grid-cols-3">
            {CHECKS.map((c) => (
              <label
                key={c.key}
                className={cx(
                  "flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 transition-colors",
                  s.checks[c.key] ? "border-action bg-action/5" : "border-rule hover:border-rule-strong",
                )}
              >
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={s.checks[c.key]}
                  disabled={locked.includes(c.key)}
                  onChange={(e) => setS((cur) => withCheck(cur, c.key, e.target.checked, p))}
                />
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-ink">{c.label}</span>
                  <span className="block text-[11px] text-ink-muted">
                    {c.hint} · {cents(c.price(p))} a lead{locked.includes(c.key) ? " · needed for this mission" : ""}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {setup.showEu && (
        <label className="flex items-center gap-2 text-[13px] text-ink">
          <input type="checkbox" checked={includeEu} onChange={(e) => setIncludeEu(e.target.checked)} />
          Include EU / UK leads <span className="text-ink-muted">(email and contact form only, never called)</span>
        </label>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-3">
        <Button
          onClick={() => {
            // A number still being typed counts (Continue can be pressed straight from a field).
            let f = s;
            if (draft.leads !== undefined) f = withLeads(f, Number(draft.leads), p);
            if (draft.budget !== undefined) f = withBudget(f, Number(draft.budget), p, setup.leadsEditable);
            onStart({
              budgetUsd: f.budgetUsd,
              includeEu,
              ...(setup.leadsEditable ? { leads: f.leads } : {}),
              ...(setup.showChecks ? { aiChecks: f.checks } : {}),
            });
          }}
          loading={busy}
          disabled={busy}
        >
          Continue
        </Button>
        <span className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
          {costShort(est.totalUsd, s.budgetUsd)}
          <InfoTip label="What the cost is made of">
            <span className="block">Search{setup.showChecks ? " and AI checks" : ""}: ${est.searchUsd.toFixed(2)}</span>
            <span className="block">Picking the leads: ${est.judgeUsd.toFixed(2)}</span>
            <span className="block">Contact forms, up to: ${est.formsUsd.toFixed(2)}</span>
            <span className="mt-1 block text-ink-muted">AI calls are limited by number, not money. Autopilot stops when the budget is reached.</span>
          </InfoTip>
        </span>
      </div>
    </div>
  );
}
