/**
 * EmergencyStopStatus.tsx — reads the emergency stop on the server and shows the red strip above every page while
 * outreach is stopped (1 Dec 2026). The Stop / Resume icon itself is in Lead Finder's toolbar.
 *
 * Inputs:  the switch (lib/outreach-stop.ts freshOutreachStop, read on every request: a read error = stopped)
 * Outputs: components/EmergencyStop.tsx as the strip (nothing while running)
 * Used by: app/(dashboard)/layout.tsx
 */
import { unstable_noStore as noStore } from "next/cache";
import { freshOutreachStop } from "@/lib/outreach-stop";
import { UNREADABLE } from "@/lib/outreach-stop-rules";
import { isDbConfigured } from "@/lib/safe-db";
import { RUNNING } from "@/lib/outreach-stop-rules";
import { EmergencyStop } from "./EmergencyStop";

export async function EmergencyStopStatus({ variant }: { variant: "strip" }) {
  // Read on every request: a page built ahead of time must never freeze the button or hide the strip.
  noStore();
  // No database set up yet (first run): nothing can be sent anyway, so show the plain button.
  const stop = isDbConfigured() ? await freshOutreachStop().catch(() => UNREADABLE) : RUNNING;
  return <EmergencyStop stop={stop} variant={variant} />;
}
