"use client";

/**
 * TopBar.tsx — fixed 56px top bar: brand mark + current-page breadcrumb on the
 * left; on the right the Test mode switch, the emergency Stop button and the notifications bell. (The weekly spend chip "2026·W49 $0.18 / $50" was removed on 1 Dec 2026,
 * operator: "useless, we are not SaaS for now".)
 *
 * Inputs:  route (usePathname); `testMode` = the Test mode switch (server-read, passed in by the layout), shown
 *          beside the bell on every screen size (1 Dec 2026); `stop` = the emergency Stop button (server-read too)
 * Outputs: white top strip. The breadcrumb (LeadGen Ops / <page>) orients the
 *          operator — especially on mobile, where the sidebar is hidden.
 * Used by: (dashboard)/layout.tsx
 *
 * Settings + the user avatar now live in the SideNav footer, so they're dropped
 * here to avoid duplication.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { pageTitle } from "@/lib/nav";
import { MobileNav } from "@/components/MobileNav";
import { NotificationsBell } from "@/components/NotificationsBell";

export function TopBar({ testMode, stop }: { testMode?: React.ReactNode; stop?: React.ReactNode }) {
  // `testMode` goes to the phone menu only: on a computer the switch is in the sidebar's gear menu (1 Dec 2026).
  const pathname = usePathname();
  const title = pageTitle(pathname);

  return (
    <header className="bg-surface border-b border-rule fixed top-0 inset-x-0 z-50 flex items-center justify-between h-14 px-6">
      <div className="flex items-center gap-3 min-w-0">
        <MobileNav testMode={testMode} />
        <Link href="/" className="flex items-center gap-2.5 group flex-shrink-0">
          <span className="relative inline-flex items-center justify-center h-6 w-6 rounded bg-ink">
            <span className="font-display font-bold text-canvas text-[14px] leading-none">L</span>
          </span>
          <span className="hidden sm:inline font-display font-semibold text-ink text-[15px] tracking-tight">
            LeadGen Ops
          </span>
        </Link>
        {title && (
          <>
            <span className="text-ink-subtle text-[15px] leading-none flex-shrink-0" aria-hidden>
              /
            </span>
            <span className="font-display font-semibold text-ink text-[15px] truncate">
              {title}
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-3 flex-shrink-0">
        {stop}
        <NotificationsBell />
      </div>
    </header>
  );
}
