/**
 * brain/JobView.tsx — one Brain job, from the questions to the running numbers.
 *
 * Inputs:  job id; GET /api/brain/jobs/:id (with the files it used: "Using: …", 27 Nov 2026) (polled while it searches / judges / runs)
 * Outputs: asking → the missing question, the batch list or the settings as choices (PATCH refine / start) ·
 *          searching / planning → a progress line · review → the plan table + Approve ticked / Cancel ·
 *          running / paused / done → progress, "needs a person", Pause / Resume / Cancel / Raise budget (POST control);
 *          since 1 Dec 2026 the gap mission's rule, the sample websites being built, and the leads held because their
 *          sample failed with "Try again" / "Send without a sample" (POST control sample_retry / sample_skip)
 * Used by: components/brain/BrainClient.tsx
 *
 * Dumb: every rule (what may be ticked, the budget check, the gates) is the server's; this renders and posts.
 */
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ClipboardList, Loader2, Mail, Pause, PhoneCall, Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/toast-store";
import { fetchJson } from "@/lib/fetch-json";
import type { JobSettings, JobStatus } from "@/lib/brain/rules";
import type { JobSetup } from "@/lib/brain/setup";
import { cx } from "@/lib/cx";
import { ProgressSteps } from "@/components/ProgressSteps";
import type { Progress } from "@/lib/progress";
import { releasePlan } from "@/lib/brain/send-now";
import { allSelected, approvePayload, approveSummary, earlyControl, selectAll, switchChannel, initialPicks, isLive, isWorking, planTotals, progressOf, spendText, statusText, stepOf, type RowPick } from "@/lib/brain/view";
import { Stepper } from "./Stepper";
import { SetupCard } from "./SetupCard";
import { PlanTable, offerLabel, type TableRow } from "./PlanTable";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { InfoTip } from "@/components/ui/InfoTip";
import { attachmentsLine, type AttachmentNote } from "@/lib/brain/attachments";
import { gapDef } from "@/lib/brain/gaps";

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
  /** The Offer box's lists while the plan is reviewed (the same as Send email's). */
  offers?: { ready: { key: string; label: string }[]; saved: { key: string; label: string; serviceKey?: string | null }[] };
  /** Test mode is on: every send goes to the test list instead of the business (28 Nov 2026). */
  testMode?: boolean;
  /** Test mode's daily cap per test inbox (TEST_INBOX_DAILY_CAP). */
  testCap?: number;
  /** Sample websites are built at Approve (migration 084), while the plan is reviewed. */
  samples?: boolean;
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

/** How to contact the leads, chosen on the plan (Meny, 27 Nov 2026: "show me the leads first"). Autopilot paces itself:
 *  no "how many a day" boxes since 30 Nov 2026 (the job's own numbers are used). */
type PlanContact = Pick<JobSettings, "channels" | "followUps">;
type Ch = keyof JobSettings["channels"];

const CHANNELS: { key: Ch; label: string; Icon: typeof Mail }[] = [
  { key: "email", label: "Email", Icon: Mail },
  { key: "form", label: "Contact form", Icon: ClipboardList },
  { key: "call", label: "AI call", Icon: PhoneCall },
];

