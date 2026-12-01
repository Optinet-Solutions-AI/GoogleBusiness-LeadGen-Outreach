/**
 * (dashboard)/layout.tsx — operator dashboard shell.
 *
 * Sums batches.estimated_cost_usd from this ISO week to power the top-bar
 * cost chip. Wraps every dashboard route with the same TopBar + SideNav,
 * and surfaces a ConnectSupabaseBanner when env vars aren't configured. The "Ask how" assistant
 * (components/assistant) sits on every page.
 */

import { TopBar } from "@/components/TopBar";
import { SideNav } from "@/components/SideNav";
import { ConnectSupabaseBanner } from "@/components/ConnectSupabaseBanner";
import { OpenAiBanner } from "@/components/OpenAiBanner";
import { TestModeBanner } from "@/components/TestModeBanner";
import { MailboxPausedBanner } from "@/components/MailboxPausedBanner";
import { YesWaitingBanner } from "@/components/YesWaitingBanner";
import { Toaster } from "@/components/ui/Toaster";
import { OnboardingTour } from "@/components/onboarding/OnboardingTour";
import { AssistantWidget } from "@/components/assistant/AssistantWidget";
import { TopProgressBar } from "@/components/ui/TopProgressBar";
import { safeDb } from "@/lib/safe-db";

async function getCostThisWeekUsd(): Promise<number | undefined> {
  const now = new Date();
  const day = now.getUTCDay() || 7;
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (day - 1)));
  const rows = await safeDb(
    async (db) => {
      const { data } = await db
        .from("batches")
        .select("estimated_cost_usd")
        .gte("created_at", monday.toISOString());
      return (data ?? []) as { estimated_cost_usd: number | null }[];
    },
    [] as { estimated_cost_usd: number | null }[],
  );
  if (rows.length === 0) return undefined;
  return rows.reduce((sum, r) => sum + (r.estimated_cost_usd ?? 0), 0);
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const cost = await getCostThisWeekUsd();
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <TopProgressBar />
      <TopBar costThisWeekUsd={cost} />
      <div className="flex pt-14">
        <SideNav />
        <div className="flex-1 min-w-0 md:ml-56">
          {/* Setup warnings sit under the fixed top bar, beside the sidebar. */}
          <ConnectSupabaseBanner />
          {/* Test mode (075): QA always sees that nothing reaches a real business. */}
          <TestModeBanner />
          {/* A business that said yes and waits for an answer (1 Dec 2026). */}
          <YesWaitingBanner />
          <MailboxPausedBanner />
          <OpenAiBanner />
          <main className="min-w-0 px-6 lg:px-10 py-8 overflow-x-clip">{children}</main>
        </div>
      </div>
      <Toaster />
      <OnboardingTour />
      <AssistantWidget />
    </div>
  );
}
