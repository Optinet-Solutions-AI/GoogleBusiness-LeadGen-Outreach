"use client";

/**
 * AssistedDmPanel.tsx — compliant, manual message helper for a business we can only reach on Facebook / Instagram.
 *
 * Inputs:  { leadId, businessName, profileUrl, platformLabel, primaryOffer?, initialMessage?, note?, onSent?, bare? }
 * Outputs: Copy message → clipboard; Open profile → their page (new tab); Mark DM sent →
 *          POST /api/leads/[id]/dm (logs the event, advances stage).
 * Used by: lead detail page (under the Contact card), inbox thread, components/leads/SocialDmModal.tsx (Leads list).
 *
 * Meta blocks automated cold DMs, so this is operator-assisted: we write the message and open their page; you paste
 * and send by hand, then mark it sent. `initialMessage` = the Send email window's ready-made email for the lead's offer
 * (lib/leads/social-handoff.ts); without it, the short generic note.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, ExternalLink, Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/toast-store";
import { fetchJson } from "@/lib/fetch-json";
import { renderDmMessage, type DmOffer } from "@/lib/dm-message";

export function AssistedDmPanel({
  leadId,
  businessName,
  profileUrl,
  platformLabel,
  primaryOffer,
  initialMessage,
  note,
  onSent,
  bare = false,
}: {
  leadId: string;
  businessName: string;
  profileUrl: string | null;
  platformLabel: string;
  primaryOffer?: DmOffer;
  /** The message to start from (editable). */
  initialMessage?: string;
  /** One line above the message (why this lead is messaged here). */
  note?: string;
  onSent?: () => void;
  /** Inside a window: no card frame. */
  bare?: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState(() => initialMessage ?? renderDmMessage(businessName, primaryOffer ?? null));
  const [copied, setCopied] = useState(false);
  const [marking, setMarking] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.trim());
      setCopied(true);
      toast.success(`Message copied. Paste it into their ${platformLabel} messages.`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it by hand.");
    }
  }

  async function markSent() {
    setMarking(true);
    const res = await fetchJson<{ logged: boolean }>(`/api/leads/${leadId}/dm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: message.trim(), ...(profileUrl ? { pageUrl: profileUrl } : {}) }),
    });
    setMarking(false);
    if (!res.success) {
      toast.error(res.error, { title: "Couldn't save it" });
      return;
    }
    toast.success("Saved: message sent.");
    onSent?.();
    router.refresh();
  }

  return (
    <section className={bare ? "space-y-3" : "card p-4 space-y-3"}>
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow text-ink-muted">Message on {platformLabel}</p>
        <span className="text-[10px] uppercase tracking-[0.14em] font-mono text-ink-subtle">by hand</span>
      </div>
      {note && <p className="text-[12px] text-ink-muted">{note}</p>}

      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        rows={initialMessage ? 8 : 4}
        aria-label="Message to paste"
        className="w-full px-3 py-2 text-[13px] text-ink border border-rule-strong rounded-lg focus:ring-2 focus:ring-action/20 focus:border-action outline-none resize-y"
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={copy}>
          {copied ? <Check strokeWidth={2.5} /> : <Copy strokeWidth={2} />}
          {copied ? "Copied" : "Copy message"}
        </Button>
        {profileUrl && (
          <a href={profileUrl} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
            Open their {platformLabel}
            <ExternalLink strokeWidth={1.75} />
          </a>
        )}
        <Button variant="primary" size="sm" onClick={markSent} loading={marking} className="ml-auto">
          Mark as sent
        </Button>
      </div>

      <p className="text-[11px] text-ink-subtle leading-relaxed">
        Paste the message into their {platformLabel} messages and send it yourself. {platformLabel} doesn&apos;t allow
        automatic messages, so nothing is sent for you. Then press Mark as sent.
      </p>
    </section>
  );
}
