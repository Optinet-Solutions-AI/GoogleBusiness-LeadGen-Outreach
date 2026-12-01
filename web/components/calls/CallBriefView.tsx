/**
 * calls/CallBriefView.tsx — the call back brief, shown: what they said, what they asked, how to open the call back.
 *
 * Inputs:  a CallBrief (call_attempts.meta.brief, lib/calls/call-brief.ts)
 * Outputs: display only
 * Used by: components/calls/CallBriefBox.tsx (lead page), components/calls/CallViewer.tsx (Call logs)
 *
 * Dumb: the server wrote and checked the brief (the quote is word for word from the transcript, or left out).
 */
"use client";

import type { CallBrief } from "@/lib/calls/call-brief";
import { relativeTime } from "@/lib/format";

export function CallBriefView({ brief }: { brief: CallBrief }) {
  return (
    <div className="space-y-2.5">
      {brief.quote ? (
        <blockquote className="rounded-lg border-l-4 border-positive bg-positive-soft px-3 py-2 text-[13px] text-ink">
          &ldquo;{brief.quote}&rdquo;
        </blockquote>
      ) : (
        <p className="text-[12px] text-ink-muted">No clear quote in the transcript. Listen to the recording in Call logs.</p>
      )}
      {brief.questions.length > 0 && (
        <div>
          <div className="text-[11px] font-semibold text-ink-muted mb-1">They asked</div>
          <ul className="text-[13px] text-ink list-disc pl-4 space-y-0.5">
            {brief.questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <div className="text-[11px] font-semibold text-ink-muted mb-1">Open the call back with</div>
        <ol className="text-[13px] text-ink list-decimal pl-4 space-y-0.5">
          {brief.openers.map((o, i) => (
            <li key={i}>{o}</li>
          ))}
        </ol>
      </div>
      <p className="text-[11px] text-ink-subtle">
        Written by AI from the call{brief.at ? ` ${relativeTime(brief.at)}` : ""}. Check the recording before you promise anything.
      </p>
    </div>
  );
}
