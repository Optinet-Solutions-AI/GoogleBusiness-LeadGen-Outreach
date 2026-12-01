/**
 * (dashboard)/layout.tsx — operator dashboard shell.
 *
 * Wraps every dashboard route with the same TopBar + SideNav (the Test mode switch sits in the top bar beside the
 * bell since 1 Dec 2026; the top-bar weekly cost chip was removed the same day),
 * and surfaces a ConnectSupabaseBanner when env vars aren't configured. The "Ask how" assistant
 * (components/assistant/AssistantWidget) is switched off for now (operator, 1 Dec 2026); its code and
 * /api/assistant stay, so putting <AssistantWidget /> back after <OnboardingTour /> brings it back.
 */

import { TopBar } from "@/components/TopBar";
import { SideNav } from "@/components/SideNav";
import { ConnectSupabaseBanner } from "@/components/ConnectSupabaseBanner";
import { OpenAiBanner } from "@/components/OpenAiBanner";
import { TestModeBanner } from "@/components/TestModeBanner";
import { EmergencyStopStatus } from "@/components/EmergencyStopStatus";
import { MailboxPausedBanner } from "@/components/MailboxPausedBanner";
import { YesWaitingBanner } from "@/components/YesWaitingBanner";
import { Toaster } from "@/components/ui/Toaster";
import { OnboardingTour } from "@/components/onboarding/OnboardingTour";
import { TopProgressBar } from "@/components/ui/TopProgressBar";
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <TopProgressBar />
      <TopBar testMode={<TestModeBanner placement="nav" />} stop={<EmergencyStopStatus variant="button" />} />
      <div className="flex pt-14">
        <SideNav testMode={<TestModeBanner placement="nav" />} testWord={<TestModeBanner placement="word" />} />
        <div className="flex-1 min-w-0 md:ml-56">
          {/* Setup warnings sit under the fixed top bar, beside the sidebar. */}
          <ConnectSupabaseBanner />
          {/* The emergency stop is on: said on every page until someone presses Resume (1 Dec 2026). */}
          <EmergencyStopStatus variant="strip" />
          {/* A business that said yes and waits for an answer (1 Dec 2026). */}
          <YesWaitingBanner />
          <MailboxPausedBanner />
          <OpenAiBanner />
          <main className="min-w-0 px-6 lg:px-10 py-8 overflow-x-clip">{children}</main>
        </div>
      </div>
      <Toaster />
      <OnboardingTour />
    </div>
  );
}
