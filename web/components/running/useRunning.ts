"use client";

/**
 * running/useRunning.ts — keeps the sidebar's "Running now" list fresh.
 *
 * Inputs:  GET /api/running; the "rateup:running" window event (pokeRunning, fired when a batch / mission starts)
 * Outputs: { items, loaded } — polled every 4 s while something works, every 20 s otherwise, not while the tab is
 *          hidden; at once on focus and on a poke
 * Used by: components/SideNav.tsx
 */
import { useEffect, useRef, useState } from "react";
import { fetchJson } from "@/lib/fetch-json";
import type { RunningItem } from "@/lib/running/running";

export const RUNNING_EVENT = "rateup:running";

/** Tell the sidebar something just started (it checks at once instead of waiting for its next look). */
export function pokeRunning(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(RUNNING_EVENT));
}

const FAST_MS = 4_000;
const SLOW_MS = 20_000;

export function useRunning(): { items: RunningItem[]; loaded: boolean } {
  const [items, setItems] = useState<RunningItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    let busy = false;

    const schedule = (list: RunningItem[]) => {
      if (timer.current) clearTimeout(timer.current);
      const working = list.some((i) => i.state === "working");
      timer.current = setTimeout(load, working ? FAST_MS : SLOW_MS);
    };

    async function load() {
      if (!alive) return;
      if (typeof document !== "undefined" && document.hidden) return schedule([]);
      if (busy) return;
      busy = true;
      const res = await fetchJson<{ items: RunningItem[] }>("/api/running");
      busy = false;
      if (!alive) return;
      const next = res.success ? res.data.items : [];
      if (res.success) setItems(next);
      setLoaded(true);
      schedule(res.success ? next : []);
    }

    const now = () => void load();
    void load();
    window.addEventListener("focus", now);
    window.addEventListener(RUNNING_EVENT, now);
    document.addEventListener("visibilitychange", now);
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
      window.removeEventListener("focus", now);
      window.removeEventListener(RUNNING_EVENT, now);
      document.removeEventListener("visibilitychange", now);
    };
  }, []);

  return { items, loaded };
}
