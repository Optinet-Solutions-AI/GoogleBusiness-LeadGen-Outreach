"use client";

/**
 * running/RunningShell.tsx — the left side is for progress only (1 Dec 2026, operator: "put the sidebar navigation to
 * top nav so the progress can take the sidebar"). While a search or an Autopilot mission works, waits for you or just
 * finished, "Running now" sits on the left; otherwise the page uses the full width.
 *
 * Inputs:  what's running (useRunning → GET /api/running); the page (children)
 * Outputs: the page, with the Running now column beside it on computers when there is something to show
 * Used by: app/(dashboard)/layout.tsx
 */
import { useCallback, useEffect, useState } from "react";
import { cx } from "@/lib/cx";
import { RunningPanel } from "./RunningPanel";
import { useRunning } from "./useRunning";

// This browser's choice for the card (folded or not). Storage can be missing or blocked: then nothing is remembered.
const FOLD_KEY = "nav:running-folded";

export function RunningShell({ children }: { children: React.ReactNode }) {
  const { items } = useRunning();
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    try {
      setFolded(window.localStorage.getItem(FOLD_KEY) === "true");
    } catch {
      /* not remembered: fine */
    }
  }, []);
  const fold = useCallback((f: boolean) => {
    setFolded(f);
    try {
      window.localStorage.setItem(FOLD_KEY, String(f));
    } catch {
      /* not remembered: fine */
    }
  }, []);

  const show = items.length > 0;
  return (
    <>
      {show && (
        <aside aria-label="Running now" className="ap-fade fixed left-0 top-14 bottom-0 hidden w-64 overflow-y-auto border-r border-rule bg-surface p-3 md:block">
          <RunningPanel items={items} folded={folded} onFold={fold} />
        </aside>
      )}
      <div className={cx("min-w-0 transition-[margin]", show && "md:ml-64")}>{children}</div>
    </>
  );
}
