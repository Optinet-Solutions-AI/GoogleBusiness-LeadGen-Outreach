/**
 * nav.ts — single source of truth for dashboard navigation.
 *
 * Inputs:  none (static config)
 * Outputs: grouped nav structure (NAV_GROUPS), a flat list (NAV_ITEMS), and a
 *          pageTitle(pathname) lookup for the top-bar breadcrumb.
 * Used by: components/TopNav.tsx (the top menu's dropdowns), components/MobileNav.tsx (the phone menu) and
 *          components/TopBar.tsx (current page title). Keeping it here means the sidebar, the top-bar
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
  /** One short line under the label in the top menu's dropdown (1 Dec 2026). */
  hint?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { href: "/", label: "Today", icon: LayoutDashboard, hint: "Your day at a glance" },
      // Needs you (1 Dec 2026): everything waiting for a person on one page (said yes, sample opens, forms, follow-ups).
      { href: "/today", label: "Needs you", icon: BellRing, hint: "Replies, call-backs and follow-ups waiting" },
      { href: "/analytics", label: "Analytics", icon: LineChart, hint: "Funnel, reply rate, cost per reply" },
      { href: "/revenue", label: "Revenue", icon: Wallet, hint: "Setup fees and monthly hosting" },
      { href: "/status", label: "Status", icon: BarChart3, hint: "What happened this week or month" },
    ],
  },
  {
    label: "Pipeline",
    items: [
      { href: "/batches", label: "Lead Finder", icon: Layers, hint: "Find businesses: your searches" },
      { href: "/leads", label: "Leads", icon: UserSearch, hint: "Every business found, with labels" },
      { href: "/crm", label: "CRM", icon: KanbanSquare, hint: "Deals by sales stage" },
    ],
  },
  {
    label: "Clients",
    items: [
      // Clients (Brand Brain) hidden for now (operator, 1 Dec 2026): the pages stay at /clients; put this back to show it.
      // { href: "/clients", label: "Clients", icon: Briefcase, hint: "Businesses you work for" },
      // Ad Library hidden for now (operator, 1 Dec 2026): the page stays at /ads; put this line back to show it.
      // { href: "/ads", label: "Ad Library", icon: Clapperboard },
    ],
  },
  {
    label: "Outreach",
    items: [
      // Autopilot moved into Batches (1 Dec 2026): Find leads → "Autopilot works them"; /brain redirects there.
      // Test list moved into the gear menu with the Test mode switch (operator, 1 Dec 2026); the page stays at /test-list.
      { href: "/campaigns", label: "Campaigns", icon: Megaphone, hint: "Bulk emails and AI calls going out" },
      { href: "/inbox", label: "Inbox", icon: MessageSquareText, hint: "Replies, with AI labels and drafts" },
      { href: "/email-accounts", label: "Email", icon: Mail, hint: "Sending mailboxes and their health" },
      { href: "/email-templates", label: "Templates", icon: FileText, hint: "Saved emails and wording tests" },
      // Voice agents page hidden (20 Nov 2026): one allowed script, "Lead Gen API (shadow)"; the page stays at /voice-agents.
      { href: "/call-logs", label: "Call logs", icon: AudioLines, hint: "AI calls: recordings and transcripts" },
      // Social hidden for now (operator, 1 Dec 2026): the page stays at /social; put this line back to show it.
      // { href: "/social", label: "Social", icon: Share2 },
    ],
  },
];

// Groups whose pages are all hidden for now drop out of the menus.
export const VISIBLE_GROUPS: NavGroup[] = NAV_GROUPS.filter((g) => g.items.length > 0);

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

/** Pages that are not in the sidebar but still need a title in the top bar. */
const EXTRA_TITLES: Record<string, string> = {
  "/test-list": "Test list",
  "/test-form-received": "Test form: received",
  "/voice-agents": "Voice agents",
  "/manual": "User manual",
  "/ads": "Ad Library",
  "/social": "Social",
  "/clients": "Clients",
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

export interface Crumb {
  label: string;
  /** Set when the crumb leads somewhere you aren't already. */
  href?: string;
}

/** What a deeper page is, by its menu page ("/batches/<id>" → a Search). */
const DETAIL_NAMES: Record<string, string> = {
  "/batches": "Search",
  "/leads": "Lead",
  "/inbox": "Thread",
  "/campaigns": "Campaign",
  "/email-templates": "Template",
  "/call-logs": "Call",
  "/clients": "Client",
};

/**
 * Breadcrumbs for a page (2 Dec 2026, Meny: faster navigation, not only through the top menu): the menu group, the
 * menu page (a link once you're deeper), then what you're looking at. Pure.
 */
export function crumbsFor(pathname: string | null): Crumb[] {
  if (!pathname || pathname === "/") return [{ label: "Today" }];
  let best: { group: string; item: NavItem } | null = null;
  for (const g of VISIBLE_GROUPS) {
    for (const item of g.items) {
      if (item.href === "/") continue;
      if ((pathname === item.href || pathname.startsWith(`${item.href}/`)) && (!best || item.href.length > best.item.href.length)) {
        best = { group: g.label, item };
      }
    }
  }
  if (!best) {
    const title = pageTitle(pathname);
    return title ? [{ label: title }] : [];
  }
  if (pathname === best.item.href) return [{ label: best.group }, { label: best.item.label }];
  return [{ label: best.group }, { label: best.item.label, href: best.item.href }, { label: DETAIL_NAMES[best.item.href] ?? "Details" }];
}
