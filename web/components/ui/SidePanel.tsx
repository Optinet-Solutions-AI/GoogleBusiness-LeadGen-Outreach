"use client";

/**
 * ui/SidePanel.tsx — a panel that slides in from the right over the page (1 Dec 2026, Batches clean-up: Daily batches,
 * stopped missions and "Describe it" live here instead of on the page).
 *
 * Inputs:  open, title, onClose, children; optional width
 * Outputs: a right-hand drawer with a dimmed page behind it; Esc, the X or a click on the dimmed page closes it
 * Used by: components/batches/BatchesToolbar.tsx, components/NewBatchButton.tsx
 *
 * Dumb.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export function SidePanel({
  open,
  title,
  onClose,
  children,
  width = 440,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // A window opened on top (e.g. Find leads) handles its own Esc first.
      if (e.key === "Escape" && !document.querySelector('[aria-labelledby="find-leads-title"]')) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Drawn at the top of the page: a scaled / transformed ancestor would make `fixed` relative to itself.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!open || !mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="ap-fade absolute inset-0 bg-ink/25" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width: `min(${width}px, 100vw)` }}
        className="ap-slide-in absolute right-0 top-0 bottom-0 flex flex-col border-l border-rule bg-surface shadow-2xl"
      >
        <header className="flex flex-none items-center justify-between border-b border-rule px-5 py-4">
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-ink-subtle hover:bg-surface-alt hover:text-ink">
            <X className="h-[18px] w-[18px]" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </aside>
    </div>,
    document.body,
  );
}
