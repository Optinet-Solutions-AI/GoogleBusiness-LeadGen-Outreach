/**
 * brain/merge.ts — the rules of one Find leads place: Batches and Autopilot merged (1 Dec 2026). Pure.
 *
 * Inputs:  the Find leads form's fields, a mission's ask / status, a batch's state
 * Outputs: formToAsk · prefillFromAsk (Describe it instead → the form) · missionStage (the Mode chip / Status words) ·
 *          ACTIVE_MISSION · needsOperator · handOverRefusal ("Let Autopilot work this batch") · brainRedirect (old
 *          /brain links)
 * Used by: lib/brain/jobs.ts, lib/brain/batch-missions.ts, app/(dashboard)/batches/*, app/(dashboard)/brain/page.tsx,
 *          components/batches/*
 *
 * Spec: docs/superpowers/specs/2026-12-01-batches-autopilot-merge-design.md. The mission engine is unchanged; these
 * rules only decide what the merged screens show and where a mission starts from.
 */
import type { Ask } from "./command";
import { MAX_COUNT, type JobStatus } from "./rules";

/** What the Find leads form sends for an Autopilot search. */
export interface FormMission {
  niche: string;
  place: string;
  countryCode: string;
  count: number;
}

/** The form's search as a complete find-and-work ask (nothing left to ask: the form has every field). */
export function formToAsk(f: FormMission): Ask {
  const n = Math.floor(Number.isFinite(f.count) ? f.count : 1);
  return {
    intent: "find_and_work",
    niche: f.niche.trim(),
    place: f.place.trim(),
    countryCode: (f.countryCode.trim() || "us").toLowerCase(),
    count: Math.max(1, Math.min(MAX_COUNT, n)),
    batchHint: null,
    missing: null,
  };
}

/** What "Describe it instead" puts in the form: whatever the AI read; the rest is left empty to fill in. */
export interface FormPrefill {
  niche: string;
  /** Not one of the form's niches: goes in Category "Custom (type your own)". */
  custom: boolean;
  /** A city, or a state as typed ("Texas"): the City field takes free text. */
  place: string;
  countryCode: string;
  count: number | null;
}

export function prefillFromAsk(ask: Ask, knownNiches: readonly string[]): FormPrefill {
  const niche = (ask.niche ?? "").trim().toLowerCase();
  return {
    niche,
    custom: !!niche && !knownNiches.includes(niche),
    place: (ask.place ?? "").trim(),
    countryCode: (ask.countryCode ?? "").trim().toLowerCase() || "us",
    count: typeof ask.count === "number" && ask.count > 0 ? ask.count : null,
  };
}

export type StageTone = "act" | "pos" | "warn" | "neu" | "urg";

const STAGE: Record<JobStatus, { label: string; tone: StageTone }> = {
  asking: { label: "Setting up", tone: "neu" },
  searching: { label: "Finding businesses", tone: "act" },
  planning: { label: "Picking the best leads", tone: "act" },
  review: { label: "Ready for you", tone: "act" },
  running: { label: "Running", tone: "pos" },
  paused: { label: "Paused", tone: "warn" },
  done: { label: "Done", tone: "neu" },
  cancelled: { label: "Cancelled", tone: "neu" },
  failed: { label: "Stopped", tone: "urg" },
};

/** The words an Autopilot batch shows for its mission (the mission pill's words, one per status). */
export function missionStage(status: JobStatus): { label: string; tone: StageTone } {
  return STAGE[status] ?? STAGE.asking;
}

/** A mission still in play: a batch with one of these can't be handed to Autopilot again. */
export const ACTIVE_MISSION: readonly JobStatus[] = ["asking", "searching", "planning", "review", "running", "paused"];

/** The batch page opens on the Autopilot tab when the mission waits for a person. */
export function needsOperator(status: JobStatus): boolean {
  return status === "review" || status === "paused";
}

/** Why a batch can't be given to Autopilot now, or null when it can. */
export function handOverRefusal(i: { batchStatus: string; activeMission: boolean; emailBusy: string | null }): string | null {
  if (i.batchStatus !== "done") return "Only a finished search can be handed to Autopilot.";
  if (i.activeMission) return "Autopilot is already working this batch.";
  if (i.emailBusy) return i.emailBusy;
  return null;
}

export const STOPPED_NOTE = "That mission stopped before it found any businesses.";

/** Where an old /brain link lands now. */
export function brainRedirect(job: { id: string; batch_id: string | null } | null): { to: string; note: string | null } {
  if (!job) return { to: "/batches", note: null };
  if (!job.batch_id) return { to: "/batches?note=stopped", note: STOPPED_NOTE };
  return { to: `/batches/${job.batch_id}?tab=autopilot`, note: null };
}
