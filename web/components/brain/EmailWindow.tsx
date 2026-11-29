/**
 * brain/EmailWindow.tsx — one lead's email on the Autopilot plan: read it, change it, keep the change (30 Nov 2026).
 *
 * Inputs:  the job and lead, the row's offer and (optional) saved template, the wording already edited for this lead;
 *          GET /api/brain/jobs/:id/email?leadId=&offer=&key= (free: no AI call, nothing sent)
 * Outputs: onSave({ subject, body }) — kept on the row and sent as approved (the contact form says the same);
 *          onSave(null) = back to the original; onClose
 * Used by: components/brain/PlanTable.tsx
 *
 * Dumb: nothing is saved or sent from here. The change only goes anywhere when the plan is approved.
 */
"use client";

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { fetchJson } from "@/lib/fetch-json";

interface Preview {
  subject: string;
  body: string;
  label: string;
  /** The version shown and the mailbox whose name signs it: kept with an edit, so the send uses the same ones. */
  key: string;
  sender: string;
}

const FIELD = "w-full rounded-lg border border-rule-strong bg-white px-3 py-2 text-[13px] text-ink outline-none focus:border-action focus:ring-2 focus:ring-action/20";

export function EmailWindow({
  jobId,
  leadId,
  businessName,
  offer,
  emailKey,
  edited,
  onSave,
  onClose,
}: {
  jobId: string;
  leadId: string;
  businessName: string;
  offer: string;
  emailKey: string | null;
  edited: { subject: string; body: string; key?: string; sender?: string } | null;
  onSave: (email: { subject: string; body: string; key?: string; sender?: string } | null) => void;
  onClose: () => void;
}) {
  const [original, setOriginal] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subject, setSubject] = useState(edited?.subject ?? "");
  const [body, setBody] = useState(edited?.body ?? "");

  useEffect(() => {
    let live = true;
    const q = new URLSearchParams({ leadId, offer, ...(emailKey ? { key: emailKey } : {}) });
    void fetchJson<Preview>(`/api/brain/jobs/${jobId}/email?${q.toString()}`).then((r) => {
      if (!live) return;
      if (!r.success) return void setError(r.error);
      setOriginal(r.data);
      if (!edited) {
        setSubject(r.data.subject);
        setBody(r.data.body);
      }
    });
    return () => {
      live = false;
    };
    // The window is opened for one row's choice; it is closed and reopened when that changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, leadId, offer, emailKey]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const changed = !!original && (subject.trim() !== original.subject || body.trim() !== original.body);
  const empty = !subject.trim() || !body.trim();

  return (
    <div className="ap-fade fixed inset-0 z-[60] flex items-end justify-center bg-ink/40 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Email to ${businessName}`}
        className="ap-rise flex max-h-[94vh] w-full flex-col rounded-t-xl border border-rule bg-white shadow-xl sm:max-w-[640px] sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-rule px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold text-ink">Email to {businessName}</h2>
            <p className="text-[12px] text-ink-muted">
              {original ? original.label : "Loading…"} · sent as you leave it here, once you approve the plan. The contact form says the same.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-ink-muted hover:bg-surface-alt hover:text-ink">
            <X className="h-4 w-4" strokeWidth={2} aria-hidden />
          </button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {error && <p className="rounded-lg border border-urgent/30 bg-urgent-soft px-3 py-2 text-[12px] text-ink">{error}</p>}
          {!original && !error && (
            <p className="flex items-center gap-2 text-[13px] text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading the email…
            </p>
          )}
          {original && (
            <>
              <label className="block space-y-1">
                <span className="text-[12px] font-semibold text-ink">Subject</span>
                <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} className={FIELD} />
              </label>
              <label className="block space-y-1">
                <span className="text-[12px] font-semibold text-ink">Message</span>
                <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} rows={14} className={`${FIELD} resize-y leading-relaxed`} />
              </label>
            </>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-rule px-5 py-3">
          <button
            type="button"
            className="text-[12px] font-semibold text-ink-muted hover:text-ink disabled:opacity-40"
            disabled={!original || (!changed && !edited)}
            onClick={() => {
              if (!original) return;
              setSubject(original.subject);
              setBody(original.body);
              onSave(null);
            }}
          >
            Reset to the original
          </button>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button
              disabled={!original || empty || !changed}
              onClick={() => {
                onSave({ subject: subject.trim(), body: body.trim(), key: original?.key, sender: original?.sender });
                onClose();
              }}
            >
              Save for this lead
            </Button>
          </div>
        </footer>
      </section>
    </div>
  );
}
