/**
 * brain/setup.ts — Autopilot's setup step: the AI checks, what a job costs, and how budget and leads follow each
 * other (30 Nov 2026). Pure.
 *
 * Inputs:  how many leads, which AI checks are ticked, the per-lead prices (lib/brain/jobs.ts fills them in)
 * Outputs: cleanAiChecks / toggleCheck (the analysis needs the website check and AI Lookup) · setupEstimate ·
 *          minBudget · leadsForBudget · costShort ("≈ $0.59 · stops at $10")
 * Used by: lib/brain/{rules,jobs}.ts (the server recomputes and refuses a budget below the estimate),
 *          components/brain/SetupCard.tsx (the same numbers while the operator types)
 *
 * Operator decisions (30 Nov 2026): the three AI checks are OFF by default; the budget can't go below the estimate;
 * changing the leads moves the budget, changing the budget shows how many leads it is enough for.
 */

export interface AiChecks {
  /** The AI website check (No / Old / Good website). */
  website: boolean;
  /** AI Lookup (emails, phones, owner). */
  lookup: boolean;
  /** The lead score with its reasons. It reads the other two, so it is never on without them. */
  analysis: boolean;
}

export const NO_CHECKS: AiChecks = { website: false, lookup: false, analysis: false };

export function cleanAiChecks(raw: unknown): AiChecks {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const website = r.website === true;
  const lookup = r.lookup === true;
  return { website, lookup, analysis: r.analysis === true && website && lookup };
}

/** One tick-box changed: the analysis brings the other two with it; losing one of them drops the analysis. */
export function toggleCheck(c: AiChecks, key: keyof AiChecks, on: boolean): AiChecks {
  if (key === "analysis") return on ? { website: true, lookup: true, analysis: true } : { ...c, analysis: false };
  const next = { ...c, [key]: on };
  return { ...next, analysis: next.analysis && next.website && next.lookup };
}

export interface SetupPrices {
  /** The search itself (0 for a batch we already have or an attached list). */
  searchPerLead: number;
  /** Autopilot deciding offer and channels for one lead. */
  judgePerLead: number;
  /** Contact forms, averaged over the leads (not every lead gets one). */
  formPerLead: number;
  websitePerLead: number;
  lookupPerLead: number;
  analysisPerLead: number;
  /** The most leads one batch runs a check on. */
  checkCap: number;
  maxLeads: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** What the job is expected to cost: `searchUsd` is the search plus the ticked checks. */
export function setupEstimate(leads: number, checks: AiChecks, p: SetupPrices): { searchUsd: number; judgeUsd: number; formsUsd: number; totalUsd: number } {
  const n = Math.max(0, Math.floor(leads));
  const checked = Math.min(n, Math.max(0, p.checkCap));
  const perChecked = (checks.website ? p.websitePerLead : 0) + (checks.lookup ? p.lookupPerLead : 0) + (checks.analysis ? p.analysisPerLead : 0);
  const searchUsd = cents(n * p.searchPerLead + checked * perChecked);
  const judgeUsd = cents(n * p.judgePerLead);
  const formsUsd = cents(n * p.formPerLead);
  return { searchUsd, judgeUsd, formsUsd, totalUsd: cents(searchUsd + judgeUsd + formsUsd) };
}

/** The smallest budget the page offers: the estimate, as whole dollars, at least $1. */
export function minBudget(totalUsd: number): number {
  return Math.max(1, Math.ceil(totalUsd - 0.0001));
}

/** The most leads (1..maxLeads) whose estimate fits in this budget; 1 when even one doesn't. */
export function leadsForBudget(budgetUsd: number, checks: AiChecks, p: SetupPrices): number {
  let lo = 1;
  let hi = Math.max(1, Math.floor(p.maxLeads));
  if (setupEstimate(hi, checks, p).totalUsd <= budgetUsd + 0.0001) return hi;
  // The estimate only grows with the leads: binary search for the last one that fits.
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (setupEstimate(mid, checks, p).totalUsd <= budgetUsd + 0.0001) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

const money = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/** The one line beside Continue. */
export function costShort(totalUsd: number, budgetUsd: number): string {
  return `≈ $${totalUsd.toFixed(2)} · stops at ${money(budgetUsd)}`;
}
