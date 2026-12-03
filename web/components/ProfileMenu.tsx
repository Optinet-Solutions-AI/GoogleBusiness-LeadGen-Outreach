"use client";

/**
 * ProfileMenu.tsx — the profile icon at the right of the top bar: who is signed in, Test mode / Live, Profile and
 * Sign out (real accounts since 3 Dec 2026; before that the entries were "soon" placeholders).
 *
 * Inputs:  `user` = the signed-in person {name, email} (server-read in the dashboard layout), `testWord` = "Test mode" /
 *          "Live"
 * Outputs: the avatar (their initial); a menu with their name and email, Profile (/profile) and Sign out
 *          (POST /api/auth/logout, then the sign-in page)
 * Used by: components/TopBar.tsx
 *
 * Dumb.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogIn, LogOut, UserRound } from "lucide-react";
import { cx } from "@/lib/cx";

const ITEM = "flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-[13px] font-medium text-ink-muted hover:bg-surface-alt hover:text-ink";

export function ProfileMenu({ testWord, user }: { testWord?: React.ReactNode; user: { name: string; email: string } | null }) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const name = user?.name || user?.email?.split("@")[0] || "Not signed in";
  const initial = name.trim().charAt(0).toUpperCase() || "?";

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

  async function signOut() {
    setLeaving(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    window.location.assign("/login");
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Profile"
        title={user ? `${name} · ${user.email}` : "Profile"}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cx(
          "flex h-8 w-8 items-center justify-center rounded-full bg-ink font-display text-[13px] font-semibold text-canvas ring-offset-2 transition",
          open ? "ring-2 ring-ink/30" : "hover:ring-2 hover:ring-ink/20",
        )}
      >
        {initial}
      </button>
      {open && (
        <div role="menu" className="ap-pop absolute right-0 top-10 z-50 w-[250px] rounded-lg border border-rule bg-surface p-1 shadow-xl">
          <div className="flex items-center gap-2.5 px-2.5 py-2">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-ink font-display text-[14px] font-semibold text-canvas">{initial}</span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold text-ink">{name}</span>
              <span className="block truncate text-[11.5px] text-ink-subtle">{user?.email ?? "RateUp"}</span>
              {testWord && <span className="block truncate text-[11.5px] text-ink-subtle">{testWord}</span>}
            </span>
          </div>
          <div className="my-1 border-t border-rule" />
          {user ? (
            <>
              <Link role="menuitem" href="/profile" className={ITEM}>
                <UserRound className="h-[15px] w-[15px]" strokeWidth={1.75} /> Profile
              </Link>
              <button role="menuitem" type="button" onClick={signOut} disabled={leaving} className={ITEM}>
                <LogOut className="h-[15px] w-[15px]" strokeWidth={1.75} /> {leaving ? "Signing out…" : "Sign out"}
              </button>
            </>
          ) : (
            <Link role="menuitem" href={`/login?next=${encodeURIComponent(pathname || "/")}`} className={ITEM}>
              <LogIn className="h-[15px] w-[15px]" strokeWidth={1.75} /> Sign in
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
