"use client";

/**
 * ProfileMenu.tsx — the profile icon at the right of the top bar (1 Dec 2026, operator: "add a profile icon for the
 * profile, signup etc").
 *
 * Inputs:  `testWord` = "Test mode" / "Live" (server-read, from the layout)
 * Outputs: the avatar; a menu with who is signed in (John · RateUp), whether the app is in Test mode or Live, and
 *          Profile / Sign in / Sign up marked "coming soon"
 * Used by: components/TopBar.tsx
 *
 * The app has no sign-in yet (anyone with the link can open it): the entries are placeholders until real accounts are
 * built. Dumb.
 */
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { LogIn, UserPlus, UserRound } from "lucide-react";
import { cx } from "@/lib/cx";

const SOON = "flex w-full cursor-not-allowed items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-[13px] font-medium text-ink-subtle";

export function ProfileMenu({ testWord }: { testWord?: React.ReactNode }) {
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
        aria-label="Profile"
        title="Profile"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cx(
          "flex h-8 w-8 items-center justify-center rounded-full bg-ink font-display text-[13px] font-semibold text-canvas ring-offset-2 transition",
          open ? "ring-2 ring-ink/30" : "hover:ring-2 hover:ring-ink/20",
        )}
      >
        J
      </button>
      {open && (
        <div role="menu" className="ap-pop absolute right-0 top-10 z-50 w-[240px] rounded-lg border border-rule bg-surface p-1 shadow-xl">
          <div className="flex items-center gap-2.5 px-2.5 py-2">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-ink font-display text-[14px] font-semibold text-canvas">J</span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold text-ink">John</span>
              <span className="block truncate text-[11.5px] text-ink-subtle">
                RateUp{testWord && <> · {testWord}</>}
              </span>
            </span>
          </div>
          <div className="my-1 border-t border-rule" />
          <span role="menuitem" aria-disabled="true" className={SOON} title="Accounts are coming soon">
            <UserRound className="h-[15px] w-[15px]" strokeWidth={1.75} /> Profile <Soon />
          </span>
          <span role="menuitem" aria-disabled="true" className={SOON} title="Sign-in is coming soon: today anyone with the link can open the app">
            <LogIn className="h-[15px] w-[15px]" strokeWidth={1.75} /> Sign in <Soon />
          </span>
          <span role="menuitem" aria-disabled="true" className={SOON} title="Accounts are coming soon">
            <UserPlus className="h-[15px] w-[15px]" strokeWidth={1.75} /> Sign up <Soon />
          </span>
        </div>
      )}
    </div>
  );
}

function Soon() {
  return <span className="ml-auto rounded bg-surface-alt px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">Soon</span>;
}
