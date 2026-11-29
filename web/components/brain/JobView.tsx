/**
 * brain/JobView.tsx — one Brain job, from the questions to the running numbers.
 *
 * Inputs:  job id; GET /api/brain/jobs/:id (with the files it used: "Using: …", 27 Nov 2026) (polled while it searches / judges / runs)
 * Outputs: asking → the missing question, the batch list or the settings as choices (PATCH refine / start) ·
 *          searching / planning → a progress line · review → the plan table + Approve ticked / Cancel ·
 *          running / paused / done → progress, "needs a person", Pause / Resume / Cancel / Raise budget (POST control)
 * Used by: components/brain/BrainClient.tsx
 *
 * Dumb: every rule (what may be ticked, the budget check, the gates) is the server's; this renders and posts.
 */
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/toast-store";
import { fetchJson } from "@/lib/fetch-json";
import { serviceEmail, isServiceKey } from "@/lib/email/service-templates";
import type { JobSettings, JobStatus } from "@/lib/brain/rules";
import type { JobSetup } from "@/lib/brain/setup";
import { cx } from "@/lib/cx";
import { ProgressSteps } from "@/components/ProgressSteps";
import type { Progress } from "@/lib/progress";
import { releasePlan } from "@/lib/brain/send-now";
import { approvePayload, earlyControl, switchChannel, initialPicks, isLive, isWorking, planTotals, progressOf, spendText, statusText, stepOf, type RowPick } from "@/lib/brain/view";
import { Stepper } from "./Stepper";
import { SetupCard } from "./SetupCard";
import { PlanTable, offerLabel, type TableRow } from "./PlanTable";
import { attachmentsLine, type AttachmentNote } from "@/lib/brain/attachments";

interface Job {
  id: string;
  command: string;
  intent: "find_and_work" | "work_batch" | "work_list";
  status: JobStatus;
  ask: { missing: string | null };
  settings: JobSettings;
  batch_id: string | null;
  spent_usd: number;
  notice: string | null;
  approved_at?: string | null;
  email_campaign_id?: string | null;
  /** The files sent with the job (migration 081); absent before it. */
  attachments?: AttachmentNote[] | null;
}
interface JobData {
  job: Job;
  /** The setup step's numbers and boxes (30 Nov 2026), once nothing is missing. */
  setup?: JobSetup;
  candidates?: { id: string; label: string }[];
  rows: TableRow[];
  /** Live steps while it searches / judges (migration 079); null without it. */
  progress?: Progress | null;
  /** When the search started, for the running clock. */
  workingSince?: string | null;
  /** Test mode is on: every send goes to the test list instead of the business (28 Nov 2026). */
  testMode?: boolean;
  /** Test mode's daily cap per test inbox (TEST_INBOX_DAILY_CAP). */
  testCap?: number;
}

const INPUT = "h-9 px-3 text-[13px] text-ink border border-rule-strong rounded-lg bg-white focus:ring-2 focus:ring-action/20 focus:border-action outline-none";
const BOX = "ap-rise rounded-lg border border-rule bg-surface p-4 space-y-3";
const ICON_BUTTON = "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rule bg-white text-ink transition-colors hover:border-rule-strong hover:bg-surface-alt disabled:opacity-50";
const TEXT_BUTTON = "inline-flex h-8 items-center rounded-lg px-2.5 text-[12px] font-semibold text-ink-muted transition-colors hover:bg-surface-alt hover:text-ink disabled:opacity-50";
const CHIP: Partial<Record<JobStatus, string>> = {
  review: "border-action/30 bg-action/10 text-action",
  running: "border-positive/30 bg-positive/10 text-positive",
  paused: "border-warning/40 bg-warning-soft text-ink",
  done: "border-rule bg-surface-alt text-ink-muted",
  cancelled: "border-rule bg-surface-alt text-ink-muted",
  failed: "border-urgent/30 bg-urgent-soft text-ink",
};

/** How to contact the leads, chosen on the plan (Meny, 27 Nov 2026: "show me the leads first"). */
type PlanContact = Pick<JobSettings, "channels" | "perDay" | "followUps">;
type Ch = keyof JobSettings["channels"];

