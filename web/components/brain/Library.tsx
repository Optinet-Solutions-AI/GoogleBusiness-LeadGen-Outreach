/**
 * brain/Library.tsx — the side drawer with every Autopilot mission so far (30 Nov 2026; it was the "Logs" fold).
 *
 * Inputs:  open, the missions to list (all of them, stopped and cancelled ones too), the selected one
 * Outputs: onPick(id) (the drawer closes), onClose (Esc, the backdrop, the X)
 * Used by: components/brain/BrainClient.tsx
 *
 * Dumb.
 */
"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { cx } from "@/lib/cx";
import { relativeTime } from "@/lib/format";
import type { JobStatus } from "@/lib/brain/rules";
import { statusText } from "@/lib/brain/view";

export interface LibraryItem {
  id: string;
  command: string;
  status: JobStatus;
  notice: string | null;
  spent_usd: number;
  settings: { budgetUsd: number };
  created_at: string;
}

export function Library({ open, items, selected, onPick, onClose }: { open: boolean; items: LibraryItem[]; selected: string | null; onPick: (id: string) => void; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="ap-fade fixed inset-0 z-[60] bg-ink/30" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Library"
        className="ap-slide-in absolute right-0 top-0 flex h-full w-full max-w-[380px] flex-col border-l border-rule bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-rule px-4 py-3">
          <h2 className="text-[15px] font-semibold text-ink">
            Library <span className="font-normal text-ink-muted">({items.length})</span>
          </h2>
          <button type="button" onClick={onClose} aria-label="Close the Library" className="rounded-md p-1 text-ink-muted hover:bg-surface-alt hover:text-ink">
            <X className="h-4 w-4" strokeWidth={2} aria-hidden />
          </button>
        </header>
        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {!items.length && <p className="px-2 py-3 text-[13px] text-ink-muted">No missions yet.</p>}
          {items.map((j) => (
            <button
              key={j.id}
              type="button"
              onClick={() => onPick(j.id)}
              className={cx("block w-full rounded-lg border px-3 py-2 text-left transition-colors", selected === j.id ? "border-action bg-action/5" : "border-transparent hover:bg-surface-alt")}
            >
              <span className="block truncate text-[13px] font-semibold text-ink">{j.command}</span>
              <span className="mt-0.5 block text-[11px] text-ink-muted">
                {statusText(j)} · {relativeTime(j.created_at)}
              </span>
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
