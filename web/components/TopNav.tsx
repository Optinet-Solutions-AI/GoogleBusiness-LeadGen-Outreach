"use client";

/**
 * TopNav.tsx — the main menu in the top bar (1 Dec 2026, operator: "put the sidebar navigation to top nav header
 * navigation instead so the progress can take the sidebar"). Overview / Pipeline / Outreach each open a dropdown with
 * their pages (icon, name, one line on what it is); a group with one page (Clients) is a plain link.
 *
 * Inputs:  NAV_GROUPS (lib/nav.ts) + the current route
 * Outputs: the group buttons (the one holding the page you're on is underlined); one dropdown open at a time; closes
 *          on a pick, a click elsewhere, Esc or a page change
 * Used by: components/TopBar.tsx (computers; phones use components/MobileNav.tsx)
 *
 * The guided tour points at the Pipeline and Outreach buttons (data-tour "nav-pipeline" / "nav-outreach").
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { cx } from "@/lib/cx";
import { VISIBLE_GROUPS as NAV_GROUPS } from "@/lib/nav";
import { InboxUnreadBadge } from "@/components/inbox/InboxUnreadBadge";

const TOUR: Record<string, string> = { Pipeline: "nav-pipeline", Outreach: "nav-outreach" };

export function TopNav() {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

  useEffect(() => setOpen(null), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <nav ref={ref} aria-label="Main" className="hidden md:flex items-center gap-1">
      {NAV_GROUPS.map((g) => {
        const here = g.items.some((i) => isActive(i.href));
        const tab = cx(
          "relative flex h-9 items-center gap-1.5 rounded-md px-3 text-[13.5px] font-semibold transition-colors",
          here ? "text-ink" : "text-ink-muted hover:text-ink",
          open === g.label ? "bg-surface-alt text-ink" : "hover:bg-surface-alt",
        );
        const underline = here && <span className="absolute inset-x-3 -bottom-[11px] h-[2px] rounded bg-ink" aria-hidden />;

        // One page: a plain link.
        if (g.items.length === 1) {
          const only = g.items[0];
          return (
            <Link key={g.label} href={only.href} aria-current={here ? "page" : undefined} className={tab}>
              {g.label}
              {underline}
            </Link>
          );
        }

        const isOpen = open === g.label;
        const hasInbox = g.items.some((i) => i.href === "/inbox");
        return (
          <div key={g.label} className="lg:relative">
            <button
              type="button"
              data-tour={TOUR[g.label]}
              aria-expanded={isOpen}
              aria-haspopup="menu"
              onClick={() => setOpen(isOpen ? null : g.label)}
              className={tab}
            >
              {g.label}
              {hasInbox && <InboxUnreadBadge />}
              <ChevronDown className={cx("h-3.5 w-3.5 transition-transform", isOpen && "rotate-180")} strokeWidth={2.25} aria-hidden />
              {underline}
            </button>
            {isOpen && (
              <div role="menu" className="ap-pop fixed left-2 right-2 top-14 z-50 lg:absolute lg:left-0 lg:right-auto lg:top-11 lg:w-[560px] lg:max-w-[calc(100vw-1rem)] rounded-xl border border-rule bg-surface p-2 shadow-xl">
                <div className="grid grid-cols-2 gap-1">
                  {g.items.map(({ href, label, icon: Icon, hint }) => {
                    const active = isActive(href);
                    return (
                      <Link
                        key={href}
                        role="menuitem"
                        href={href}
                        aria-current={active ? "page" : undefined}
                        className={cx("group flex items-start gap-3 rounded-lg p-3 transition-colors", active ? "bg-surface-alt" : "hover:bg-surface-alt")}
                      >
                        <span className={cx("flex h-8 w-8 flex-none items-center justify-center rounded-lg border", active ? "border-ink bg-ink text-canvas" : "border-rule bg-surface text-ink-muted group-hover:text-ink")}>
                          <Icon className="h-4 w-4" strokeWidth={1.9} aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
                            {label}
                            {href === "/inbox" && <InboxUnreadBadge />}
                          </span>
                          {hint && <span className="mt-0.5 block text-[12px] leading-snug text-ink-muted">{hint}</span>}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
