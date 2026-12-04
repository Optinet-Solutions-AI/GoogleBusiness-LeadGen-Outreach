"use client";

/**
 * batches/BatchesToolbar.tsx — the Batches page's quiet toolbar (1 Dec 2026, operator: "too many text, buttons… I want
 * a minimal design"): icons that open into search, filters and sort; Daily batches and the missions that stopped
 * before finding anyone open in a side panel.
 *
 * Inputs:  the URL's current filters / search / sort (from the page), the stopped missions (already read)
 * Outputs: URL changes (the page re-reads on the server); the side panels
 * Used by: app/(dashboard)/batches/page.tsx
 *
 * Dumb: filtering, sorting and the lists themselves are done by the page on the server.
 */
import type { OutreachStop } from "@/lib/outreach-stop-rules";
import { EmergencyStop } from "@/components/EmergencyStop";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, CalendarClock, Check, CircleAlert, Search, SlidersHorizontal, X } from "lucide-react";
import { cx } from "@/lib/cx";
import { buildFilterUrl } from "@/lib/url-params";
import { FilterSelect } from "@/components/ui/FilterSelect";
import { SearchInput } from "@/components/ui/SearchInput";
import { SidePanel } from "@/components/ui/SidePanel";
import { DailyBatches } from "@/components/batches/DailyBatches";

type Option = { value: string; label: string };

export interface StoppedMission {
  id: string;
  command: string;
  stage: string;
  date: string;
  notice: string | null;
}

const SORTS: { label: string; sort?: string; dir?: "asc" | "desc" }[] = [
  { label: "Newest first" },
  { label: "Oldest first", sort: "created", dir: "asc" },
  { label: "Most leads found", sort: "scraped_qualified", dir: "desc" },
  { label: "Highest cost", sort: "est_cost", dir: "desc" },
  { label: "Niche A–Z", sort: "niche_city", dir: "asc" },
  { label: "Status", sort: "status", dir: "asc" },
];

