"use client";

/**
 * TopBar.tsx — the fixed 56px top bar (1 Dec 2026, operator: the menu moves here so the left side is free for
 * progress): logo, the main menu (components/TopNav.tsx: Overview / Pipeline / Clients / Outreach dropdowns), then the
 * bell, the settings gear (Test mode switch, Test list, help) and the profile icon.
 *
 * Inputs:  route (usePathname); `testMode` = the Test mode switch, `testWord` = "Test mode" / "Live" (both
 *          server-read, passed in by the layout)
 * Outputs: the bar; on phones the hamburger menu (components/MobileNav.tsx) and the page name instead of the menu
 * Used by: (dashboard)/layout.tsx
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { pageTitle } from "@/lib/nav";
import { MobileNav } from "@/components/MobileNav";
import { NotificationsBell } from "@/components/NotificationsBell";
import { TopNav } from "@/components/TopNav";
import { SettingsMenu } from "@/components/SettingsMenu";
import { ProfileMenu } from "@/components/ProfileMenu";

export function TopBar({ testMode, testWord, user }: { testMode?: React.ReactNode; testWord?: React.ReactNode; user?: { name: string; email: string } | null }) {
  const pathname = usePathname();
  const title = pageTitle(pathname);

  return (
    <header className="bg-surface border-b border-rule fixed top-0 inset-x-0 z-50 flex items-center justify-between gap-4 h-14 px-4 md:px-6">
      <div className="flex items-center gap-5 min-w-0">
        <MobileNav testMode={testMode} />
        <Link href="/" className="flex items-center gap-2.5 group flex-shrink-0">
          <span className="relative inline-flex items-center justify-center h-6 w-6 rounded bg-ink">
            <span className="font-display font-bold text-canvas text-[14px] leading-none">L</span>
          </span>
          <span className="hidden lg:inline font-display font-semibold text-ink text-[15px] tracking-tight">
            LeadGen Ops
          </span>
        </Link>
        <TopNav />
        {/* Phones: the page name (the menu is behind the hamburger). */}
        {title && <span className="md:hidden font-display font-semibold text-ink text-[15px] truncate">{title}</span>}
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        <NotificationsBell />
        <SettingsMenu testMode={testMode} />
        <span className="ml-1.5">
          <ProfileMenu testWord={testWord} user={user ?? null} />
        </span>
      </div>
    </header>
  );
}
