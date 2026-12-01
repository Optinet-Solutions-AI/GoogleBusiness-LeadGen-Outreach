/**
 * TestModeBanner.tsx — reads Test mode on the server and shows the small chip on every dashboard page.
 *
 * Inputs:  the setting (lib/test-mode.ts getTestMode, read on the server: fail-closed = on)
 * Outputs: components/TestModeChip.tsx ("Test mode" or "Live", with the switch and the (i))
 * Used by: app/(dashboard)/layout.tsx (handed to the SideNav: the switch for its gear menu as `placement="nav"`, and
 *          the state as a word under the user's name as `placement="word"`; the phone menu gets the switch too)
 *
 * Since 30 Nov 2026 a chip, not the blue strip (operator: less text on screen; the explanation is behind the (i)).
 */
import { unstable_noStore as noStore } from "next/cache";
import { freshTestMode } from "@/lib/test-mode";
import { TestModeChip } from "./TestModeChip";

export async function TestModeBanner({ placement = "page" }: { placement?: "page" | "nav" | "top" | "word" } = {}) {
  // Read on every request: a page built ahead of time must never freeze the chip (on or off).
  noStore();
  // Fresh, not the 30-second remembered answer: right after a switch every page must show the real state.
  const m = await freshTestMode().catch(() => null);
  const contacts = m ? m.emails.length + m.phones.length + m.hosts.length : 0;
  // Unreadable = shown as on (that is how every send treats it).
  const on = m ? m.on : true;
  // "word": just the state, for the sidebar's user block (the switch itself is in the gear menu, 1 Dec 2026).
  if (placement === "word") {
    return <span className={on ? "text-action" : "font-semibold text-warning"}>{on ? "Test mode" : "Live"}</span>;
  }
  return <TestModeChip on={on} contacts={contacts} placement={placement} />;
}
