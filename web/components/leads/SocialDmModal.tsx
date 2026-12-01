/**
 * leads/SocialDmModal.tsx — the Leads list's "Message on Facebook / Instagram" window (1 Dec 2026).
 *
 * Inputs:  leadId; GET /api/leads/:id/dm (the page to open + the message to paste, free)
 * Outputs: the AssistedDmPanel in a window: copy the message, open their page, Mark as sent (POST /api/leads/:id/dm)
 * Used by: components/LeadsTable.tsx (Reach out column)
 *
 * Dumb client: which page and which message come from lib/leads/social-handoff.ts on the server. Never sends anything.
 */
"use client";

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { AssistedDmPanel } from "@/components/AssistedDmPanel";
import { fetchJson } from "@/lib/fetch-json";
import { handoffNote } from "@/lib/leads/social-handoff";

interface Handoff {
  leadId: string;
  businessName: string;
  page: { url: string; label: string; source: string };
  why: "social_only" | "no_other_way";
  message: string;
  offerLabel: string;
}

export function SocialDmModal({ leadId, onClose }: { leadId: string; onClose: () => void }) {
  const [h, setH] = useState<Handoff | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const r = await fetchJson<{ handoff: Handoff }>(`/api/leads/${leadId}/dm`);
      if (!live) return;
      if (!r.success) setError(r.error);
      else setH(r.data.handoff);
    })();
    return () => {
      live = false;
    };
  }, [leadId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div role="dialog" aria-label="Message on social" className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl bg-surface shadow-xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-start justify-between gap-3 border-b border-rule px-5 py-3">
          <h2 className="text-[15px] font-semibold text-ink truncate">{h?.businessName ?? "Message on social"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-ink-muted hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="px-5 py-4">
          {error && <p className="text-[13px] text-urgent">{error}</p>}
          {!h && !error && (
            <p className="flex items-center gap-2 text-[13px] text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </p>
          )}
          {h && (
            <AssistedDmPanel
              bare
              leadId={h.leadId}
              businessName={h.businessName}
              profileUrl={h.page.url}
              platformLabel={h.page.label}
              initialMessage={h.message}
              note={handoffNote(h, h.offerLabel)}
              onSent={onClose}
            />
          )}
        </div>
      </div>
    </div>
  );
}
