"use client";

/**
 * batches/DescribeBox.tsx — "Describe it instead" on Batches (merged Batches + Autopilot, 1 Dec 2026): say the search
 * in words (or attach a list / brief, or press a gap button) and the Find leads form opens filled in. Nothing starts
 * from here.
 *
 * Inputs:  the operator's words, files, a gap button; POST /api/brain/jobs { command, gap? } (multipart with files):
 *          the server reads the words (about 0.1¢) and keeps a draft mission (briefs read, list rows held there)
 * Outputs: the Find leads form (NewBatchModal) with `prefill`; "work the X batch" → that batch's hand-over window;
 *          a plain reply when the words aren't a search
 * Used by: components/NewBatchButton.tsx (the "Describe it" side panel, `bare`)
 *
 * Dumb: what the words mean is decided on the server (lib/brain/command.ts) and in lib/brain/merge.ts prefillFromAsk.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { fetchJson } from "@/lib/fetch-json";
import { cx } from "@/lib/cx";
import { GAPS, type GapKey } from "@/lib/brain/gaps";
import { prefillFromAsk } from "@/lib/brain/merge";
import type { Ask } from "@/lib/brain/command";
import type { AttachmentNote } from "@/lib/brain/attachments";
import { NICHE_OPTIONS } from "@/lib/data/niches";
import { Composer } from "@/components/brain/Composer";
import { NewBatchModal, type FindLeadsPrefill } from "@/components/NewBatchModal";

type Created =
  | { kind: "reply"; text: string }
  | {
      kind: "job";
      job: { id: string; intent: "find_and_work" | "work_batch" | "work_list"; ask: Ask; batch_id: string | null; attachments?: AttachmentNote[] | null };
      candidates?: { id: string; label: string }[];
    };

const NICHES = NICHE_OPTIONS.map((n) => n.value);

/** `bare`: inside the "Describe it" side panel (1 Dec 2026): no card or heading, the gap buttons folded away. */
export function DescribeBox({ bare = false }: { bare?: boolean } = {}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [gap, setGap] = useState<GapKey | null>(null);
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [pick, setPick] = useState<{ id: string; label: string }[] | null>(null);
  const [prefill, setPrefill] = useState<FindLeadsPrefill | null>(null);

  // Awaited before moving on, so the batch page never sees the draft as a mission at work (review fix).
  const cancelDraft = (id: string) =>
    fetchJson(`/api/brain/jobs/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel_draft" }) });

  async function send(command: string, files: File[]): Promise<boolean> {
    if (sending) return false;
    setSending(true);
    setReply(null);
    setPick(null);
    let init: RequestInit;
    if (files.length) {
      const form = new FormData();
      form.append("command", command);
      if (gap) form.append("gap", gap);
      for (const f of files) form.append("files", f, f.name);
      init = { method: "POST", body: form };
    } else {
      init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ command, ...(gap ? { gap } : {}) }) };
    }
    const r = await fetchJson<Created>("/api/brain/jobs", init);
    setSending(false);
    if (!r.success) {
      setReply(r.error);
      return false;
    }
    if (r.data.kind === "reply") {
      setReply(r.data.text);
      return true;
    }
    const { job } = r.data;
    if (job.intent === "work_batch") {
      // "Work the Austin dentists batch": the batch's own hand-over window (budget there), not the search form.
      await cancelDraft(job.id);
      if (job.batch_id) {
        router.push(`/batches/${job.batch_id}?handover=1`);
        return true;
      }
      setPick(r.data.candidates ?? []);
      setReply(r.data.candidates?.length ? "Which search should Autopilot work?" : "I couldn't find a finished search like that.");
      return true;
    }
    setPrefill({
      jobId: job.id,
      form: job.intent === "work_list" ? undefined : prefillFromAsk(job.ask, NICHES),
      gap,
      autopilot: true,
      attachments: job.attachments ?? null,
    });
    return true;
  }

  const gapOn = GAPS.find((g) => g.key === gap) ?? null;

  const gapButtons = (
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Find by gap">
        {!bare && <span className="text-[12px] font-semibold text-ink-muted">Find by gap:</span>}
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
                setText(g.command);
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
  );

  return (
    <section
      className={bare ? "space-y-3" : "mb-5 space-y-2.5 rounded-lg border border-rule bg-surface p-4"}
      aria-labelledby={bare ? undefined : "describe-it"}
    >
      {!bare && (
        <h2 id="describe-it" className="text-[14px] font-semibold text-ink">
          Describe it instead
        </h2>
      )}
      {bare && <p className="text-[12.5px] text-ink-muted">Say what you want in your own words. The Find leads form opens filled in; nothing starts until you press its button.</p>}
      {bare ? (
        <details className="rounded-lg border border-rule px-3 py-2" open={!!gap}>
          <summary className="cursor-pointer text-[12px] font-semibold text-ink-muted">Ready-made missions</summary>
          <div className="mt-2">{gapButtons}</div>
        </details>
      ) : (
        gapButtons
      )}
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
      <Composer sending={sending} placeholder={"e.g. “Get me 50 plumbers in Austin and work them”"} text={text} onText={setText} onSend={send} />
      {reply && <p className="rounded-lg border border-rule bg-surface-alt px-3 py-2 text-[13px] text-ink">{reply}</p>}
      {pick && pick.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {pick.map((b) => (
            <button key={b.id} type="button" className="btn btn-secondary btn-sm" onClick={() => router.push(`/batches/${b.id}?handover=1`)}>
              {b.label}
            </button>
          ))}
        </div>
      )}
      {prefill && (
        <NewBatchModal
          prefill={prefill}
          onClose={() => {
            setPrefill(null);
            setGap(null);
          }}
        />
      )}
    </section>
  );
}
