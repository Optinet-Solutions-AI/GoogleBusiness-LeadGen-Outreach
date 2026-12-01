"use client";

/**
 * SettingsMenu.tsx — the gear at the bottom of the sidebar opens a small menu: User manual, API docs, Support, Take
 * the tour (1 Dec 2026, operator: the Resources list "is taking space in the sidebar").
 *
 * Inputs:  none (the links are fixed); startTour from the tour store
 * Outputs: a menu that opens upward from the gear; closes on a pick, a click elsewhere, Esc or a page change
 * Used by: components/SideNav.tsx
 *
 * Dumb.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, Code2, Compass, HelpCircle, Settings } from "lucide-react";
import { cx } from "@/lib/cx";
import { startTour } from "@/components/onboarding/tour-store";

const ITEM = "flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-[13px] font-medium text-ink-muted hover:bg-surface-alt hover:text-ink";
const ICON = "h-[15px] w-[15px] text-ink-subtle";

export function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        data-tour="resources"
        aria-label="Settings and help"
        title="Settings and help"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cx("p-1.5 rounded transition-colors", open ? "bg-surface-alt text-ink" : "text-ink-subtle hover:text-ink hover:bg-surface-alt")}
      >
        <Settings className="h-4 w-4" strokeWidth={1.75} />
      </button>
      {open && (
        <div role="menu" className="ap-pop absolute bottom-10 right-0 z-40 w-[200px] rounded-lg border border-rule bg-surface p-1 shadow-xl">
          <Link role="menuitem" href="/manual" className={ITEM}>
            <BookOpen className={ICON} strokeWidth={1.75} /> User manual
          </Link>
          <a role="menuitem" href="/api-docs" className={ITEM}>
            <Code2 className={ICON} strokeWidth={1.75} /> API docs
          </a>
          <a role="menuitem" href="mailto:john@optinetsolutions.com?subject=LeadGen%20Ops%20support" target="_blank" rel="noreferrer" className={ITEM}>
            <HelpCircle className={ICON} strokeWidth={1.75} /> Support
          </a>
          <button
            role="menuitem"
            type="button"
            className={ITEM}
            onClick={() => {
              setOpen(false);
              startTour();
            }}
          >
            <Compass className={ICON} strokeWidth={1.75} /> Take the tour
          </button>
        </div>
      )}
    </div>
  );
}
