/**
 * brain/setup.ts — Autopilot's setup step: the AI checks, what a job costs, and how budget and leads follow each
 * other (30 Nov 2026). Pure.
 *
 * Inputs:  how many leads, which AI checks are ticked, the per-lead prices (lib/brain/jobs.ts fills them in)
 * Outputs: cleanAiChecks / toggleCheck (the analysis needs the website check and AI Lookup) · setupEstimate ·
 *          minBudget · leadsForBudget · costShort ("≈ $0.59 · stops at $10") · JobSetup (what the card is given) ·
 *          initialSetup / withLeads / withBudget / withCheck (the card's numbers following each other)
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

/* ---------------------------------------------------------------- the setup card ------------------------------- */

/** What the setup step shows: the leads, the prices behind the estimate, which boxes to offer. */
export interface JobSetup {
  leads: number;
  /** A new search: the operator may change how many. A batch we have / an attached list: fixed. */
  leadsEditable: boolean;
  prices: SetupPrices;
  /** The AI check boxes (not for a batch we already have: it has what it has). */
  showChecks: boolean;
  /** The EU / UK box: only when the place is there. */
  showEu: boolean;
  /** The boxes as they start: all off, except what the mission needs. */
  checks: AiChecks;
  estimate: ReturnType<typeof setupEstimate>;
  /** Checks the mission needs (a gap mission that reads the website check, 1 Dec 2026): ticked and can't be unticked. */
  locked?: (keyof AiChecks)[];
  /** A gap mission's rule in one sentence ("Keeps only …"), shown on the card. */
  mission?: string | null;
}

/** The three numbers the card keeps in step. */
export interface SetupState {
  leads: number;
  budgetUsd: number;
  checks: AiChecks;
}

const MAX_BUDGET = 500;
const floorOf = (s: { leads: number; checks: AiChecks }, p: SetupPrices) => minBudget(setupEstimate(s.leads, s.checks, p).totalUsd);

/** The card as it opens: the asked leads, no AI check (or the mission's), the smallest budget. */
export function initialSetup(leads: number, p: SetupPrices, checks: AiChecks = NO_CHECKS): SetupState {
  const s = { leads: Math.max(1, Math.floor(leads)), checks: cleanAiChecks(checks) };
  return { ...s, budgetUsd: floorOf(s, p) };
}

/** The checks a mission needs stay ticked whatever box was changed (the budget follows as for one box). */
export function keepLocked(s: SetupState, locked: readonly (keyof AiChecks)[] | undefined, p: SetupPrices): SetupState {
  let out = s;
  for (const k of locked ?? []) if (!out.checks[k]) out = withCheck(out, k, true, p);
  return out;
}

/** The checks a job runs: the ones ticked, plus the ones its mission needs. */
export function withNeeded(checks: AiChecks, locked: readonly (keyof AiChecks)[] | undefined): AiChecks {
  let out = checks;
  for (const k of locked ?? []) if (!out[k]) out = toggleCheck(out, k, true);
  return out;
}

/** The budget follows a change when it sat exactly on the old minimum, or is now under the new one. */
function follow(before: SetupState, next: { leads: number; checks: AiChecks }, p: SetupPrices): SetupState {
  const oldMin = floorOf(before, p);
  const newMin = floorOf(next, p);
  const budgetUsd = before.budgetUsd === oldMin || before.budgetUsd < newMin ? newMin : before.budgetUsd;
  return { ...next, budgetUsd: Math.min(MAX_BUDGET, budgetUsd) };
}

export function withLeads(s: SetupState, leads: number, p: SetupPrices): SetupState {
  const n = Math.min(Math.max(1, Math.floor(p.maxLeads)), Math.max(1, Math.floor(Number.isFinite(leads) ? leads : 1)));
  return follow(s, { leads: n, checks: s.checks }, p);
}

export function withCheck(s: SetupState, key: keyof AiChecks, on: boolean, p: SetupPrices): SetupState {
  return follow(s, { leads: s.leads, checks: toggleCheck(s.checks, key, on) }, p);
}

/**
 * A new budget ($1–500). Under what the leads need: a new search lowers the leads to what it is enough for; fixed
 * leads (a batch we have, a list) keep the minimum instead.
 */
export function withBudget(s: SetupState, budgetUsd: number, p: SetupPrices, leadsEditable: boolean): SetupState {
  const b = Math.min(MAX_BUDGET, Math.max(1, Math.round((Number.isFinite(budgetUsd) ? budgetUsd : 1) * 100) / 100));
  const min = floorOf(s, p);
  if (b >= min) return { ...s, budgetUsd: b };
  if (!leadsEditable) return { ...s, budgetUsd: min };
  const leads = leadsForBudget(b, s.checks, p);
  // Even one lead may not fit a tiny budget: then the budget is that one lead's minimum.
  return { ...s, leads, budgetUsd: Math.max(b, floorOf({ leads, checks: s.checks }, p)) };
}

/** Check all / Uncheck all on the AI checks (30 Nov 2026). The budget follows as for one box. */
export function withAllChecks(s: SetupState, on: boolean, p: SetupPrices): SetupState {
  return follow(s, { leads: s.leads, checks: on ? { website: true, lookup: true, analysis: true } : NO_CHECKS }, p);
}
