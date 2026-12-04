"use client";

/**
 * NavStrip.tsx — a slim row under the top bar on every page (2 Dec 2026, Meny: "navigation faster and doesn't rely on
 * the top to find leads, go to lead finder"): breadcrumbs on the left (where you are, one click back up), and the
 * pages used most as one-click shortcuts on the right: Lead Finder, Leads, Inbox, and Find leads.
 *
 * Inputs:  the route (usePathname) → crumbsFor (lib/nav.ts, pure)
 * Outputs: the strip; Find leads opens the same Find leads window as on Lead Finder (components/NewBatchButton.tsx)
 * Used by: app/(dashboard)/layout.tsx (computers; phones keep the hamburger menu)
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Layers, MessageSquareText, UserSearch } from "lucide-react";
import { cx } from "@/lib/cx";
import { crumbsFor } from "@/lib/nav";
import { InboxUnreadBadge } from "@/components/inbox/InboxUnreadBadge";
import { NewBatchButton } from "@/components/NewBatchButton";

/** Pages whose own header already has the Find leads button. */
const OWN_FIND_LEADS = new Set(["/", "/batches", "/leads"]);

const SHORTCUTS = [
  { href: "/batches", label: "Lead Finder", icon: Layers },
  { href: "/leads", label: "Leads", icon: UserSearch },
  { href: "/inbox", label: "Inbox", icon: MessageSquareText },
];

export function NavStrip() {
  const pathname = usePathname() ?? "";
  const crumbs = crumbsFor(pathname);
  const here = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  // Pages with their own Find leads button (Today, Lead Finder, Leads) don't get a second one here (4 Dec 2026).
  const showFind = !OWN_FIND_LEADS.has(pathname.replace(/\/+$/, "") || "/");

  return (
    <div className="hidden md:flex items-center justify-between gap-4 border-b border-rule bg-surface px-6 lg:px-10 h-11">
      <nav aria-label="Breadcrumb" className="min-w-0">
        <ol className="flex items-center gap-1 text-[12.5px] text-ink-muted min-w-0">
          {crumbs.map((c, i) => (
            <li key={`${c.label}-${i}`} className="flex items-center gap-1 min-w-0">
              {i > 0 && <ChevronRight className="h-3.5 w-3.5 flex-none text-ink-subtle" aria-hidden />}
              {c.href ? (
                <Link href={c.href} className="truncate font-medium text-ink-muted hover:text-action hover:underline">
                  {c.label}
                </Link>
              ) : (
                <span className={cx("truncate", i === crumbs.length - 1 ? "font-semibold text-ink" : "")} aria-current={i === crumbs.length - 1 ? "page" : undefined}>
                  {c.label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>

      <div className="flex items-center gap-1 flex-none" data-tour="shortcuts">
        {SHORTCUTS.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={here(href) ? "page" : undefined}
            className={cx(
              "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-semibold transition-colors",
              here(href) ? "bg-surface-alt text-ink" : "text-ink-muted hover:bg-surface-alt hover:text-ink",
            )}
          >
            <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            {label}
            {href === "/inbox" && <InboxUnreadBadge />}
          </Link>
        ))}
        {showFind && (
          <span className="ml-2 scale-90 origin-right">
            <NewBatchButton />
          </span>
        )}
      </div>
    </div>
  );
}
