/**
 * brain/PlanTable.tsx — Autopilot's plan, one row per lead: tick it (or all), pick the offer, tick the channels, read
 * the AI's analysis of the lead (its score reasons when it was analysed, and Autopilot's own reason).
 *
 * Inputs:  rows (GET /api/brain/jobs/:id), the operator's ticks, onPick; `readOnly` once the job runs (the row's
 *          progress is shown instead of the tick-boxes); `preview` while it is still judging (every row so far, its
 *          decision as text, nothing to tick: the plan fills in as leads are judged)
 * Outputs: the table; changes go up through onPick (nothing is saved or sent from here). The Offer box lists the
 *          recommended offers, the other general ones and the saved templates (as Send email does); the Email column
 *          opens that lead's exact email to read or edit (components/brain/EmailWindow.tsx)
 * Used by: components/brain/JobView.tsx
 *
 * Dumb: a row can only be given an offer / channel from its own allowed lists (the server checks again at Approve).
 */
"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ClipboardList, Mail, PhoneCall } from "lucide-react";
import { cx } from "@/lib/cx";
import { SERVICES } from "@/lib/email/service-templates";
import { operatorOffers, templateFits, type Channel } from "@/lib/brain/rules";
import { pickOffer, tickRow, type RowPick } from "@/lib/brain/view";
import { EmailWindow } from "./EmailWindow";
import type { ScoreSummary } from "@/lib/leads/lead-score";
import { ScoreChip } from "@/components/leads/ScoreChip";

export interface TableRow {
  lead_id: string;
  business_name: string;
  verdict: string | null;
  /** The Website column's text: the AI check, else what the scrape found. */
  site?: string;
  /** The OpenAI lead score (high scores are listed first). */
  score?: ScoreSummary | null;
  decision: "contact" | "skip";
  offer: string | null;
  channels: Channel[];
  allowed_offers: string[];
  allowed_channels: Channel[];
  reason: string;
  source: "ai" | "rule" | "default";
  approved: boolean;
  form_state: string | null;
  call_state: string | null;
  outcome: string | null;
  outcome_reason: string | null;
  /** When the first email / form is due, and when the call is due (Send now counts what is still waiting). */
  first_touch_at?: string | null;
  call_due_at?: string | null;
  /** Test mode: the test address this lead's email goes to instead of theirs (29 Nov 2026). */
  testTo?: string | null;
}

const CHANNEL: Record<Channel, { label: string; Icon: typeof Mail }> = {
  email: { label: "Email", Icon: Mail },
  form: { label: "Contact form", Icon: ClipboardList },
  call: { label: "AI call (2 days later)", Icon: PhoneCall },
};
const ORDER: Channel[] = ["email", "form", "call"];
const VERDICT: Record<string, string> = { no_website: "No website", old_website: "Old website", good_website: "Good website" };
const FORM_STATE: Record<string, string> = { pending: "form waiting", sending: "form: AI is filling it…", sent: "form sent", needs_person: "form needs you", failed: "form not sent", skipped: "form skipped" };
const CALL_STATE: Record<string, string> = { pending: "call waiting", queued: "call queued", skipped: "call skipped" };
export const offerLabel = (key: string | null) => SERVICES.find((s) => s.key === key)?.label ?? key ?? "";

function progressText(r: TableRow): { text: string; tone: string } {
  if (r.outcome === "win") return { text: `Won: ${r.outcome_reason ?? "they answered"}`, tone: "text-positive font-semibold" };
  if (r.outcome === "stopped") return { text: `Stopped: ${r.outcome_reason ?? ""}`, tone: "text-ink-muted" };
  if (r.outcome === "done") return { text: "Done, no answer yet", tone: "text-ink-muted" };
  const parts = [r.channels.includes("email") ? "emails going" : null, r.form_state ? FORM_STATE[r.form_state] ?? r.form_state : null, r.call_state ? CALL_STATE[r.call_state] ?? r.call_state : null].filter(Boolean);
  return { text: parts.join(" · ") || "waiting", tone: r.form_state === "needs_person" ? "text-warning font-semibold" : "text-ink" };
}

