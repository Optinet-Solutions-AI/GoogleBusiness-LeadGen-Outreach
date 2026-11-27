/**
 * brain/BrainClient.tsx — the Brain page: tell it a job in plain words, see the Logs (its jobs), open one.
 *
 * Inputs:  the jobs loaded by the page (lib/brain/jobs.ts listJobs); POST /api/brain/jobs { command } as JSON, or
 *          multipart (command + files) when files are attached (components/brain/Composer.tsx, 27 Nov 2026);
 *          GET /api/brain/jobs (after a change)
 * Outputs: one box: the message box (text, files, voice; a reply for anything it can't do; a new job otherwise) and,
 *          folded under it, the Logs = the jobs with their status (stopped jobs and ones cancelled before Approve are left
 *          out: lib/brain/view.ts inLogs); below it the selected job (components/brain/JobView.tsx)
 * Used by: app/(dashboard)/brain/page.tsx
 *
 * Dumb: nothing is searched or sent from this component; a job only starts from its own questions.
 */
"use client";

import { useCallback, useState } from "react";
import { Brain, ChevronRight } from "lucide-react";
import { fetchJson } from "@/lib/fetch-json";
import { cx } from "@/lib/cx";
import { relativeTime } from "@/lib/format";
import type { JobStatus } from "@/lib/brain/rules";
import { inLogs, statusText } from "@/lib/brain/view";
import { JobView } from "./JobView";
import { Composer } from "./Composer";

export interface JobListItem {
  id: string;
  command: string;
  status: JobStatus;
  notice: string | null;
  spent_usd: number;
  settings: { budgetUsd: number };
  created_at: string;
  approved_at?: string | null;
}

const EXAMPLES = ["Get me 100 plumbers in Texas and work them", "Work the leads from the Austin dentists batch"];

export function BrainClient({ initialJobs }: { initialJobs: JobListItem[] }) {
  const [jobs, setJobs] = useState<JobListItem[]>(initialJobs);
  const [logsOpen, setLogsOpen] = useState(false);
  const logs = jobs.filter(inLogs);
  const [selected, setSelected] = useState<string | null>(initialJobs.find((j) => !["done", "cancelled", "failed"].includes(j.status))?.id ?? null);
  const [command, setCommand] = useState("");
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const r = await fetchJson<{ jobs: JobListItem[] }>("/api/brain/jobs");
    if (r.success) setJobs(r.data.jobs);
  }, []);

  /** Sends the message; true = it went through (the box clears), false = keep it to fix. */
  async function give(text: string, files: File[]): Promise<boolean> {
    if (sending) return false;
    setSending(true);
    setReply(null);
    setError(null);
    let init: RequestInit;
    if (files.length) {
      // Multipart: the browser sets the boundary itself, so no Content-Type here.
      const form = new FormData();
      form.append("command", text);
      for (const f of files) form.append("files", f, f.name);
      init = { method: "POST", body: form };
    } else {
      init = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: text }),
      };
    }
    const r = await fetchJson<{ kind: "reply"; text: string } | { kind: "job"; job: JobListItem }>("/api/brain/jobs", init);
    setSending(false);
    if (!r.success) {
      setError(r.error);
      return false;
    }
    if (r.data.kind === "reply") {
      setReply(r.data.text);
      return true;
    }
    setSelected(r.data.job.id);
    await refresh();
    return true;
  }

  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-rule bg-surface p-4 space-y-2">
        <label htmlFor="brain-command" className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          <Brain className="h-4 w-4" strokeWidth={2} aria-hidden /> What should I do?
        </label>
        <Composer sending={sending} placeholder={EXAMPLES[0]} text={command} onText={setCommand} onSend={give} />
        <p className="text-[11px] text-ink-muted">
          Try:{" "}
          {EXAMPLES.map((ex, i) => (
            <span key={ex}>
              {i > 0 && " · "}
              <button type="button" className="text-action hover:underline" onClick={() => setCommand(ex)}>
                {ex}
              </button>
            </span>
          ))}
          . Press + to attach a list of businesses (CSV / Excel) or a brief (PDF, Word, text, image), or the mic to speak. I ask a few settings first, then show
          you my plan. Nothing is sent before you approve it.
        </p>
        {reply && <p className="rounded-lg border border-rule bg-surface-alt px-3 py-2 text-[13px] text-ink">{reply}</p>}
        {error && <p className="rounded-lg border border-urgent/30 bg-urgent-soft px-3 py-2 text-[12px] text-ink">{error}</p>}

        <div className="border-t border-rule pt-2">
          <button
            type="button"
            onClick={() => setLogsOpen((o) => !o)}
            aria-expanded={logsOpen}
            className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted font-mono hover:text-ink"
          >
            <ChevronRight className={cx("h-3.5 w-3.5 transition-transform", logsOpen && "rotate-90")} strokeWidth={2.5} aria-hidden />
            Logs ({logs.length})
          </button>
          {logsOpen && (
            <div className="mt-1.5 max-h-72 space-y-1 overflow-y-auto">
              {!logs.length && <p className="text-[12px] text-ink-muted">No jobs yet.</p>}
              {logs.map((j) => (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => setSelected(j.id)}
                  className={cx(
                    "flex w-full items-baseline justify-between gap-3 rounded-md border px-3 py-1.5 text-left",
                    selected === j.id ? "border-action bg-action/5" : "border-transparent hover:bg-surface-alt",
                  )}
                >
                  <span className="truncate text-[13px] font-semibold text-ink">{j.command}</span>
                  <span className="shrink-0 text-[11px] text-ink-muted">
                    {statusText(j)} · {relativeTime(j.created_at)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {selected ? <JobView key={selected} jobId={selected} onChanged={refresh} /> : null}
    </div>
  );
}
