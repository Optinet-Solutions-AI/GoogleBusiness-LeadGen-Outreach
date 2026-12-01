"use client";

/**
 * running/RunningShell.tsx — the left side is for progress only (1 Dec 2026, operator: "put the sidebar navigation to
 * top nav so the progress can take the sidebar"). While a search or an Autopilot mission works, waits for you or just
 * finished, "Running now" sits on the left; otherwise the page uses the full width. The side can be minimized to a thin
 * strip and opened again (operator, 1 Dec 2026: "add minimize on the sidebar so it can be expanded and collapsed").
 *
 * Inputs:  what's running (useRunning → GET /api/running); the page (children)
 * Outputs: the page, with the Running now column (open, or a thin strip) beside it on computers when there is something
 *          to show; this browser remembers open / minimized
 * Used by: app/(dashboard)/layout.tsx
 */
import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { cx } from "@/lib/cx";
import { RunningPanel } from "./RunningPanel";
import { useRunning } from "./useRunning";

// This browser's choice (minimized or not). Storage can be missing or blocked: then nothing is remembered.
const MIN_KEY = "nav:running-minimized";

export function RunningShell({ children }: { children: React.ReactNode }) {
  const { items } = useRunning();
  const [minimized, setMinimized] = useState(false);
  useEffect(() => {
    try {
      setMinimized(window.localStorage.getItem(MIN_KEY) === "true");
    } catch {
      /* not remembered: fine */
    }
  }, []);
  const minimize = useCallback((m: boolean) => {
    setMinimized(m);
    try {
      window.localStorage.setItem(MIN_KEY, String(m));
    } catch {
      /* not remembered: fine */
    }
  }, []);

  const show = items.length > 0;
  const working = items.filter((i) => i.state === "working").length;
  return (
    <>
      {show && (
        <aside
          aria-label="Running now"
          className={cx(
            "ap-fade fixed left-0 top-14 bottom-0 hidden overflow-y-auto border-r border-rule bg-surface transition-[width] duration-200 md:block",
            minimized ? "w-12 px-1.5 py-3" : "w-64 p-3",
          )}
        >
          {minimized ? (
            <button
              type="button"
              onClick={() => minimize(false)}
              title="Show what's running"
              aria-label="Show what's running"
              className="flex w-full flex-col items-center gap-2 rounded-md py-2 text-ink-muted hover:bg-surface-alt hover:text-ink"
            >
              <PanelLeftOpen className="h-4 w-4" strokeWidth={2} aria-hidden />
              {working > 0 ? (
                <Loader2 className="h-4 w-4 animate-spin text-action" aria-hidden />
              ) : (
                <Check className="h-4 w-4 text-positive" strokeWidth={2.5} aria-hidden />
              )}
              <span className="rounded-full bg-surface-alt px-1.5 text-[10.5px] font-bold text-ink-muted mono-num">{items.length}</span>
            </button>
          ) : (
            <RunningPanel
              items={items}
              minimizeButton={
                <button
                  type="button"
                  onClick={() => minimize(true)}
                  title="Minimize"
                  aria-label="Minimize"
                  className="-mr-1 flex h-6 w-6 flex-none items-center justify-center rounded text-ink-subtle hover:bg-surface-alt hover:text-ink"
                >
                  <PanelLeftClose className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                </button>
              }
            />
          )}
        </aside>
      )}
      <div className={cx("min-w-0 transition-[margin] duration-200", show && (minimized ? "md:ml-12" : "md:ml-64"))}>{children}</div>
    </>
  );
}
