/**
 * brain/PlanTable.tsx — Autopilot's plan, one row per lead: tick it (or all), pick the offer, tick the channels, read
 * the AI's analysis of the lead (its score reasons when it was analysed, and Autopilot's own reason).
 *
 * Inputs:  rows (GET /api/brain/jobs/:id), the operator's ticks, onPick; `readOnly` once the job runs (the row's
 *          progress is shown instead of the tick-boxes); `preview` while it is still judging (every row so far, its
 *          decision as text, nothing to tick: the plan fills in as leads are judged). Since 1 Dec 2026 each row shows
 *          2–3 reason labels and a strip of its steps ("Sample site building", "Email sent", "Call Thu"), worked out
 *          by lib/brain/view.ts (reasonLabels / planSteps / liveSteps)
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
import { liveSteps, pickOffer, planSteps, reasonLabels, tickRow, type RowPick, type Step, type StepTone } from "@/lib/brain/view";
import { EmailWindow } from "./EmailWindow";
import { AnalysisWindow } from "./AnalysisWindow";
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
  /** 1 Dec 2026: the facts behind the reason labels, the lead's email progress, its sample website (lib/brain/plan.ts). */
  segment?: string | null;
  rating?: number | null;
  review_count?: number | null;
  has_booking?: boolean | null;
  signal_type?: string | null;
  demo_url?: string | null;
  seq_status?: string | null;
  seq_step?: number | null;
  seq_next_step_at?: string | null;
  seq_max_step?: number | null;
  sample_state?: string | null;
  sample_note?: string | null;
}

const STEP_TONE: Record<StepTone, string> = {
  done: "border-positive/30 bg-positive/10 text-positive",
  waiting: "border-rule bg-surface-alt text-ink-muted",
  held: "border-warning/40 bg-warning-soft text-ink font-semibold",
  off: "border-rule text-ink-subtle line-through",
};

/** A row's steps as a small strip of chips (dumb: lib/brain/view.ts planSteps / liveSteps say what). */
function StepStrip({ steps, title }: { steps: Step[]; title?: string }) {
  if (!steps.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1" title={title}>
      {steps.map((s) => (
        <span key={s.label} className={cx("rounded border px-1.5 py-px text-[10.5px] leading-4 whitespace-nowrap", STEP_TONE[s.tone])}>
          {s.label}
        </span>
      ))}
    </div>
  );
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
  if (r.sample_state === "failed") return { text: "Held for you", tone: "text-warning font-semibold" };
  if (r.sample_state === "waiting" || r.sample_state === "building") return { text: "Sample site first", tone: "text-ink" };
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
  followUps = 0,
  samples = false,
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
  /** Review step: the follow-ups chosen and whether sample websites are built at Approve (for each row's steps). */
  followUps?: number;
  samples?: boolean;
}) {
  const now = new Date();
  const shown = readOnly && !preview ? rows.filter((r) => r.approved) : rows;
  const ticks = !readOnly && !preview;
  // The lead whose Email window is open.
  const [emailFor, setEmailFor] = useState<string | null>(null);
  const open = emailFor ? rows.find((r) => r.lead_id === emailFor) : undefined;
  // The lead whose AI analysis window is open (30 Nov 2026: in the row it made every row too tall).
  const [analysisFor, setAnalysisFor] = useState<string | null>(null);
  const analysed = analysisFor ? rows.find((r) => r.lead_id === analysisFor) : undefined;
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
                  {(() => {
                    const labels = reasonLabels(r);
                    if (!labels.length) return null;
                    return (
                      <div className="mt-1 flex max-w-[260px] flex-wrap gap-1 font-normal" title={r.reason}>
                        {labels.map((l) => (
                          <span key={l} className="rounded bg-surface-alt px-1.5 py-px text-[10.5px] leading-4 text-ink-muted">
                            {l}
                          </span>
                        ))}
                      </div>
                    );
                  })()}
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
                    <>
                      <span className={prog.tone}>{prog.text}</span>
                      <StepStrip steps={liveSteps(r, now)} title={r.sample_state === "failed" ? (r.sample_note ?? undefined) : undefined} />
                      {r.sample_state === "failed" && r.sample_note && !r.outcome && <p className="mt-0.5 max-w-[260px] text-[11px] text-ink-muted">{r.sample_note}</p>}
                    </>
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
                  {ticks && on && (
                    <StepStrip
                      steps={planSteps(
                        p.channels.filter((c) => r.allowed_channels.includes(c) && !(c === "call" && !!p.emailKey)),
                        { offer: p.offer, demoUrl: r.demo_url, followUps, samples },
                      )}
                    />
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
                <td className="px-2 py-2 whitespace-nowrap">
                  <button type="button" className="font-semibold text-action hover:underline" onClick={() => setAnalysisFor(r.lead_id)} aria-label={`View the AI analysis of ${r.business_name}`}>
                    View
                  </button>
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
      {analysed && <AnalysisWindow businessName={analysed.business_name} score={analysed.score ?? null} reason={analysed.reason} standardRule={analysed.source === "default"} onClose={() => setAnalysisFor(null)} />}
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
