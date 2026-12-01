"use client";

/**
 * SideNav.tsx — fixed 224px left rail.
 *
 * Inputs:  NAV_GROUPS (from lib/nav) + current route (usePathname); what's running (useRunning → GET /api/running);
 *          the guided tour's state; `testMode` = the Test mode switch (server-read, passed in by the layout)
 * Outputs: white sidebar, 1px right rule. On top, "Running now" (components/running/RunningPanel) while a batch /
 *          Autopilot mission works, waits for you or just finished. Nav is split into labelled SECTIONS (Overview /
 *          Pipeline / Clients / Outreach), ONE open at a time (1 Dec 2026, operator): the section of the page you're
 *          on opens, opening another closes it, clicking the open one closes it (lib/running/running.ts foldedGroups).
 *          Active item: black left-edge bar + surface-alt fill + black text. At the bottom: the Test mode switch,
 *          Resources, the user block.
 * Used by: (dashboard)/layout.tsx
 *
 * High-contrast monochrome: the only "accent" is ink (black) on the active item.
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings, HelpCircle, BookOpen, Code2, Compass, ChevronDown } from "lucide-react";
import { NAV_GROUPS } from "@/lib/nav";
import { foldedGroups, type GroupPick } from "@/lib/running/running";
import { startTour, subscribe as subscribeTour, getState as getTourState } from "@/components/onboarding/tour-store";
import { InboxUnreadBadge } from "@/components/inbox/InboxUnreadBadge";
import { RunningPanel } from "@/components/running/RunningPanel";
import { useRunning } from "@/components/running/useRunning";

// This browser's choice for the Running now card (folded or not). Storage can be missing or blocked: then nothing is
// remembered and the sidebar still works.
const RUNNING_FOLD_KEY = "nav:running-folded";

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* not remembered: fine */
  }
}

const GROUP_HREFS = NAV_GROUPS.map((g) => ({ label: g.label, hrefs: g.items.map((i) => i.href) }));

// Nav hrefs the guided tour spotlights, mapped to their data-tour key.
const TOUR_TARGETS: Record<string, string> = {
  "/batches": "nav-batches",
  "/leads": "nav-leads",
  "/campaigns": "nav-campaigns",
};

// In-app page (App Router) — rendered with <Link>, gets the active highlight.
const RESOURCE_PAGES = [{ href: "/manual", label: "User manual", icon: BookOpen }];

// Anchors — /api-docs is a full-page Route Handler (same origin, hard load);
// Support is an external mailto. Both rendered with a plain <a>.
const RESOURCE_ANCHORS = [
  { href: "/api-docs", label: "API docs", icon: Code2, external: false },
  {
    href: "mailto:john@optinetsolutions.com?subject=LeadGen%20Ops%20support",
    label: "Support",
    icon: HelpCircle,
    external: true,
  },
];