/** A small popover under an icon; closes on a click elsewhere or Esc. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      // The filter menus open their own lists in a portal-less popover inside `ref`; outside = close.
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
  return { open, setOpen, ref };
}

function IconButton({
  label,
  active,
  count,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  count?: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-expanded={active}
      className={cx(
        "relative flex h-8 w-8 items-center justify-center rounded-md border transition-colors",
        active ? "border-action/40 bg-action/10 text-action" : "border-rule bg-surface text-ink-muted hover:border-rule-strong hover:text-ink",
      )}
    >
      {children}
      {!!count && (
        <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-action px-1 text-[9.5px] font-bold leading-none text-white">
          {count}
        </span>
      )}
    </button>
  );
}

export function BatchesToolbar({
  current,
  status,
  scraper,
  mode,
  q,
  sortKey,
  sortDir,
  statusOptions,
  scraperOptions,
  modeOptions,
  stopped,
  stop,
  outreachIdle,
  outreachSummary,
}: {
  current: Record<string, string | undefined>;
  status: string;
  scraper: string;
  mode: string;
  q: string;
  sortKey: string | null;
  sortDir: "asc" | "desc" | null;
  statusOptions: Option[];
  scraperOptions: Option[];
  modeOptions: Option[];
  stopped: StoppedMission[];
  /** The emergency stop and whether anything is set to go out (lib/outreach-activity.ts). */
  stop: OutreachStop;
  outreachIdle: boolean;
  outreachSummary: string;
}) {
  const [searching, setSearching] = useState(!!q);
  const filters = usePopover();
  const sorts = usePopover();
  const [panel, setPanel] = useState<null | "daily" | "stopped">(null);
  const activeFilters = [status, scraper, mode].filter(Boolean).length;
  const sortNow = SORTS.find((s) => (s.sort ?? null) === sortKey && (s.dir ?? null) === (sortKey ? sortDir : null)) ?? (sortKey ? null : SORTS[0]);
  const clearFilters = buildFilterUrl("/batches", current, { status: undefined, scraper: undefined, mode: undefined });

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {searching ? (
        <div className="ap-pop flex items-center gap-1">
          <SearchInput value={q} basePath="/batches" current={current} placeholder="Search niche or city…" autoFocus onBlurEmpty={() => setSearching(false)} />
        </div>
      ) : (
        <IconButton label="Search niche or city" active={!!q} onClick={() => setSearching(true)}>
          <Search className="h-4 w-4" strokeWidth={2} />
        </IconButton>
      )}

      <div ref={filters.ref} className="relative">
        <IconButton label="Filter" active={filters.open} count={activeFilters} onClick={() => filters.setOpen((v) => !v)}>
          <SlidersHorizontal className="h-4 w-4" strokeWidth={2} />
        </IconButton>
        {filters.open && (
          <div className="ap-pop absolute right-0 top-10 z-30 w-[260px] space-y-2.5 rounded-lg border border-rule bg-surface p-3 shadow-xl">
            <div className="flex flex-col gap-2 [&_button]:w-full">
              <FilterSelect label="Status" param="status" value={status} options={statusOptions} basePath="/batches" current={current} />
              <FilterSelect label="Scraper" param="scraper" value={scraper} options={scraperOptions} basePath="/batches" current={current} />
              <FilterSelect label="Mode" param="mode" value={mode} options={modeOptions} basePath="/batches" current={current} />
            </div>
            {activeFilters > 0 && (
              <Link href={clearFilters} className="flex items-center gap-1 text-[12px] font-semibold text-action hover:underline" onClick={() => filters.setOpen(false)}>
                <X className="h-3.5 w-3.5" /> Clear filters
              </Link>
            )}
          </div>
        )}
      </div>

      <div ref={sorts.ref} className="relative">
        <IconButton label={`Sort: ${sortNow?.label ?? "by a column"}`} active={sorts.open || !!sortKey} onClick={() => sorts.setOpen((v) => !v)}>
          <ArrowUpDown className="h-4 w-4" strokeWidth={2} />
        </IconButton>
        {sorts.open && (
          <ul className="ap-pop absolute right-0 top-10 z-30 w-[200px] rounded-lg border border-rule bg-surface py-1 shadow-xl" role="menu">
            {SORTS.map((s) => {
              const on = s === sortNow;
              return (
                <li key={s.label} role="none">
                  <Link
                    role="menuitem"
                    href={buildFilterUrl("/batches", current, { sort: s.sort, dir: s.dir, page: undefined })}
                    onClick={() => sorts.setOpen(false)}
                    className={cx("flex items-center justify-between px-3 py-1.5 text-[12.5px] hover:bg-surface-alt", on ? "font-semibold text-ink" : "text-ink-muted")}
                  >
                    {s.label}
                    {on && <Check className="h-3.5 w-3.5 text-action" strokeWidth={2.5} />}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <span className="mx-1 h-5 w-px bg-rule" aria-hidden />

      <EmergencyStop stop={stop} variant="icon" idle={outreachIdle} activity={outreachSummary} />

      <IconButton label="Daily searches" active={panel === "daily"} onClick={() => setPanel("daily")}>
        <CalendarClock className="h-4 w-4" strokeWidth={2} />
      </IconButton>
      {stopped.length > 0 && (
        <IconButton label="Missions that stopped before finding anyone" active={panel === "stopped"} count={stopped.length} onClick={() => setPanel("stopped")}>
          <CircleAlert className="h-4 w-4" strokeWidth={2} />
        </IconButton>
      )}

      <SidePanel open={panel === "daily"} title="Daily searches" onClose={() => setPanel(null)}>
        <DailyBatches bare />
      </SidePanel>
      <SidePanel open={panel === "stopped"} title="Missions that stopped before finding anyone" onClose={() => setPanel(null)}>
        <ul className="divide-y divide-rule">
          {stopped.map((m) => (
            <li key={m.id} className="py-2.5 text-[12.5px]">
              <span className="font-semibold text-ink">{m.command}</span>
              <span className="block text-ink-muted">
                {m.stage} · {m.date}
              </span>
              {m.notice && <span className="block text-ink-muted">{m.notice}</span>}
            </li>
          ))}
        </ul>
      </SidePanel>
    </div>
  );
}
