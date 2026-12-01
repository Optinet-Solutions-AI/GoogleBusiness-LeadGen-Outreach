"use client";

/**
 * batches/HandOverButton.tsx — "Let Autopilot work this batch" on a finished batch (merged Batches + Autopilot,
 * 1 Dec 2026): a small window with the budget and EU / UK, then "Plan it".
 *
 * Inputs:  the batch id, how many leads it has, why it can't be handed over now (or null), open on load (?handover=1)
 * Outputs: POST /api/batches/:id/autopilot { settings } → the page refreshes onto its Autopilot section; nothing is sent
 *          before the plan is approved. A refusal from the server (an email running on it, budget) is shown as is.
 * Used by: app/(dashboard)/batches/[id]/page.tsx
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Brain, X } from "lucide-react";
import { fetchJson } from "@/lib/fetch-json";
import { pokeRunning } from "@/components/running/useRunning";
import { costShort, minBudget, NO_CHECKS, setupEstimate, type SetupPrices } from "@/lib/brain/setup";
import { AutopilotFields } from "./AutopilotFields";

export function HandOverButton({ batchId, leads, refusal, openOnLoad }: { batchId: string; leads: number; refusal: string | null; openOnLoad: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(openOnLoad && !refusal);
  const [prices, setPrices] = useState<SetupPrices | null>(null);
  const [budget, setBudget] = useState(10);
  const [includeEu, setIncludeEu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || prices) return;
    fetchJson<{ prices: SetupPrices }>(`/api/brain/prices?intent=work_batch&leads=${leads}`).then((r) => r.success && setPrices(r.data.prices));
  }, [open, prices, leads]);

  const est = prices ? setupEstimate(leads, NO_CHECKS, prices) : null;
  const min = est ? minBudget(est.totalUsd) : 1;
  const budgetUsd = Math.max(budget, min);

  async function planIt() {
    setBusy(true);
    setError(null);
    const r = await fetchJson<{ job: { id: string } }>(`/api/batches/${batchId}/autopilot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: { budgetUsd, includeEu } }),
    });
    setBusy(false);
    if (!r.success) return void setError(r.error);
    setOpen(false);
    pokeRunning();
    router.replace(`/batches/${batchId}?tab=autopilot`);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={!!refusal}
        title={refusal ?? "Autopilot picks who to contact and how; you approve the plan before anything is sent."}
        onClick={() => setOpen(true)}
      >
        <Brain className="h-4 w-4" strokeWidth={2} aria-hidden />
        Let Autopilot work this search
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/40 p-4" onClick={() => !busy && setOpen(false)}>
          <section className="w-full max-w-[440px] rounded-xl border border-rule bg-white shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-labelledby="handover-title">
            <header className="flex items-center justify-between border-b border-rule px-5 py-4">
              <h2 id="handover-title" className="text-[15px] font-semibold text-ink">Let Autopilot work this search</h2>
              <button type="button" onClick={() => setOpen(false)} disabled={busy} aria-label="Close" className="text-ink-subtle hover:text-ink">
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="space-y-4 px-5 py-4">
              <p className="text-[12px] text-ink-muted">
                It picks who to contact among the {leads} leads and how, then shows you one plan. Nothing is sent before you approve it.
              </p>
              <AutopilotFields budget={budgetUsd} minBudget={min} enough={null} includeEu={includeEu} mission={null} onBudget={(n) => setBudget(Number.isFinite(n) ? n : min)} onEu={setIncludeEu} disabled={busy} />
              <div className="flex items-center justify-between rounded-lg border border-rule px-3 py-2.5 text-[13px]">
                <span className="font-semibold">Estimated cost</span>
                <span className="font-semibold">{est ? costShort(est.totalUsd, budgetUsd) : "…"}</span>
              </div>
              {error && <p className="rounded-lg border border-urgent/30 bg-urgent-soft px-3 py-2 text-[12px] text-ink">{error}</p>}
            </div>
            <footer className="flex justify-end gap-3 border-t border-rule bg-surface-alt px-5 py-3">
              <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void planIt()} disabled={busy || !est}>
                {busy ? "Starting…" : "Plan it"}
              </button>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}
