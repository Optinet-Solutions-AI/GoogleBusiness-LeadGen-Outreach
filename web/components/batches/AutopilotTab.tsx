"use client";

/**
 * batches/AutopilotTab.tsx — the Autopilot part of a batch page (merged Batches + Autopilot, 1 Dec 2026): today's
 * mission view (plan, Approve, running counts, Pause / Resume / Cancel / Raise budget / Send now) for the batch's newest
 * mission, and its earlier missions folded underneath.
 *
 * Inputs:  the newest mission's id + stage, whether it opens first, the earlier missions (id, stage, notice, date)
 * Outputs: renders components/brain/JobView unchanged inside an opening section; refreshes the page when it changes
 * Used by: app/(dashboard)/batches/[id]/page.tsx
 */
import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { JobView } from "@/components/brain/JobView";

export function AutopilotTab({
  jobId,
  stage,
  open,
  earlier,
}: {
  jobId: string;
  stage: string;
  open: boolean;
  earlier: { jobId: string; stage: string; notice: string | null; createdAt: string }[];
}) {
  const router = useRouter();
  // Stable, so a page refresh never resets the mission view (JobView reloads when onChanged changes: review fix).
  const refresh = useCallback(() => router.refresh(), [router]);
  return (
    <details open={open} className="group rounded-lg border border-action/30 bg-surface" id="autopilot">
      <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
        <span className="text-[14px] font-semibold text-ink">Autopilot</span>
        <span className="rounded-full border border-action/30 bg-action/10 px-2.5 py-0.5 text-[12px] font-semibold text-action">{stage}</span>
      </summary>
      <div className="border-t border-rule p-4">
        <JobView jobId={jobId} onChanged={refresh} />
        {earlier.length > 0 && (
          <details className="mt-4 rounded-lg border border-rule px-3 py-2">
            <summary className="cursor-pointer text-[12px] font-semibold text-ink-muted">Earlier missions on this search ({earlier.length})</summary>
            <ul className="mt-2 space-y-1 text-[12px] text-ink-muted">
              {earlier.map((e) => (
                <li key={e.jobId}>
                  {new Date(e.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · {e.stage}
                  {e.notice ? ` · ${e.notice}` : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </details>
  );
}
