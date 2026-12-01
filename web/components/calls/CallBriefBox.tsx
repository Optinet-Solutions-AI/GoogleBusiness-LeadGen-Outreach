/**
 * calls/CallBriefBox.tsx — the lead page's "Call back brief" box after an AI call ended interested (1 Dec 2026).
 *
 * Inputs:  leadId, brief (lib/calls/call-brief-run.ts loadLeadCallBrief: the newest interested call + its brief)
 * Outputs: the brief (CallBriefView); "Write the brief" / "Write it again" → POST /api/leads/:id/call-brief →
 *          router.refresh(); the refusal (2-minute wait, no transcript, no key) as plain text; "Open the call" (Call logs)
 * Used by: app/(dashboard)/leads/[id]/page.tsx
 *
 * Dumb: shows the saved brief and fires the action. One OpenAI call, about 1 cent. workflows/review_call_recordings.md.
 */
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, PhoneIncoming } from "lucide-react";
import { CallBriefView } from "@/components/calls/CallBriefView";
import { CallViewer } from "@/components/calls/CallViewer";
import type { LeadCallBrief } from "@/lib/calls/call-brief";
import { relativeTime } from "@/lib/format";

export function CallBriefBox({ leadId, brief }: { leadId: string; brief: LeadCallBrief }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  async function write() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/leads/${leadId}/call-brief`, { method: "POST" });
      const json = await res.json();
      if (!json.success) setMessage(json.error ?? "Couldn't write the brief.");
      else router.refresh();
    } catch {
      setMessage("Couldn't write the brief. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="bg-surface border border-positive/40 rounded-lg p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow inline-flex items-center gap-1.5">
          <PhoneIncoming className="h-3.5 w-3.5 text-positive" strokeWidth={2} /> Call back brief
        </p>
        <span className="text-[11px] text-ink-subtle">Interested on an AI call {relativeTime(brief.callAt)}</span>
      </div>
      {brief.brief ? (
        <CallBriefView brief={brief.brief} />
      ) : (
        <p className="text-[13px] text-ink-muted">
          {brief.error ? `${brief.error} ` : "No brief yet. "}
          AI can read the call and write what they said, what they asked and how to open the call back.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-sm" onClick={write} disabled={busy}>
          <FileText className={busy ? "animate-pulse" : ""} strokeWidth={1.75} />
          {busy ? "Writing…" : brief.brief ? "Write it again" : "Write the brief"}
        </button>
        <button type="button" className="btn btn-sm btn-secondary" onClick={() => setOpen(true)}>
          Open the call
        </button>
        <span className="text-[11px] text-ink-subtle">About 1 cent. Facts from the call only.</span>
      </div>
      {message && <p className="text-[12px] text-urgent">{message}</p>}
      {open && <CallViewer callId={brief.attemptId} onClose={() => setOpen(false)} />}
    </section>
  );
}