function ContactPanel({ value, busy, onChange }: { value: PlanContact; busy: boolean; onChange: (v: PlanContact, changed: Ch | null) => void }) {
  const CH: { key: Ch; label: string }[] = [
    { key: "email", label: "Email" },
    { key: "form", label: "Contact form on their website" },
    { key: "call", label: "AI call (2 days later)" },
  ];
  const PD: { key: keyof PlanContact["perDay"]; label: string }[] = [
    { key: "emails", label: "emails" },
    { key: "forms", label: "contact forms" },
    { key: "calls", label: "calls" },
  ];
  return (
    <div className={BOX}>
      <p className="text-[13px] font-semibold text-ink">How to contact them</p>
      <div className="flex flex-wrap gap-4 text-[13px] text-ink">
        {CH.map((c) => (
          <label key={c.key} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={value.channels[c.key]}
              disabled={busy}
              onChange={(e) => onChange({ ...value, channels: { ...value.channels, [c.key]: e.target.checked } }, c.key)}
            />
            {c.label}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink">
        <span className="text-[12px] font-semibold">How many a day:</span>
        {PD.map((d) => (
          <label key={d.key} className="flex items-center gap-1">
            <input
              type="number"
              min={0}
              max={30}
              value={value.perDay[d.key]}
              disabled={busy}
              onChange={(e) => onChange({ ...value, perDay: { ...value.perDay, [d.key]: Number(e.target.value) || 0 } }, null)}
              className="h-8 w-16 rounded-md border border-rule-strong bg-white px-2"
            />
            {d.label}
          </label>
        ))}
      </div>
      <label className="flex items-center gap-2 text-[13px] text-ink">
        <span className="text-[12px] font-semibold">Follow-up emails if they don&apos;t reply:</span>
        <select
          value={value.followUps}
          disabled={busy}
          onChange={(e) => onChange({ ...value, followUps: Number(e.target.value) as PlanContact["followUps"] }, null)}
          className="h-8 rounded-md border border-rule-strong bg-white px-2"
        >
          <option value={0}>None</option>
          <option value={1}>1 (day 4)</option>
          <option value={2}>2 (day 4 and 8)</option>
          <option value={3}>3 (day 4, 8 and 12)</option>
        </select>
      </label>
      <p className="text-[11px] text-ink-muted">Switching a channel off here unticks it on every lead below; switching it back on restores my choice.</p>
    </div>
  );
}

export function JobView({ jobId, onChanged }: { jobId: string; onChanged: () => void }) {
  const [data, setData] = useState<JobData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picks, setPicks] = useState<Record<string, RowPick>>({});
  // The Brain's own choice per row, so ticking a channel back on restores it (Meny, 27 Nov 2026: channels on the plan).
  const [original, setOriginal] = useState<Record<string, RowPick>>({});
  const [contact, setContact] = useState<PlanContact | null>(null);
  const [answer, setAnswer] = useState("");
  const [batchId, setBatchId] = useState("");
  const [newBudget, setNewBudget] = useState("");

  const load = useCallback(async () => {
    const r = await fetchJson<JobData>(`/api/brain/jobs/${jobId}`);
    if (!r.success) return void setError(r.error);
    setError(null);
    setData((prev) => {
      // The ticks start from what the Brain decided; they are kept while the operator edits the plan.
      if (r.data.job.status === "review" && (prev?.job.status !== "review" || prev.job.id !== r.data.job.id)) {
        const start = initialPicks(r.data.rows);
        setPicks(start);
        setOriginal(start);
        const st = r.data.job.settings;
        setContact({ channels: { ...st.channels }, perDay: { ...st.perDay }, followUps: st.followUps });
      }
      if (prev && prev.job.status !== r.data.job.status) onChanged();
      return r.data;
    });
  }, [jobId, onChanged]);

  useEffect(() => {
    setData(null);
    setAnswer("");
    setBatchId("");
    void load();
  }, [load]);

  const status = data?.job.status;
  useEffect(() => {
    if (!status || !(isWorking(status) || status === "running")) return;
    const started = Date.now();
    const t = setInterval(() => {
      if (Date.now() - started > 30 * 60_000) return clearInterval(t);
      void load();
    }, isWorking(status) ? 5000 : 20000);
    return () => clearInterval(t);
  }, [status, load]);

  async function post(path: string, method: "PATCH" | "POST", body: unknown, okText?: string) {
    setBusy(true);
    const r = await fetchJson<Partial<JobData> & Record<string, unknown>>(`/api/brain/jobs/${jobId}${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!r.success) {
      toast.warning(r.error);
      return null;
    }
    if (okText) toast.success(okText);
    await load();
    onChanged();
    return r.data;
  }

  const totals = useMemo(() => (data ? planTotals(data.rows, picks) : null), [data, picks]);
  const progress = useMemo(() => (data ? progressOf(data.rows) : null), [data]);
  const offersUsed = useMemo(() => {
    if (!data) return [];
    const keys = new Set(data.rows.filter((r) => picks[r.lead_id]?.approved).map((r) => picks[r.lead_id]?.offer ?? r.offer).filter(Boolean) as string[]);
    return [...keys];
  }, [data, picks]);

  if (error) return <p className="rounded-lg border border-urgent/30 bg-urgent-soft px-3 py-2 text-[12px] text-ink">{error}</p>;
  if (!data) return <p className="flex items-center gap-2 text-[13px] text-ink-muted"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>;
  const { job } = data;
  const sample = data.rows.find((r) => picks[r.lead_id]?.approved)?.business_name ?? "the business";

  return (
    <section className="space-y-4" aria-label="Autopilot job">
      <header className="ap-rise space-y-3 rounded-lg border border-rule bg-surface p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="min-w-0 flex-1 text-[15px] font-semibold leading-snug text-ink">{job.command}</h2>
          <span className={cx("inline-flex flex-none items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold", CHIP[job.status] ?? "border-action/30 bg-action/10 text-action")}>
            {isWorking(job.status) && !data.progress?.paused && <span className="ap-pulse h-1.5 w-1.5 rounded-full bg-action" aria-hidden />}
            {statusText(job)}
          </span>
        </div>
        <Stepper step={stepOf(job.status)} working={isWorking(job.status) && !data.progress?.paused} stopped={job.status === "cancelled" || job.status === "failed"} />
        {(job.status !== "asking" || job.attachments?.length) && (
          <p className="text-[12px] text-ink-muted">
            {job.status !== "asking" && spendText(job)}
            {job.status !== "asking" && job.attachments?.length ? " · " : ""}
            {job.attachments?.length ? attachmentsLine(job.attachments) : null}
          </p>
        )}
        {job.notice && <p className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[12px] text-ink">{job.notice}</p>}
      </header>

      {job.status === "asking" && job.ask.missing && (
        <div className={BOX}>
          <p className="text-[13px] font-semibold text-ink">{job.ask.missing}</p>
          <div className="flex gap-2">
            <input value={answer} onChange={(e) => setAnswer(e.target.value)} className={`${INPUT} flex-1`} maxLength={200} aria-label="Your answer" />
            <Button onClick={() => void post("", "PATCH", { action: "refine", missing: answer })} loading={busy} disabled={busy || !answer.trim()}>
              Continue
            </Button>
          </div>
        </div>
      )}

      {job.status === "asking" && !job.ask.missing && data.candidates && (
        <div className={BOX}>
          <p className="text-[13px] font-semibold text-ink">Which batch should I work?</p>
          {data.candidates.length ? (
            <div className="flex gap-2">
              <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className={`${INPUT} flex-1`} aria-label="Batch">
                <option value="">Pick a finished batch…</option>
                {data.candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <Button onClick={() => void post("", "PATCH", { action: "refine", batchId })} loading={busy} disabled={busy || !batchId}>
                Use this batch
              </Button>
            </div>
          ) : (
            <p className="text-[12px] text-ink-muted">There is no finished batch yet. Ask me to find new leads instead.</p>
          )}
        </div>
      )}

      {job.status === "asking" && data.setup && (
        <SetupCard
          setup={data.setup}
          busy={busy}
          onStart={(settings) =>
            void post(
              "",
              "PATCH",
              { action: "start", settings },
              job.intent === "find_and_work" ? "Searching now. This takes a few minutes." : job.intent === "work_list" ? "Checking the list now. A long list can take a while." : "Picking the leads now.",
            )
          }
        />
      )}

      {isWorking(job.status) && (
        <div className="ap-rise rounded-lg border border-rule bg-surface-alt px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {data.progress ? (
                <ProgressSteps progress={data.progress} since={data.workingSince} clock />
              ) : (
                <p className="flex items-center gap-2 text-[13px] text-ink">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {job.status === "searching" ? "Finding businesses and checking each one." : "Picking the best leads: who to contact, which offer, which channels."}
                </p>
              )}
            </div>
            {earlyControl(job) && (
              <div className="flex flex-none items-center gap-1">
                {earlyControl(job) === "pause" ? (
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    aria-label="Pause"
                    title="Pause"
                    disabled={busy}
                    onClick={() =>
                      void post(
                        "/control",
                        "POST",
                        { action: "pause" },
                        job.status === "searching" ? "Pausing: the search finishes and is saved, then it waits for you." : "Paused. The leads picked so far are kept.",
                      )
                    }
                  >
                    <Pause className="h-4 w-4" strokeWidth={2} aria-hidden />
                  </button>
                ) : (
                  <button type="button" className={ICON_BUTTON} aria-label="Resume" title="Resume" disabled={busy} onClick={() => void post("/control", "POST", { action: "resume" }, "Carrying on.")}>
                    <Play className="h-4 w-4" strokeWidth={2} aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  className={TEXT_BUTTON}
                  disabled={busy}
                  onClick={() =>
                    window.confirm("Cancel this mission? Nothing was sent. A search stops and keeps what it found; nothing is contacted.") &&
                    void post("/control", "POST", { action: "cancel" }, "Mission cancelled.")
                  }
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
          <p className="mt-2 text-[11px] text-ink-muted">{data.progress?.paused ? "Waiting for you." : "Updates by itself. You can leave this page."}</p>
        </div>
      )}

      {job.status === "planning" && data.rows.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[12px] text-ink-muted">So far ({data.rows.length} decided). The full plan, with the boxes to tick, comes when every lead has been looked at.</p>
          <PlanTable rows={data.rows} picks={{}} onPick={() => undefined} readOnly preview />
        </div>
      )}

      {job.status === "review" && totals && (
        <>
          {contact && (
            <ContactPanel
              value={contact}
              busy={busy}
              onChange={(next, changed) => {
                setContact(next);
                if (changed) setPicks((cur) => switchChannel(cur, original, changed, next.channels[changed]));
              }}
            />
          )}
          <div className={BOX}>
            <p className="text-[13px] text-ink">
              <span className="font-semibold">My plan:</span> {totals.leads} to contact ({totals.emails} emails · {totals.forms} contact forms · {totals.calls} calls), {totals.skipped} left out.
              Nothing is sent until you approve. A call only goes out for a row whose phone box stays ticked.
            </p>
            <p className="text-[11px] text-ink-muted">
              Order per lead: day 0 the email and the contact form, day 2 the AI call, then any follow-up emails. Everything stops for a lead as soon as they reply.
            </p>
            {offersUsed.length > 0 && (
              <details className="text-[12px] text-ink">
                <summary className="cursor-pointer font-semibold text-action">View the emails</summary>
                <div className="mt-2 space-y-3">
                  {offersUsed.filter(isServiceKey).map((o) => {
                    const e = serviceEmail(o, { businessName: sample });
                    return (
                      <div key={o} className="rounded-md border border-rule p-2">
                        <p className="font-semibold">{offerLabel(o)}</p>
                        <p className="text-ink-muted">Subject: {e.subject}</p>
                        <p className="mt-1 whitespace-pre-line">{e.body}</p>
                      </div>
                    );
                  })}
                  <p className="text-[11px] text-ink-muted">Shown for {sample}; each lead gets its own details and the sender&rsquo;s name. If you kept a saved template as an offer&rsquo;s starting email, that one is sent instead.</p>
                </div>
              </details>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() =>
                  void post("/approve", "POST", { rows: approvePayload(data.rows, picks), ...(contact ? { settings: contact } : {}) }, "Approved. It runs by itself now.")
                }
                loading={busy}
                disabled={busy || !totals.leads}
              >
                Approve ticked ({totals.leads})
              </Button>
              <Button variant="ghost" onClick={() => window.confirm("Cancel this mission? Nothing was sent.") && void post("/control", "POST", { action: "cancel" }, "Mission cancelled.")} disabled={busy}>
                Cancel
              </Button>
            </div>
          </div>
          <PlanTable rows={data.rows} picks={picks} onPick={(id, p) => setPicks((cur) => ({ ...cur, [id]: p }))} readOnly={false} />
        </>
      )}

      {(isLive(job.status) || job.status === "done" || job.status === "cancelled") && progress && progress.leads > 0 && (
        <>
          <div className={BOX}>
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 flex-1 text-[13px] text-ink">
                <span className="font-semibold">{progress.leads} leads</span> · {progress.wins} replied (wins) · {progress.formsSent} contact forms sent · {progress.callsQueued} calls queued · {progress.stopped} stopped · {progress.open} still going
              </p>
              {isLive(job.status) && (
                <div className="flex flex-none items-center gap-1">
                  {job.status === "running" ? (
                    <button type="button" className={ICON_BUTTON} aria-label="Pause" title="Pause" disabled={busy} onClick={() => void post("/control", "POST", { action: "pause" }, "Paused. Emails, forms and new calls wait.")}>
                      <Pause className="h-4 w-4" strokeWidth={2} aria-hidden />
                    </button>
                  ) : (
                    <button type="button" className={ICON_BUTTON} aria-label="Resume" title="Resume" disabled={busy} onClick={() => void post("/control", "POST", { action: "resume" }, "Running again.")}>
                      <Play className="h-4 w-4" strokeWidth={2} aria-hidden />
                    </button>
                  )}
                  <button
                    type="button"
                    className={TEXT_BUTTON}
                    disabled={busy}
                    onClick={() =>
                      window.confirm("Cancel this mission? Nothing more is sent; what already went out stays in each lead's history.") &&
                      void post("/control", "POST", { action: "cancel" }, "Mission cancelled.")
                    }
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
            {progress.needsPerson > 0 && (
              <div className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-[12px] text-ink">
                <p className="font-semibold">Needs a person ({progress.needsPerson}): their contact form is protected or couldn&rsquo;t be filled.</p>
                <p>Open the lead, press Contact page, copy the message, send it on their site, then press &ldquo;I sent it myself&rdquo;.</p>
                <ul className="mt-1 list-disc pl-5">
                  {data.rows.filter((r) => r.approved && r.form_state === "needs_person").map((r) => (
                    <li key={r.lead_id}>
                      <Link href={`/leads/${r.lead_id}`} target="_blank" className="text-action hover:underline">
                        {r.business_name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {isLive(job.status) && (
              <div className="flex flex-wrap items-center gap-2">
                {job.status === "running" && (() => {
                  // "Send now" (29 Nov 2026): what is still waiting goes now, ignoring business hours and timezone.
                  const waiting = releasePlan(
                    data.rows.filter((r) => r.approved).map((r) => ({ ...r, first_touch_at: r.first_touch_at ?? null, call_due_at: r.call_due_at ?? null })),
                    new Date(),
                    !!data.testMode,
                  );
                  const total = waiting.emails.length + waiting.forms.length + waiting.calls.length;
                  if (!total) return null;
                  const parts = [`${waiting.emails.length} first email${waiting.emails.length === 1 ? "" : "s"}`, `${waiting.forms.length} contact form${waiting.forms.length === 1 ? "" : "s"}`];
                  if (data.testMode) parts.push(`${waiting.calls.length} AI call${waiting.calls.length === 1 ? "" : "s"} (Test mode: they ring the test phone)`);
                  return (
                    <Button
                      onClick={() =>
                        window.confirm(`Send now ignores the leads' business hours and timezone. Send ${parts.join(", ")} now?`) &&
                        void post("/control", "POST", { action: "send_now" }, "Sending now: emails and forms go out within a few minutes.")
                      }
                      disabled={busy}
                    >
                      Send now
                    </Button>
                  );
                })()}
                <span className="ml-auto inline-flex items-center gap-1.5 text-[12px] text-ink">
                  <input type="number" min={1} max={500} placeholder={`$${job.settings.budgetUsd}`} value={newBudget} onChange={(e) => setNewBudget(e.target.value)} className={`${INPUT} w-24`} aria-label="New budget in dollars" />
                  <Button size="sm" variant="secondary" onClick={() => void post("/control", "POST", { action: "raise_budget", budgetUsd: Number(newBudget) }, "Budget raised.").then(() => setNewBudget(""))} disabled={busy || !(Number(newBudget) > 0)}>
                    Raise budget
                  </Button>
                </span>
              </div>
            )}
          </div>
          <PlanTable rows={data.rows} picks={picks} onPick={() => undefined} readOnly />
        </>
      )}
    </section>
  );
}
