/**
 * YesWaitingBanner.tsx — the red strip on every dashboard page while a business that said yes waits for an answer
 * (1 Dec 2026, competitor review item 3).
 *
 * Inputs:  lib/alerts/waiting-load.ts (leads the team was alerted about whose Inbox thread still needs an answer)
 * Outputs: one strip "N businesses said yes and are waiting for an answer (oldest 2 h)" linking to Needs you today;
 *          nothing when none
 * Used by: app/(dashboard)/layout.tsx (with the other warning strips)
 *
 * Read on every request. Disappears when the reply is answered or closed in the Inbox.
 */
import { unstable_noStore as noStore } from "next/cache";
import Link from "next/link";
import { BellRing } from "lucide-react";
import { loadWaiting } from "@/lib/alerts/waiting-load";
import { waitingLine } from "@/lib/alerts/rules";

export async function YesWaitingBanner() {
  noStore();
  const w = await loadWaiting().catch(() => null);
  const line = w ? waitingLine(w.count, w.oldestAt) : null;
  if (!line) return null;
  return (
    <div className="border-b border-urgent/30 bg-urgent-soft px-4 py-2 text-[13px] text-ink" role="alert">
      <div className="mx-auto flex max-w-6xl items-center gap-2">
        <BellRing className="h-4 w-4 flex-none text-urgent" strokeWidth={2} aria-hidden />
        <p>
          <span className="font-semibold">{line}.</span>{" "}
          <Link href="/today" className="font-semibold text-action hover:underline">
            Answer them now
          </Link>
        </p>
      </div>
    </div>
  );
}
