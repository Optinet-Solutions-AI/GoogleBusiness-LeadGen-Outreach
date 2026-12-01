"use client";

/**
 * running/RunningPanel.tsx — "Running now" at the top of the sidebar, on every page (1 Dec 2026, operator: "use the
 * side as progress, like Explee"): each batch / Autopilot mission at work with its steps, live line and clock; ones
 * waiting for you (paused, plan ready); ones that just finished, for 10 minutes.
 *
 * Inputs:  the items from useRunning (lib/running/running.ts decides what shows); folded + onFold (remembered by SideNav)
 * Outputs: a small card with a link per item; nothing at all when nothing is running
 * Used by: components/SideNav.tsx
 *
 * Dumb.
 */
import Link from "next/link";
import { Check, ChevronDown, CircleAlert, Hand, Loader2, Pause } from "lucide-react";
import { ProgressSteps } from "@/components/ProgressSteps";
import type { RunningItem, RunningState } from "@/lib/running/running";

const SHOWN = 3;

const CHIP: Record<RunningState, string> = {
  working: "border-action/30 bg-action/10 text-action",
  paused: "border-warning/30 bg-warning-soft text-warning",
  ready: "border-action/30 bg-action-soft text-action",
  done: "border-positive/30 bg-positive-soft text-positive",
  stopped: "border-urgent/30 bg-urgent-soft text-urgent",
};

const NEXT: Partial<Record<RunningState, string>> = {
  paused: "Paused: open it to resume",
  ready: "Plan ready: open it to approve",
  done: "Finished: see the leads",
  stopped: "Stopped before it finished: open it",
};

function StateIcon({ state }: { state: RunningState }) {
  const cls = "h-3.5 w-3.5 flex-none";
  if (state === "working") return <Loader2 className={`${cls} animate-spin text-action`} aria-hidden />;
  if (state === "paused") return <Pause className={`${cls} text-warning`} strokeWidth={2.5} aria-hidden />;
  if (state === "ready") return <Hand className={`${cls} text-action`} strokeWidth={2} aria-hidden />;
  if (state === "done") return <Check className={`${cls} text-positive`} strokeWidth={2.5} aria-hidden />;
  return <CircleAlert className={`${cls} text-urgent`} strokeWidth={2} aria-hidden />;
}

function Item({ item }: { item: RunningItem }) {
  return (
    <li className="space-y-1.5">
      <Link href={item.href} className="group block rounded px-1 -mx-1 hover:bg-surface-alt">
        <div className="flex items-start gap-1.5">
          <span className="mt-0.5">
            <StateIcon state={item.state} />
          </span>
          <span className="min-w-0 flex-1 text-[12.5px] font-semibold leading-snug text-ink group-hover:underline">{item.title}</span>
        </div>
        <span className={`ml-5 mt-1 inline-block rounded-full border px-1.5 py-px text-[10.5px] font-semibold ${CHIP[item.state]}`}>
          {item.kind === "mission" ? `Autopilot · ${item.label}` : item.label}
        </span>
      </Link>
      {item.state === "working" || item.state === "paused" ? (
        item.progress ? (
          <div className="ml-1">
            <ProgressSteps progress={item.progress} since={item.since} clock={item.state === "working"} compact />
          </div>
        ) : (
          <p className="ml-5 text-[11.5px] text-ink-muted">{item.state === "working" ? "Working…" : NEXT.paused}</p>
        )
      ) : (
        <p className="ml-5 text-[11.5px] text-ink-muted">{NEXT[item.state]}</p>
      )}
    </li>
  );
}

export function RunningPanel({ items, folded, onFold }: { items: RunningItem[]; folded: boolean; onFold: (folded: boolean) => void }) {
  if (!items.length) return null;
  const working = items.filter((i) => i.state === "working").length;
  const waiting = items.some((i) => i.state === "paused" || i.state === "ready");
  const heading = working > 0 ? "Running now" : waiting ? "Waiting for you" : "Just finished";
  const more = items.length - SHOWN;
  return (
    <section aria-label="Running now" className="rounded-lg border border-action/30 bg-surface px-3 py-2.5">
      <button
        type="button"
        onClick={() => onFold(!folded)}
        aria-expanded={!folded}
        className="flex w-full items-center gap-2 text-left"
      >
        {working > 0 ? <Loader2 className="h-3.5 w-3.5 animate-spin text-action" aria-hidden /> : <Check className="h-3.5 w-3.5 text-positive" strokeWidth={2.5} aria-hidden />}
        <span className="flex-1 text-[12px] font-semibold text-ink">{heading}</span>
        <span className="rounded-full bg-surface-alt px-1.5 text-[10.5px] font-bold text-ink-muted mono-num">{items.length}</span>
        <ChevronDown className={`h-3.5 w-3.5 text-ink-subtle transition-transform ${folded ? "-rotate-90" : ""}`} aria-hidden />
      </button>
      {!folded && (
        <>
          <ul className="mt-2.5 space-y-3 border-t border-rule pt-2.5">
            {items.slice(0, SHOWN).map((i) => (
              <Item key={i.key} item={i} />
            ))}
          </ul>
          {more > 0 && (
            <Link href="/batches" className="mt-2.5 block text-[11.5px] font-semibold text-action hover:underline">
              {more} more on Lead Finder
            </Link>
          )}
        </>
      )}
    </section>
  );
}