export function PlanTable({
  rows,
  picks,
  onPick,
  readOnly,
  preview = false,
  allSelected = false,
  onSelectAll,
  jobId,
  savedTemplates = [],
}: {
  rows: TableRow[];
  picks: Record<string, RowPick>;
  onPick: (leadId: string, pick: RowPick) => void;
  readOnly: boolean;
  preview?: boolean;
  /** The header tick-box (review step): every lead that can be contacted is ticked / unticked. */
  allSelected?: boolean;
  onSelectAll?: (on: boolean) => void;
  /** Review step: the job (for the Email window) and the Offer box's saved templates (the same list as Send email). */
  jobId?: string;
  savedTemplates?: { key: string; label: string; serviceKey?: string | null }[];
}) {
  const shown = readOnly && !preview ? rows.filter((r) => r.approved) : rows;
  const ticks = !readOnly && !preview;
  // The lead whose Email window is open.
  const [emailFor, setEmailFor] = useState<string | null>(null);
  const open = emailFor ? rows.find((r) => r.lead_id === emailFor) : undefined;
  const openPick = open ? (picks[open.lead_id] ?? { approved: open.approved, channels: open.channels, offer: open.offer }) : null;
  return (
    <>
    <div className="ap-rise overflow-x-auto rounded-lg border border-rule">
      <table className="w-full text-[12px]">
        <thead className="bg-surface-alt text-left text-[11px] uppercase tracking-wide text-ink-muted">
          <tr>
            {ticks && (
              <th className="w-8 px-2 py-2">
                {onSelectAll && <input type="checkbox" aria-label={allSelected ? "Unselect all" : "Select all"} title={allSelected ? "Unselect all" : "Select all"} checked={allSelected} onChange={(e) => onSelectAll(e.target.checked)} />}
              </th>
            )}
            <th className="px-2 py-2">Business</th>
            <th className="px-2 py-2">Website</th>
            <th className="px-2 py-2">Offer</th>
            <th className="px-2 py-2">{readOnly && !preview ? "Progress" : "Channels"}</th>
            {ticks && <th className="px-2 py-2">Email</th>}
            <th className="px-2 py-2">AI analysis</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => {
            const p = picks[r.lead_id] ?? { approved: r.approved, channels: r.channels, offer: r.offer };
            const canTick = r.allowed_channels.length > 0 && r.allowed_offers.length > 0;
            const on = ticks && p.approved && canTick;
            const prog = readOnly && !preview ? progressText(r) : null;
            const muted = preview ? r.decision === "skip" : ticks && !on;
            return (
              <tr key={r.lead_id} className={cx("ap-row border-t border-rule align-top transition-colors", muted && "bg-surface-alt/50 text-ink-muted")}>
                {ticks && (
                  <td className="px-2 py-2">
                    <input
                      type="checkbox"
                      aria-label={`Contact ${r.business_name}`}
                      checked={on}
                      disabled={!canTick}
                      title={canTick ? "Tick to contact this lead" : "This lead can't be reached, so it can't be ticked"}
                      // Keeps the lead's own template and edited email; a skipped lead ticked in starts with everything it allows.
                      onChange={(e) => onPick(r.lead_id, tickRow(p, r, e.target.checked))}
                    />
                  </td>
                )}
                <td className="px-2 py-2 font-semibold text-ink">
                  <Link href={`/leads/${r.lead_id}`} target="_blank" className="hover:underline">
                    {r.business_name}
                  </Link>
                  {r.score && r.score.score !== null && <ScoreChip score={r.score} className="mt-1 flex w-fit" />}
                  {r.testTo && <span className="mt-1 block text-[11px] text-action">Test → {r.testTo}</span>}
                </td>
                <td className="px-2 py-2 whitespace-nowrap">{r.site ?? (r.verdict ? VERDICT[r.verdict] ?? r.verdict : "—")}</td>
                <td className="px-2 py-2">
                  {(() => {
                    const others = operatorOffers(r.allowed_offers).filter((o) => !r.allowed_offers.includes(o));
                    // A closing business, an exhibitor or a low-rated business only sees templates written for its own offer.
                    const templates = savedTemplates.filter((t) => templateFits(r.allowed_offers, t.serviceKey));
                    const templateLabel = p.emailKey ? templates.find((t) => t.key === p.emailKey)?.label : null;
                    if (!ticks || !on || (r.allowed_offers.length < 2 && !others.length && !templates.length)) {
                      return <span>{templateLabel ?? (offerLabel(p.offer ?? r.offer) || "—")}</span>;
                    }
                    const unusual = !p.emailKey && !!p.offer && !r.allowed_offers.includes(p.offer);
                    return (
                      <div className="flex items-center gap-1">
                        <select
                          value={p.emailKey ?? p.offer ?? ""}
                          aria-label={`Offer for ${r.business_name}`}
                          onChange={(e) => onPick(r.lead_id, pickOffer(p, e.target.value))}
                          className="h-8 max-w-[190px] rounded-md border border-rule-strong bg-white px-1.5 text-[12px] text-ink"
                        >
                          <optgroup label="Recommended">
                            {r.allowed_offers.map((o) => (
                              <option key={o} value={o}>
                                {offerLabel(o)}
                              </option>
                            ))}
                          </optgroup>
                          {others.length > 0 && (
                            <optgroup label="Other offers">
                              {others.map((o) => (
                                <option key={o} value={o}>
                                  {offerLabel(o)}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {templates.length > 0 && (
                            <optgroup label="Saved templates">
                              {templates.map((t) => (
                                <option key={t.key} value={t.key}>
                                  {t.label}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                        {unusual && (
                          <span title="Not the usual offer for this kind of business. It is sent because you picked it." aria-label="Not the usual offer for this kind of business">
                            <AlertTriangle className="h-3.5 w-3.5 text-warning" strokeWidth={2.25} aria-hidden />
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </td>
                <td className="px-2 py-2">
                  {prog ? (
                    <span className={prog.tone}>{prog.text}</span>
                  ) : preview ? (
                    <span>{r.decision === "skip" || !r.channels.length ? "Left out" : r.channels.map((c) => CHANNEL[c].label).join(" · ")}</span>
                  ) : (
                    <div className="flex items-center gap-2.5">
                      {ORDER.filter((c) => r.allowed_channels.includes(c)).map((c) => {
                        const { label, Icon } = CHANNEL[c];
                        return (
                          <label key={c} className="inline-flex items-center gap-1" title={c === "call" && p.emailKey ? "No AI call with a saved template (the call scripts follow the ready-made offers)" : label}>
                            <input
                              type="checkbox"
                              aria-label={`${label} for ${r.business_name}`}
                              disabled={!on || (c === "call" && !!p.emailKey)}
                              checked={on && p.channels.includes(c) && !(c === "call" && !!p.emailKey)}
                              onChange={(e) => onPick(r.lead_id, { ...p, channels: ORDER.filter((x) => (x === c ? e.target.checked : p.channels.includes(x))) })}
                            />
                            <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                          </label>
                        );
                      })}
                      {!r.allowed_channels.length && <span>—</span>}
                    </div>
                  )}
                </td>
                {ticks && (
                  <td className="px-2 py-2 whitespace-nowrap">
                    {on && jobId && p.offer && (p.channels.includes("email") || p.channels.includes("form")) ? (
                      <button type="button" className="font-semibold text-action hover:underline" onClick={() => setEmailFor(r.lead_id)} aria-label={`View the email to ${r.business_name}`}>
                        {p.email ? "Edited" : "View"}
                      </button>
                    ) : (
                      <span className="text-ink-subtle">—</span>
                    )}
                  </td>
                )}
                <td className="max-w-[340px] px-2 py-2">
                  {r.score && r.score.score !== null && r.score.reasons.length > 0 && (
                    <div className="mb-1 text-ink">
                      <ul className="list-disc space-y-0.5 pl-4">
                        {r.score.reasons.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                      {r.score.holding_back && <p className="mt-0.5 text-ink-muted">Holding back: {r.score.holding_back}</p>}
                    </div>
                  )}
                  <span className={r.score && r.score.score !== null && r.score.reasons.length > 0 ? "text-ink-muted" : undefined}>{r.reason}</span>
                  {r.source === "default" && <span className="ml-1 rounded bg-surface-alt px-1 py-0.5 text-[10px] text-ink-subtle" title="The AI's answer wasn't usable (or it wasn't asked), so the standard rule was used">standard rule</span>}
                </td>
              </tr>
            );
          })}
          {!shown.length && (
            <tr>
              <td colSpan={7} className="px-3 py-4 text-ink-muted">
                No leads in this plan.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
      {/* Outside the table's box: a window must not be clipped or moved by it. */}
      {open && openPick && jobId && openPick.offer && (
        <EmailWindow
          key={`${open.lead_id}:${openPick.emailKey ?? openPick.offer}`}
          jobId={jobId}
          leadId={open.lead_id}
          businessName={open.business_name}
          offer={openPick.offer}
          emailKey={openPick.emailKey ?? null}
          edited={openPick.email ?? null}
          onSave={(email) => onPick(open.lead_id, { ...openPick, email })}
          onClose={() => setEmailFor(null)}
        />
      )}
    </>
  );
}
