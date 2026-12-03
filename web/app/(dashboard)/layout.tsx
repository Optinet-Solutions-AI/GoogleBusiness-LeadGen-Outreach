/**
 * (dashboard)/layout.tsx — operator dashboard shell.
 *
 * Wraps every dashboard route with the same TopBar (the main menu, bell, settings and profile are all in it since
 * 1 Dec 2026) and RunningShell (the left side shows "Running now" while something works, else the page is full
 * width),
 * and surfaces a ConnectSupabaseBanner when env vars aren't configured. The "Ask how" assistant
 * (components/assistant/AssistantWidget) is switched off for now (operator, 1 Dec 2026); its code and
 * /api/assistant stay, so putting <AssistantWidget /> back after <OnboardingTour /> brings it back.
 */

import { TopBar } from "@/components/TopBar";
import { currentUser } from "@/lib/auth/current";
import { RunningShell } from "@/components/running/RunningShell";
import { NavStrip } from "@/components/NavStrip";
import { ConnectSupabaseBanner } from "@/components/ConnectSupabaseBanner";
import { OpenAiBanner } from "@/components/OpenAiBanner";
import { TestModeBanner } from "@/components/TestModeBanner";
import { EmergencyStopStatus } from "@/components/EmergencyStopStatus";
import { MailboxPausedBanner } from "@/components/MailboxPausedBanner";
import { YesWaitingBanner } from "@/components/YesWaitingBanner";
import { Toaster } from "@/components/ui/Toaster";
import { OnboardingTour } from "@/components/onboarding/OnboardingTour";
import { TopProgressBar } from "@/components/ui/TopProgressBar";
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  // Who is signed in (3 Dec 2026): the middleware already let only signed-in people through.
  const me = await currentUser();
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <TopProgressBar />
      <TopBar testMode={<TestModeBanner placement="nav" />} testWord={<TestModeBanner placement="word" />} user={me ? { name: me.name, email: me.email } : null} />
      <div className="pt-14">
        {/* The left side is for progress only: "Running now" while something works (1 Dec 2026). */}
        <RunningShell>
          {/* Breadcrumbs + one-click shortcuts (Lead Finder, Leads, Inbox, Find leads) on every page (2 Dec 2026, Meny). */}
          <NavStrip />
          {/* Setup warnings sit under the fixed top bar, beside the sidebar. */}
          <ConnectSupabaseBanner />
          {/* The emergency stop is on: said on every page until someone presses Resume (1 Dec 2026). */}
          <EmergencyStopStatus variant="strip" />
          {/* A business that said yes and waits for an answer (1 Dec 2026). */}
          <YesWaitingBanner />
          <MailboxPausedBanner />
          <OpenAiBanner />
          <main className="min-w-0 px-6 lg:px-10 py-8 overflow-x-clip">{children}</main>
        </RunningShell>
      </div>
      <Toaster />
      <OnboardingTour />
    </div>
  );
}