export function SideNav({ testMode }: { testMode?: React.ReactNode }) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname?.startsWith(href);

  const { items: running } = useRunning();
  const touring = useSyncExternalStore(subscribeTour, getTourState, getTourState).active;
  // Read after the first paint (never on the server), so the page and the browser start the same.
  const [runningFolded, setRunningFolded] = useState(false);
  useEffect(() => {
    setRunningFolded(readJson<boolean>(RUNNING_FOLD_KEY, false));
  }, []);

  // One section open at a time: the page's own, or the one picked on this page.
  const [pick, setPick] = useState<GroupPick | null>(null);
  const folded = foldedGroups(GROUP_HREFS, pathname, pick, { touring });
  const toggle = useCallback(
    (label: string, nowFolded: boolean) => setPick({ open: nowFolded ? label : null, path: pathname ?? "" }),
    [pathname],
  );
  const foldRunning = useCallback((f: boolean) => {
    setRunningFolded(f);
    writeJson(RUNNING_FOLD_KEY, f);
  }, []);

  return (
    <aside className="fixed left-0 top-14 bottom-0 w-56 bg-surface border-r border-rule hidden md:flex flex-col">
      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-1.5">
        <div className="mb-3 empty:hidden">
          <RunningPanel items={running} folded={runningFolded} onFold={foldRunning} />
        </div>
        {NAV_GROUPS.map((group) => {
          const shut = folded[group.label];
          const listId = `nav-group-${group.label.toLowerCase()}`;
          return (
          <div key={group.label}>
            <button
              type="button"
              onClick={() => toggle(group.label, shut)}
              aria-expanded={!shut}
              aria-controls={listId}
              className={`flex w-full items-center gap-1.5 rounded px-3 py-1.5 text-left hover:bg-surface-alt hover:text-ink ${shut ? "text-ink-subtle" : "text-ink"}`}
            >
              <span className="eyebrow flex-1 text-inherit">{group.label}</span>
              {shut && group.items.some((i) => i.href === "/inbox") && <InboxUnreadBadge />}
              <ChevronDown
                className={`h-3.5 w-3.5 flex-none transition-transform ${shut ? "-rotate-90" : ""}`}
                strokeWidth={2}
                aria-hidden
              />
            </button>
            {!shut && (
            <div id={listId} className="ap-rise mt-1 mb-3 space-y-0.5">
              {group.items.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    data-tour={TOUR_TARGETS[href]}
                    aria-current={active ? "page" : undefined}
                    className={[
                      "group relative flex items-center gap-3 px-3 py-2 rounded transition-colors",
                      active
                        ? "bg-surface-alt text-ink font-semibold"
                        : "text-ink-muted hover:bg-surface-alt hover:text-ink font-medium",
                    ].join(" ")}
                  >
                    {active && (
                      <span
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-ink"
                        aria-hidden
                      />
                    )}
                    <Icon
                      className={`h-[15px] w-[15px] ${active ? "text-ink" : "text-ink-subtle group-hover:text-ink"}`}
                      strokeWidth={1.75}
                    />
                    <span className="text-[13px]">{label}</span>
                    {href === "/inbox" && <InboxUnreadBadge />}
                  </Link>
                );
              })}
            </div>
            )}
          </div>
          );
        })}
      </nav>

      {/* Test mode switch (moved here from the top of every page, 1 Dec 2026) */}
      {testMode && <div className="border-t border-rule px-3 py-2.5">{testMode}</div>}

      {/* Resources — in-app guides + external links */}
      <div data-tour="resources" className="border-t border-rule px-3 py-2.5">
        {RESOURCE_PAGES.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={[
                "group flex items-center gap-3 px-3 py-1.5 transition-colors rounded",
                active
                  ? "bg-surface-alt text-ink font-semibold"
                  : "text-ink-muted hover:text-ink hover:bg-surface-alt font-medium",
              ].join(" ")}
            >
              <Icon
                className={`h-[15px] w-[15px] ${active ? "text-ink" : "text-ink-subtle group-hover:text-ink"}`}
                strokeWidth={1.75}
              />
              <span className="text-[13px]">{label}</span>
            </Link>
          );
        })}
        {RESOURCE_ANCHORS.map(({ href, label, icon: Icon, external }) => (
          <a
            key={href}
            href={href}
            {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
            className="group flex items-center gap-3 px-3 py-1.5 text-ink-muted hover:text-ink hover:bg-surface-alt transition-colors rounded"
          >
            <Icon className="h-[15px] w-[15px] text-ink-subtle group-hover:text-ink" strokeWidth={1.75} />
            <span className="text-[13px] font-medium">{label}</span>
          </a>
        ))}
        <button
          type="button"
          onClick={startTour}
          className="group w-full flex items-center gap-3 px-3 py-1.5 text-ink-muted hover:text-ink hover:bg-surface-alt transition-colors rounded"
        >
          <Compass className="h-[15px] w-[15px] text-ink-subtle group-hover:text-ink" strokeWidth={1.75} />
          <span className="text-[13px] font-medium">Take the tour</span>
        </button>
      </div>

      {/* User / workspace */}
      <div className="border-t border-rule px-3 py-3 flex items-center gap-2.5">
        <span className="h-8 w-8 flex-shrink-0 rounded bg-ink text-canvas flex items-center justify-center font-display font-semibold text-[13px] leading-none">
          J
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-ink truncate leading-tight">John</p>
          <p className="text-[11px] text-ink-subtle truncate leading-tight">RateUp</p>
        </div>
        <button
          type="button"
          aria-label="Settings"
          className="p-1.5 rounded text-ink-subtle hover:text-ink hover:bg-surface-alt transition-colors"
        >
          <Settings className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    </aside>
  );
}
