"use client";

/**
 * NotificationsBell.tsx — the bell in the top bar: a count of what's new and a list (1 Dec 2026, operator: "we have a
 * notification icon like Facebook").
 *
 * Inputs:  GET /api/notifications (every minute, and when the tab gets focus); this browser's "last looked" time and
 *          the set-up reminders it has seen (localStorage: missing or blocked = everything counts as new, still works)
 * Outputs: the bell with a red count; a dropdown list (who said yes, stops, watchdog findings, paused mailboxes),
 *          each opening where you act
 * Used by: components/TopBar.tsx
 *
 * Dumb: lib/notifications/notifications.ts decides what is listed and what counts as new.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, CircleAlert, Info, OctagonX, PartyPopper, Wrench } from "lucide-react";
import { cx } from "@/lib/cx";
import { fetchJson } from "@/lib/fetch-json";
import { ago } from "@/lib/outreach-stop-rules";
import { unreadCount, type Notice, type NoticeTone } from "@/lib/notifications/notifications";

const SEEN_AT = "notif:seen-at";
const SEEN_PINNED = "notif:seen-pinned";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* not remembered: fine */
  }
}

const TONE: Record<NoticeTone, string> = {
  good: "bg-positive-soft text-positive",
  urgent: "bg-urgent-soft text-urgent",
  warn: "bg-warning-soft text-warning",
  info: "bg-surface-alt text-ink-muted",
};

function ToneIcon({ n }: { n: Notice }) {
  const cls = "h-3.5 w-3.5";
  if (n.at === null) return <Wrench className={cls} strokeWidth={2} aria-hidden />;
  if (n.tone === "good") return <PartyPopper className={cls} strokeWidth={2} aria-hidden />;
  if (n.tone === "urgent") return <OctagonX className={cls} strokeWidth={2} aria-hidden />;
  if (n.tone === "warn") return <CircleAlert className={cls} strokeWidth={2} aria-hidden />;
  return <Info className={cls} strokeWidth={2} aria-hidden />;
}

export function NotificationsBell() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [seenPinned, setSeenPinned] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  const load = useCallback(async () => {
    if (typeof document !== "undefined" && document.hidden) return;
    const r = await fetchJson<{ notices: Notice[] }>("/api/notifications");
    if (r.success) setNotices(r.data.notices);
  }, []);

  useEffect(() => {
    setSeenAt(read<string | null>(SEEN_AT, null));
    setSeenPinned(read<string[]>(SEEN_PINNED, []));
    setReady(true);
    void load();
    const id = setInterval(() => void load(), 60_000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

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

  // What was new when the list was opened stays marked until it is closed.
  const [wasNew, setWasNew] = useState<{ at: string | null; pinned: string[] }>({ at: null, pinned: [] });
  function toggle() {
    if (open) return setOpen(false);
    setWasNew({ at: seenAt, pinned: seenPinned });
    const now = new Date().toISOString();
    const pinned = notices.filter((n) => n.at === null).map((n) => n.id);
    setSeenAt(now);
    setSeenPinned(pinned);
    write(SEEN_AT, now);
    write(SEEN_PINNED, pinned);
    setOpen(true);
    void load();
  }

  const count = ready ? unreadCount(notices, seenAt, seenPinned) : 0;
  const isNew = (n: Notice) => (n.at === null ? !wasNew.pinned.includes(n.id) : Date.parse(n.at) > (wasNew.at ? Date.parse(wasNew.at) : 0));
  const now = new Date();

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={count ? `Notifications, ${count} new` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cx("relative p-1.5 rounded transition-colors", open ? "bg-surface-alt text-ink" : "text-ink-muted hover:text-ink hover:bg-surface-alt")}
      >
        <Bell className="h-4 w-4" strokeWidth={1.75} />
        {count > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-urgent px-1 text-[9.5px] font-bold leading-none text-white">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="ap-pop fixed left-2 right-2 top-14 z-50 sm:absolute sm:left-auto sm:right-0 sm:top-10 sm:w-[min(380px,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-rule bg-surface shadow-xl">
          <p className="border-b border-rule px-4 py-3 text-[14px] font-semibold text-ink">Notifications</p>
          {notices.length === 0 ? (
            <p className="px-4 py-8 text-center text-[13px] text-ink-muted">Nothing yet. A business that says yes shows up here first.</p>
          ) : (
            <ul className="max-h-[min(480px,70vh)] divide-y divide-rule overflow-y-auto">
              {notices.map((n) => {
                const inner = (
                  <span className="flex gap-3 px-4 py-3">
                    <span className={cx("mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full", TONE[n.tone])}>
                      <ToneIcon n={n} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold leading-snug text-ink">{n.title}</span>
                      {n.body && <span className="mt-0.5 block break-words text-[12px] leading-snug text-ink-muted">{n.body}</span>}
                      <span className="mt-1 block text-[11px] text-ink-subtle">{n.at === null ? "To set up" : ago(n.at, now)}</span>
                    </span>
                    {isNew(n) && <span className="mt-1.5 h-2 w-2 flex-none rounded-full bg-action" aria-label="new" />}
                  </span>
                );
                return (
                  <li key={n.id} className={isNew(n) ? "bg-action/5" : ""}>
                    {n.href ? (
                      <Link href={n.href} className="block hover:bg-surface-alt">
                        {inner}
                      </Link>
                    ) : (
                      inner
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