function PlanToolbar({
  value,
  busy,
  all,
  onChange,
  onSelectAll,
}: {
  value: PlanContact;
  busy: boolean;
  all: boolean;
  onChange: (v: PlanContact, changed: Ch | null) => void;
  onSelectAll: (on: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule pt-3 text-[13px] text-ink">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Channels">
        {CHANNELS.map(({ key, label, Icon }) => {
          const on = value.channels[key];
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              disabled={busy}
              title={on ? `${label} is on: click to switch it off for every lead` : `${label} is off: click to bring back Autopilot's picks`}
              onClick={() => onChange({ ...value, channels: { ...value.channels, [key]: !on } }, key)}
              className={cx(
                "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold transition-colors",
                on ? "border-action bg-action/10 text-action" : "border-rule text-ink-subtle line-through hover:border-rule-strong",
              )}
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              {label}
            </button>
          );
        })}
      </div>
      <label className="flex items-center gap-1.5">
        <span className="text-[12px] font-semibold">Follow-ups</span>
        <select
          value={value.followUps}
          disabled={busy}
          onChange={(e) => onChange({ ...value, followUps: Number(e.target.value) as PlanContact["followUps"] }, null)}
          className="h-7 rounded-md border border-rule-strong bg-white px-1.5 text-[12px]"
          aria-label="Follow-up emails if they don't reply"
        >
          <option value={0}>None</option>
          <option value={1}>1 (day 4)</option>
          <option value={2}>2 (day 4, 8)</option>
          <option value={3}>3 (day 4, 8, 12)</option>
        </select>
      </label>
      <button type="button" className="ml-auto text-[12px] font-semibold text-action hover:underline disabled:opacity-50" disabled={busy} onClick={() => onSelectAll(!all)}>
        {all ? "Unselect all" : "Select all"}
      </button>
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
  // Approve asks first, with a summary of what will go out (30 Nov 2026).
  const [confirming, setConfirming] = useState(false);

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
        setContact({ channels: { ...st.channels }, followUps: st.followUps });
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

  if (error) return <p className="rounded-lg border border-urgent/30 bg-urgent-soft px-3 py-2 text-[12px] text-ink">{error}</p>;
  if (!data) return <p className="flex items-center gap-2 text-[13px] text-ink-muted"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>;
  const { job } = data;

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
        <Stepper step={stepOf(job.status, { planned: data.rows.length > 0, approved: !!job.approved_at })} working={isWorking(job.status) && !data.progress?.paused} stopped={job.status === "cancelled" || job.status === "failed"} />
        {(job.status !== "asking" || job.attachments?.length) && (
          <p className="text-[12px] text-ink-muted">
            {job.status !== "asking" && spendText(job)}
            {job.status !== "asking" && job.attachments?.length ? " · " : ""}
            {job.attachments?.length ? attachmentsLine(job.attachments) : null}
          </p>
        )}
        {gapDef(job.settings.gap) && (
          <p className="text-[12px] text-ink">
            <span className="font-semibold">{gapDef(job.settings.gap)!.label}:</span> {gapDef(job.settings.gap)!.keeps}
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
          <p className="text-[13px] font-semibold text-ink">Which search should I work?</p>
          {data.candidates.length ? (
            <div className="flex gap-2">
              <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className={`${INPUT} flex-1`} aria-label="Batch">
                <option value="">Pick a finished search…</option>
                {data.candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <Button onClick={() => void post("", "PATCH", { action: "refine", batchId })} loading={busy} disabled={busy || !batchId}>
                Use this search
              </Button>
            </div>
          ) : (
            <p className="text-[12px] text-ink-muted">There is no finished search yet. Ask me to find new leads instead.</p>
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
          <div className={BOX}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-ink">
                <span>
                  <span className="font-semibold">Plan:</span> {totals.leads} to contact ({totals.emails} emails · {totals.forms} contact forms · {totals.calls} calls), {totals.skipped} left out.
                </span>
                <InfoTip label="How the plan runs">
                  <span className="block">Nothing is sent until you approve. A call only goes out for a lead whose phone box stays ticked.</span>
                  <span className="mt-1 block">Order per lead: day 0 the email and the contact form, day 2 the AI call, then any follow-up emails. Everything stops for a lead as soon as they reply.</span>
                  <span className="mt-1 block">
                    Autopilot paces itself: up to {job.settings.perDay.emails} emails, {job.settings.perDay.forms} contact forms and {job.settings.perDay.calls} calls a day.
                  </span>
                </InfoTip>
              </p>
              <div className="flex flex-none items-center gap-1">
                <Button onClick={() => setConfirming(true)} loading={busy} disabled={busy || !totals.leads}>
                  Approve ({totals.leads})
                </Button>
                <button
                  type="button"
                  className={TEXT_BUTTON}
                  disabled={busy}
                  onClick={() => window.confirm("Cancel this mission? Nothing was sent.") && void post("/control", "POST", { action: "cancel" }, "Mission cancelled.")}
                >
                  Cancel
                </button>
              </div>
            </div>
            {contact && (
              <PlanToolbar
                value={contact}
                busy={busy}
                all={allSelected(data.rows, picks)}
                onChange={(next, changed) => {
                  setContact(next);
                  if (changed) setPicks((cur) => switchChannel(cur, original, changed, next.channels[changed]));
                }}
                onSelectAll={(on) => setPicks((cur) => selectAll(data.rows, cur, on))}
              />
            )}
          </div>
          {(() => {
            const sum = approveSummary(data.rows, picks, { followUps: contact?.followUps ?? job.settings.followUps, perDay: job.settings.perDay, samples: !!data.samples }, offerLabel);
            return (
              <ConfirmModal
                open={confirming}
                title={sum.title}
                confirm="Approve and start"
                cancel="Back to the plan"
                busy={busy}
                onCancel={() => setConfirming(false)}
                onConfirm={() =>
                  void post("/approve", "POST", { rows: approvePayload(data.rows, picks), ...(contact ? { settings: contact } : {}) }, "Approved. It runs by itself now.").then((d) => {
                    setConfirming(false);
                    // Approve's answer counts the leads waiting for their sample (the GET's `samples` is a switch).
                    const raw: unknown = (d as Record<string, unknown> | null)?.samples;
                    const n = typeof raw === "number" ? raw : 0;
                    if (n > 0) toast.success(`Building ${n} sample website${n === 1 ? "" : "s"} first: ${n === 1 ? "its email waits" : "their emails wait"} for ${n === 1 ? "it" : "them"}.`);
                  })
                }
              >
                <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-ink">
                  {sum.lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
                <p className="mt-2 text-[12px] text-ink-muted">Nothing has been sent yet. After this it runs by itself; you can pause or cancel at any time.</p>
              </ConfirmModal>
            );
          })()}
          <PlanTable
            rows={data.rows}
            picks={picks}
            onPick={(id, p) => setPicks((cur) => ({ ...cur, [id]: p }))}
            readOnly={false}
            allSelected={allSelected(data.rows, picks)}
            onSelectAll={(on) => setPicks((cur) => selectAll(data.rows, cur, on))}
            jobId={job.id}
            savedTemplates={data.offers?.saved ?? []}
            followUps={contact?.followUps ?? job.settings.followUps}
            samples={!!data.samples}
          />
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
            {progress.samplesBuilding > 0 && (
              <p className="text-[12px] text-ink-muted">
                Building {progress.samplesBuilding} sample website{progress.samplesBuilding === 1 ? "" : "s"}: {progress.samplesBuilding === 1 ? "that lead's" : "those leads'"} first email and contact form wait for it and include the link.
              </p>
            )}
            {progress.samplesHeld > 0 && (
              <div className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-[12px] text-ink">
                <p className="font-semibold">Sample site failed — held ({progress.samplesHeld}): nothing is sent to {progress.samplesHeld === 1 ? "this lead" : "these leads"} until you choose.</p>
                <ul className="mt-1 space-y-1.5">
                  {data.rows.filter((r) => r.approved && !r.outcome && r.sample_state === "failed").map((r) => (
                    <li key={r.lead_id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link href={`/leads/${r.lead_id}`} target="_blank" className="font-semibold text-action hover:underline">
                        {r.business_name}
                      </Link>
                      <span className="min-w-0 flex-1 text-ink-muted">{r.sample_note ?? "The build failed."}</span>
                      <button
                        type="button"
                        className="font-semibold text-action hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => void post("/control", "POST", { action: "sample_retry", leadId: r.lead_id }).then((d) => d && toast.success(String(d.message ?? "Trying again.")))}
                      >
                        Try again
                      </button>
                      <button
                        type="button"
                        className="font-semibold text-ink-muted hover:text-ink hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() =>
                          window.confirm(`Send to ${r.business_name} without a sample website? The usual email goes out, with no link.`) &&
                          void post("/control", "POST", { action: "sample_skip", leadId: r.lead_id }).then((d) => d && toast.success(String(d.message ?? "Sending without a sample.")))
                        }
                      >
                        Send without a sample
                      </button>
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
