"use client";

/**
 * SettingsMenu.tsx — the gear in the top bar (beside the bell since 1 Dec 2026) opens a small menu: the Test mode switch, Test list, User
 * manual, API docs, Support, Take the tour (1 Dec 2026, operator: "put the test mode toggle and test list in settings").
 *
 * Inputs:  `testMode` = the Test mode switch (server-read, from the layout); startTour from the tour store
 * Outputs: a menu that opens below the gear; closes on a pick, a click elsewhere, Esc or a page change
 * Used by: components/TopBar.tsx
 *
 * Dumb.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, Code2, Compass, FlaskConical, HelpCircle, Settings } from "lucide-react";
import { cx } from "@/lib/cx";
import { startTour } from "@/components/onboarding/tour-store";

const ITEM = "flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-[13px] font-medium text-ink-muted hover:bg-surface-alt hover:text-ink";
const ICON = "h-[15px] w-[15px] text-ink-subtle";

export function SettingsMenu({ testMode }: { testMode?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      // A click in the Test mode switch's confirm window (drawn at the top of the page) is not a click elsewhere.
      if ((e.target as Element | null)?.closest?.("[data-confirm-modal]")) return;
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    // Esc belongs to that window first while it is open.
    const confirmOpen = () => !!document.querySelector("[data-confirm-modal]");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !confirmOpen() && setOpen(false);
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
        <div role="menu" className="ap-pop absolute right-0 top-10 z-50 w-[240px] rounded-lg border border-rule bg-surface p-1 shadow-xl">
          {/* Test mode: the switch (it asks before either direction) and the list QA sends to. */}
          {testMode && <div className="p-1.5">{testMode}</div>}
          <Link role="menuitem" href="/test-list" className={ITEM}>
            <FlaskConical className={ICON} strokeWidth={1.75} /> Test list
          </Link>
          <div className="my-1 border-t border-rule" />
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
