"use client";

/**
 * EmergencyStop.tsx — the red Stop button in the top bar, and the red strip on every page while outreach is stopped
 * (1 Dec 2026, workflows/stop_outreach.md).
 *
 * Inputs:  the stop as the server read it ({ on, at, by, reason }); POST /api/outreach-stop { action, reason? }
 * Outputs: `variant="icon"`: a toolbar icon in Lead Finder (Stop with a confirm + optional reason, greyed out while
 *          nothing is going out; while stopped, Resume);
 *          `variant="strip"`: the red sentence with a Resume button, nothing while running
 * Used by: components/batches/BatchesToolbar.tsx (the icon), components/EmergencyStopStatus.tsx (the red strip above
 *          every page while stopped)
 *
 * Dumb: the server saves and reports; every send point reads the switch itself (lib/outreach-stop.ts).
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { OctagonX, Play } from "lucide-react";
import { fetchJson } from "@/lib/fetch-json";
import { stopLine, type OutreachStop } from "@/lib/outreach-stop-rules";
import { toast } from "@/components/ui/toast-store";
import { ConfirmModal } from "@/components/ui/ConfirmModal";

export function EmergencyStop({
  stop: serverStop,
  variant,
  idle = false,
  activity = "",
}: {
  stop: OutreachStop;
  variant: "icon" | "strip";
  /** Nothing is set to go out right now: the icon is greyed out (it is never greyed out while stopped). */
  idle?: boolean;
  /** What is going out, for the tooltip ("12 emails in a series, 1 Autopilot mission sending"). */
  activity?: string;
}) {
  const router = useRouter();
  const [stop, setStop] = useState(serverStop);
  useEffect(() => setStop(serverStop), [serverStop]);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");

  async function press() {
    setBusy(true);
    const body = stop.on ? { action: "resume" } : { action: "stop", reason: reason.trim() || undefined };
    const r = await fetchJson<{ stop: OutreachStop }>("/api/outreach-stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    setAsking(false);
    if (!r.success) return void toast.warning(r.error);
    setStop(r.data.stop);
    setReason("");
    if (r.data.stop.on) toast.warning("All outreach is stopped. No email, form or call goes out until Resume.");
    else toast.success("Outreach resumed. Sending picks up on the next run.");
    router.refresh();
  }

  const modal = (
    <ConfirmModal
      open={asking}
      title={stop.on ? "Resume all outreach?" : "Stop all outreach now?"}
      body={
        stop.on
          ? "Emails, contact forms and AI calls that were waiting start going out again on the next run. Make sure what caused the stop is fixed."
          : "No email, contact form or AI call goes out until someone presses Resume. What is waiting is kept, not lost. Already sent emails and calls already ringing can't be taken back."
      }
      confirm={stop.on ? "Resume outreach" : "Stop everything"}
      tone={stop.on ? "normal" : "warning"}
      busy={busy}
      onConfirm={() => void press()}
      onCancel={() => setAsking(false)}
    >
      {!stop.on && (
        <label className="mt-1 block text-[12px] font-semibold text-ink">
          Why (optional, shown to the team)
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
            placeholder="e.g. wrong offer went out to dentists"
            className="mt-1 h-9 w-full rounded-lg border border-rule-strong px-3 text-[13px] font-normal outline-none focus:border-action focus:ring-2 focus:ring-action/20"
          />
        </label>
      )}
    </ConfirmModal>
  );

  if (variant === "strip") {
    if (!stop.on) return null;
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-urgent/30 bg-urgent-soft px-6 py-2.5 text-[13px] text-ink lg:px-10">
        <OctagonX className="h-4 w-4 flex-none text-urgent" strokeWidth={2.25} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="font-semibold text-urgent">Outreach is stopped.</span> {stopLine(stop, new Date())} No email, contact form or AI call goes out.
        </span>
        <button type="button" onClick={() => setAsking(true)} className="btn btn-secondary btn-sm">
          <Play className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden /> Resume
        </button>
        {modal}
      </div>
    );
  }

  // A toolbar icon like Lead Finder's others (1 Dec 2026, operator: "just an icon and not a red button, disabled if
  // there is nothing running"). While stopped it turns into Resume and is never greyed out.
  const disabled = !stop.on && idle;
  const label = stop.on
    ? "Outreach is stopped. Resume"
    : disabled
      ? "Stop all outreach (nothing is going out right now)"
      : `Stop all outreach${activity ? ` (${activity})` : ""}`;
  return (
    <>
      <button
        type="button"
        onClick={() => setAsking(true)}
        disabled={disabled}
        title={label}
        aria-label={label}
        className={
          stop.on
            ? "flex h-8 w-8 items-center justify-center rounded-md border border-urgent/40 bg-urgent-soft text-urgent"
            : "flex h-8 w-8 items-center justify-center rounded-md border border-rule bg-surface text-ink-muted transition-colors hover:border-rule-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-rule disabled:hover:text-ink-muted"
        }
      >
        {stop.on ? <Play className="h-4 w-4" strokeWidth={2} aria-hidden /> : <OctagonX className="h-4 w-4" strokeWidth={2} aria-hidden />}
      </button>
      {modal}
    </>
  );
}
