/**
 * ui/ConfirmModal.tsx — a small "are you sure" window: title, one paragraph, Proceed / Cancel (30 Nov 2026).
 *
 * Inputs:  open, title, body and / or children (a summary), the confirm button's word, busy (the action is running),
 *          tone ("warning" for a risky one)
 * Outputs: onConfirm / onCancel (Esc and a click outside cancel, unless busy)
 * Used by: components/TestModeChip.tsx, components/brain/JobView.tsx
 */
"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";

export function ConfirmModal({
  open,
  title,
  body,
  children,
  confirm = "Proceed",
  cancel = "Cancel",
  busy = false,
  tone = "normal",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body?: string;
  /** More than one paragraph (a summary list). */
  children?: ReactNode;
  confirm?: string;
  cancel?: string;
  busy?: boolean;
  tone?: "normal" | "warning";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, busy, onCancel]);

  // Drawn at the top of the page, not inside whatever opened it: inside a small menu (the gear menu's Test mode
  // switch, 1 Dec 2026) it was squeezed into the menu's box. `data-confirm-modal` lets that menu tell a click in this
  // window from a click elsewhere.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!open || !mounted) return null;
  return createPortal(
    <div data-confirm-modal className="ap-fade fixed inset-0 z-[70] flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]" onClick={() => !busy && onCancel()}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="ap-rise w-full max-w-[420px] rounded-xl border border-rule bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
        {body && <p className="mt-2 text-[13px] leading-relaxed text-ink">{body}</p>}
        {children}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            {cancel}
          </Button>
          <Button variant={tone === "warning" ? "danger" : "primary"} onClick={onConfirm} loading={busy} disabled={busy}>
            {confirm}
          </Button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
