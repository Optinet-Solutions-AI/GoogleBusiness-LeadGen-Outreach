/**
 * nav.ts — single source of truth for dashboard navigation.
 *
 * Inputs:  none (static config)
 * Outputs: grouped nav structure (NAV_GROUPS), a flat list (NAV_ITEMS), and a
 *          pageTitle(pathname) lookup for the top-bar breadcrumb.
 * Used by: components/SideNav.tsx (renders the groups) + components/TopBar.tsx
 *          (current page title). Keeping it here means the sidebar, the top-bar
 *          title, and any future command palette never drift out of sync.
 */

import {
  BellRing,
  LayoutDashboard,
  Layers,
  UserSearch,
  Megaphone,
  MessageSquareText,
  BarChart3,
  LineChart,
  Mail,
  Briefcase,
  Wallet,
  KanbanSquare,
  type LucideIcon,
  FileText,
  AudioLines,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { href: "/", label: "Today", icon: LayoutDashboard },
      // Needs you (1 Dec 2026): everything waiting for a person on one page (said yes, sample opens, forms, follow-ups).
      { href: "/today", label: "Needs you", icon: BellRing },
      { href: "/analytics", label: "Analytics", icon: LineChart },
      { href: "/revenue", label: "Revenue", icon: Wallet },
      { href: "/status", label: "Status", icon: BarChart3 },
    ],
  },
  {
    label: "Pipeline",
    items: [
      { href: "/batches", label: "Lead Finder", icon: Layers },
      { href: "/leads", label: "Leads", icon: UserSearch },
      { href: "/crm", label: "CRM", icon: KanbanSquare },
    ],
  },
  {
    label: "Clients",
    items: [
      { href: "/clients", label: "Clients", icon: Briefcase },
      // Ad Library hidden for now (operator, 1 Dec 2026): the page stays at /ads; put this line back to show it.
      // { href: "/ads", label: "Ad Library", icon: Clapperboard },
    ],
  },
  {
    label: "Outreach",
    items: [
      // Autopilot moved into Batches (1 Dec 2026): Find leads → "Autopilot works them"; /brain redirects there.
      // Test list moved into the gear menu with the Test mode switch (operator, 1 Dec 2026); the page stays at /test-list.
      { href: "/campaigns", label: "Campaigns", icon: Megaphone },
      { href: "/inbox", label: "Inbox", icon: MessageSquareText },
      { href: "/email-accounts", label: "Email", icon: Mail },
      { href: "/email-templates", label: "Templates", icon: FileText },
      // Voice agents page hidden (20 Nov 2026): one allowed script, "Lead Gen API (shadow)"; the page stays at /voice-agents.
      { href: "/call-logs", label: "Call logs", icon: AudioLines },
      // Social hidden for now (operator, 1 Dec 2026): the page stays at /social; put this line back to show it.
      // { href: "/social", label: "Social", icon: Share2 },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

/** Pages that are not in the sidebar but still need a title in the top bar. */
const EXTRA_TITLES: Record<string, string> = {
  "/test-list": "Test list",
  "/manual": "User manual",
  "/ads": "Ad Library",
  "/social": "Social",
};

/** Best-match page title for a pathname (longest matching href wins). */
export function pageTitle(pathname: string | null): string {
  if (!pathname || pathname === "/") return "Today";
  let best: NavItem | null = null;
  for (const item of NAV_ITEMS) {
    if (item.href === "/") continue;
    if (pathname === item.href || pathname.startsWith(item.href)) {
      if (!best || item.href.length > best.href.length) best = item;
    }
  }
  if (best) return best.label;
  const extra = Object.keys(EXTRA_TITLES).find((href) => pathname === href || pathname.startsWith(`${href}/`));
  return extra ? EXTRA_TITLES[extra] : "";
}
