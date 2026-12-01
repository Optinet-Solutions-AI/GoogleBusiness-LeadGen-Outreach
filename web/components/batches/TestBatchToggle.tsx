"use client";

/**
 * batches/TestBatchToggle.tsx — the "Test" switch on a batch page (1 Dec 2026, migration 085): QA marks a batch as
 * test, or takes the label off.
 *
 * Inputs:  the batch id and its label as the server read it; POST /api/batches/:id/test { is_test }
 * Outputs: a small switch; the page refreshes so the label shows everywhere
 * Used by: app/(dashboard)/batches/[id]/page.tsx
 *
 * Dumb. A test batch and its leads stay in the lists with a "Test" label and are left out of every number (Today,
 * Analytics, Revenue, Status, CRM).
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical } from "lucide-react";
import { cx } from "@/lib/cx";
import { fetchJson } from "@/lib/fetch-json";
import { toast } from "@/components/ui/toast-store";

export function TestBatchToggle({ batchId, isTest: serverIsTest }: { batchId: string; isTest: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(serverIsTest);
  useEffect(() => setOn(serverIsTest), [serverIsTest]);
  const [busy, setBusy] = useState(false);

  async function flip() {
    setBusy(true);
    const r = await fetchJson<{ is_test: boolean }>(`/api/batches/${batchId}/test`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_test: !on }),
    });
    setBusy(false);
    if (!r.success) return void toast.warning(r.error);
    setOn(r.data.is_test);
    toast.success(r.data.is_test ? "Marked as test: left out of the dashboard numbers." : "No longer a test search: it counts in the numbers.");
    router.refresh();
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={busy}
      onClick={() => void flip()}
      title={on ? "A test search: shown with a Test label, left out of the dashboard, analytics and revenue numbers. Click to make it a real one." : "Mark this search as test: it keeps showing in the lists with a Test label, but is left out of every number."}
      className={cx(
        "inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors disabled:opacity-60",
        on ? "border-action/40 bg-action/10 text-action" : "border-rule bg-surface text-ink-muted hover:text-ink",
      )}
    >
      <FlaskConical className="h-4 w-4" strokeWidth={2} aria-hidden />
      Test
      <span className={cx("relative h-4 w-7 rounded-full transition-colors", on ? "bg-action" : "bg-ink-subtle")} aria-hidden>
        <span className={cx("absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all", on ? "left-3.5" : "left-0.5")} />
      </span>
    </button>
  );
}

/** The small "Test" label shown beside a test batch or lead in a list. */
export function TestTag({ className }: { className?: string }) {
  return (
    <span
      title="Test data: left out of the dashboard, analytics and revenue numbers"
      className={cx("inline-flex items-center rounded border border-action/30 bg-action/10 px-1.5 py-px align-middle text-[10px] font-bold uppercase tracking-wider text-action", className)}
    >
      Test
    </span>
  );
}
