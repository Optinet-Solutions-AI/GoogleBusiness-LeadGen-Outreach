"use client";
/**
 * components/leads/NextStepLine.tsx — the "Next step" line under the business name, with its one button.
 *
 * Inputs:  the lead id, the line's text and which button it gets (lib/leads/next-step-line.ts)
 * Outputs: the line; "Draft email" opens the Send email window (refreshes the page when it finishes), "Open in Inbox" links to the thread
 * Used by: app/(dashboard)/leads/[id]/page.tsx (IdentityCard)
 *
 * Display and actions only: the wording rule lives in lib/leads/next-step-line.ts.
 */
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { SimpleEmailModal } from "@/components/outreach/SimpleEmailModal";

export function NextStepLine({ leadId, text, action }: { leadId: string; text: string; action: "draft_email" | "inbox" | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const btn = "inline-flex items-center rounded-lg bg-action-soft px-2.5 py-1 text-[12px] font-medium text-action hover:underline";
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]" data-testid="next-step-line">
      <p className="min-w-0 text-ink">
        <span className="font-medium text-ink-muted">Next step: </span>
        {text}
      </p>
      {action === "draft_email" && (
        <button type="button" onClick={() => setOpen(true)} className={btn}>
          Draft email
        </button>
      )}
      {action === "inbox" && (
        <Link href={`/inbox/${leadId}`} className={btn}>
          Open in Inbox
        </Link>
      )}
      {open && <SimpleEmailModal leadId={leadId} onClose={() => setOpen(false)} onDone={() => { setOpen(false); router.refresh(); }} />}
    </div>
  );
}
