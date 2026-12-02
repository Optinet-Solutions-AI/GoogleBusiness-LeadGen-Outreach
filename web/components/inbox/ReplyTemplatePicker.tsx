"use client";

/**
 * inbox/ReplyTemplatePicker.tsx — "Use a template" in the Inbox reply box (2 Dec 2026, Meny: "in inbox … the email
 * template should be there for reply"). The same offers + saved templates as Send email, this lead's recommended
 * offers first; picking one puts its text in the reply box (the operator edits it before sending).
 *
 * Inputs:  leadId; onPick(body) — the reply box's setter
 * Outputs: a small select; loads the Send email context only when opened (useEmailCompose: GET /api/leads/:id/send-email,
 *          saved templates). Nothing is sent from here.
 * Used by: components/InboxReply.tsx
 */
import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { useEmailCompose } from "@/components/outreach/useEmailCompose";
import { SERVICES } from "@/lib/email/service-templates";
import { offerMenu } from "@/lib/email/offer-menu";

const label = (k: string) => SERVICES.find((s) => s.key === k)?.label ?? k;

function Picker({ leadId, onPick }: { leadId: string; onPick: (body: string) => void }) {
  const c = useEmailCompose(leadId, false);
  const picked = useRef(false);
  // The hook fills its body a moment after a pick: hand it to the reply box then.
  useEffect(() => {
    if (picked.current && c.body) onPick(c.body);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.body]);

  if (c.loadError) return <span className="text-[11px] text-urgent">{c.loadError}</span>;
  if (!c.ctx) return <span className="text-[11px] text-ink-subtle">Loading templates…</span>;
  const menu = offerMenu(c.ctx.segment, c.ctx.defaultService);
  return (
    <select
      defaultValue=""
      onChange={(e) => {
        if (!e.target.value) return;
        picked.current = true;
        c.pickService(e.target.value);
      }}
      aria-label="Use a template"
      className="h-8 max-w-[260px] truncate rounded-lg border border-rule bg-white px-2 text-[12px] text-ink focus:border-action focus:outline-none focus:ring-2 focus:ring-action/20"
    >
      <option value="">Use a template…</option>
      <optgroup label="Recommended for this lead">
        {menu.recommended.map((k) => (
          <option key={k} value={k}>{label(k)}</option>
        ))}
      </optgroup>
      <optgroup label="Other offers">
        {menu.others.filter((k) => k !== "custom").map((k) => (
          <option key={k} value={k}>{label(k)}</option>
        ))}
      </optgroup>
      {c.saved.length > 0 && (
        <optgroup label="Saved templates">
          {c.saved.map((t) => (
            <option key={t.id} value={`saved:${t.id}`}>{t.name}</option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

export function ReplyTemplatePicker({ leadId, onPick }: { leadId: string; onPick: (body: string) => void }) {
  // Loads only when asked for, so opening a thread costs nothing extra.
  const [open, setOpen] = useState(false);
  if (open) return <Picker leadId={leadId} onPick={onPick} />;
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rule bg-white px-2.5 text-[12px] font-semibold text-ink-muted hover:border-action hover:text-action"
    >
      <FileText className="h-3.5 w-3.5" strokeWidth={2} /> Use a template
    </button>
  );
}
