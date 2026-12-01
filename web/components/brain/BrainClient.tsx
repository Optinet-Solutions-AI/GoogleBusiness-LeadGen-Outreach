/**
 * brain/BrainClient.tsx — the Autopilot page: describe a mission in plain words, then follow it step by step.
 *
 * Inputs:  the missions loaded by the page (lib/brain/jobs.ts listJobs) and the one to open (/brain?job=<id>);
 *          POST /api/brain/jobs { command, gap? } as JSON, or multipart (command + gap + files) when files are attached
 *          (components/brain/Composer.tsx); the gap mission buttons (lib/brain/gaps.ts GAPS, 1 Dec 2026);
 *          GET /api/brain/jobs (after a change)
 * Outputs: with no mission open: the Describe step (the message box: text, files, voice). With one open: that mission
 *          (components/brain/JobView.tsx) and, top right, "+ New mission" (opens the box again, so more can be given
 *          while one runs) and the Library (components/brain/Library.tsx: every mission so far)
 * Used by: app/(dashboard)/brain/page.tsx
 *
 * Dumb: nothing is searched or sent from this component; a mission only starts from its own setup step.
 */
"use client";

import { useCallback, useState } from "react";
import { Menu, Plus, Rocket, X } from "lucide-react";
import { fetchJson } from "@/lib/fetch-json";
import type { JobStatus } from "@/lib/brain/rules";
import { InfoTip } from "@/components/ui/InfoTip";
import { cx } from "@/lib/cx";
import { GAPS, type GapKey } from "@/lib/brain/gaps";
import { JobView } from "./JobView";
import { Composer } from "./Composer";
import { Stepper } from "./Stepper";
import { Library } from "./Library";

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

const EXAMPLES = ["Get me 100 plumbers in Texas and work them", "Work the leads from the Austin dentists search"];
const TOP_BUTTON = "inline-flex h-8 items-center gap-1.5 rounded-lg border border-rule bg-white px-2.5 text-[12px] font-semibold text-ink transition-colors hover:border-rule-strong hover:bg-surface-alt";

export function BrainClient({ initialJobs, openJob = null }: { initialJobs: JobListItem[]; openJob?: string | null }) {
  const [jobs, setJobs] = useState<JobListItem[]>(initialJobs);
  const [libraryOpen, setLibraryOpen] = useState(false);
  // Every mission is listed, stopped and cancelled ones too (operator decision, 30 Nov 2026: a stopped mission carries
  // its reason, and it could not be opened again once the page was left; QA AP22).
  const library = jobs;
  // /brain?job=<id> opens that mission (1 Dec 2026: "Needs you today" links straight to it); the page checked it exists.
  const [selected, setSelected] = useState<string | null>(openJob ?? initialJobs.find((j) => !["done", "cancelled", "failed"].includes(j.status))?.id ?? null);
  // A gap mission's button (1 Dec 2026): its keep-only rule goes with the message.
  const [gap, setGap] = useState<GapKey | null>(null);
  // The message box is the whole page until a mission exists; after that it opens from "+ New mission".
  const [composing, setComposing] = useState(false);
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
      if (gap) form.append("gap", gap);
      for (const f of files) form.append("files", f, f.name);
      init = { method: "POST", body: form };
    } else {
      init = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: text, ...(gap ? { gap } : {}) }),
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
    setComposing(false);
    setGap(null);
    await refresh();
    return true;
  }

  const gapOn = GAPS.find((g) => g.key === gap) ?? null;

  const showComposer = !selected || composing;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end gap-2">
        {selected && !composing && (
          <button type="button" className={TOP_BUTTON} onClick={() => setComposing(true)}>
            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden /> New mission
          </button>
        )}
        <button type="button" className={TOP_BUTTON} onClick={() => setLibraryOpen(true)} aria-label={`Library (${library.length} missions)`} title="Library">
          <Menu className="h-4 w-4" strokeWidth={2} aria-hidden />
          <span className="hidden sm:inline">Library</span>
        </button>
      </div>

      {showComposer && (
        <section className="ap-rise space-y-3 rounded-lg border border-rule bg-surface p-4">
          {!selected && <Stepper step={0} />}
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="brain-command" className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
              <Rocket className="h-4 w-4 text-action" strokeWidth={2} aria-hidden /> What&rsquo;s the mission?
              <InfoTip label="What you can ask for">
                <span className="block font-semibold">Try one:</span>
                {EXAMPLES.map((ex) => (
                  <button key={ex} type="button" className="mt-1 block text-left text-action hover:underline" onClick={() => setCommand(ex)}>
                    &ldquo;{ex}&rdquo;
                  </button>
                ))}
                <span className="mt-2 block">+ attaches a list of businesses (CSV / Excel) or a brief (PDF, Word, text, image).</span>
                <span className="block">The mic lets you speak instead of typing.</span>
                <span className="block">Nothing is sent before you approve the plan.</span>
              </InfoTip>
            </label>
            {selected && composing && (
              <button type="button" onClick={() => setComposing(false)} aria-label="Close" className="rounded-md p-1 text-ink-muted hover:bg-surface-alt hover:text-ink">
                <X className="h-4 w-4" strokeWidth={2} aria-hidden />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ready-made missions">
            <span className="text-[12px] font-semibold text-ink-muted">Find by gap:</span>
            {GAPS.map((g) => {
              const on = gap === g.key;
              return (
                <button
                  key={g.key}
                  type="button"
                  aria-pressed={on}
                  disabled={sending}
                  title={g.keeps}
                  onClick={() => {
                    if (on) return setGap(null);
                    setGap(g.key);
                    setCommand(g.command);
                  }}
                  className={cx(
                    "h-7 rounded-full border px-2.5 text-[12px] font-semibold transition-colors",
                    on ? "border-action bg-action/10 text-action" : "border-rule text-ink-muted hover:border-rule-strong hover:text-ink",
                  )}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
          {gapOn && (
            <p className="flex items-start gap-2 rounded-lg border border-action/20 bg-action/5 px-3 py-2 text-[12px] text-ink">
              <span className="min-w-0 flex-1">
                {gapOn.keeps} Change the business type and the place, then send.{gapOn.needsWebsiteCheck ? " The AI website check is part of this mission." : ""}
              </span>
              <button type="button" onClick={() => setGap(null)} aria-label="Clear the mission" className="text-ink-muted hover:text-ink">
                <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              </button>
            </p>
          )}
          <Composer sending={sending} placeholder="Tell Autopilot what to find and who to reach…" text={command} onText={setCommand} onSend={give} />
          {reply && <p className="ap-rise rounded-lg border border-rule bg-surface-alt px-3 py-2 text-[13px] text-ink">{reply}</p>}
          {error && <p className="ap-rise rounded-lg border border-urgent/30 bg-urgent-soft px-3 py-2 text-[12px] text-ink">{error}</p>}
        </section>
      )}

      {selected ? <JobView key={selected} jobId={selected} onChanged={refresh} /> : null}

      <Library
        open={libraryOpen}
        items={library}
        selected={selected}
        onPick={(id) => {
          setSelected(id);
          setComposing(false);
          setLibraryOpen(false);
        }}
        onClose={() => setLibraryOpen(false)}
      />
    </div>
  );
}
