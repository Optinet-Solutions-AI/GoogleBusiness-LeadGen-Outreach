/**
 * ui/InfoTip.tsx — a small (i) button whose text opens on hover, focus or a click (30 Nov 2026).
 *
 * Inputs:  `text` (plain) or children (links / buttons allowed), `label` for screen readers, `side` (where it opens)
 * Outputs: the (i) and its popover; nothing else
 * Used by: components/TestModeChip.tsx, components/brain/* (explanations that used to sit on the page)
 */
"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Info } from "lucide-react";
import { cx } from "@/lib/cx";

export function InfoTip({
  text,
  children,
  label = "More information",
  side = "left",
  className,
}: {
  text?: string;
  children?: ReactNode;
  label?: string;
  side?: "left" | "right";
  className?: string;
}) {
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const open = pinned || hover;

  useEffect(() => {
    if (!pinned) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setPinned(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [pinned]);

  return (
    <span ref={ref} className={cx("relative inline-flex", className)} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={() => setPinned((p) => !p)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-ink-muted hover:text-action focus:outline-none focus-visible:ring-2 focus-visible:ring-action/30"
      >
        <Info className="h-4 w-4" strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={cx(
            "ap-pop absolute top-full z-50 w-72 rounded-lg border border-rule bg-white p-3 text-left text-[12px] font-normal normal-case leading-relaxed tracking-normal text-ink shadow-lg",
            // pt keeps the pointer inside the hover area between the button and the box.
            "mt-1",
            side === "left" ? "left-0" : "right-0",
          )}
        >
          {children ?? text}
        </span>
      )}
    </span>
  );
}
