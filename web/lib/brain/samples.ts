/**
 * brain/samples.ts — Autopilot's sample websites (1 Dec 2026): which approved leads get one built before their first
 * email / contact form, the states a plan row goes through, and the demo link line. Pure (safe in client components).
 *
 * Inputs:  a plan row's offer, channels and sample state; whether the lead already has a demo site; now
 * Outputs: needsSample · holdsLead / awaitingRelease (the lead's first touch must wait) · buildStale · SAMPLE_TEXT ·
 *          buildFailText (a build error in plain words) · withDemoLink (adds the sample's link to wording that lacks it)
 * Used by: lib/brain/{approve,due,samples-run,runner,view}.ts, lib/campaigns/batch-email-plan.ts,
 *          components/brain/{JobView,PlanTable}.tsx
 *
 * Operator decisions (30 Nov / 1 Dec 2026): a lead offered "New website" or "Website redesign" that will get an email
 * or a contact form gets its sample site built first and the email carries the link; a build that fails HOLDS the lead
 * (never emailed) until the operator presses "Try again" or "Send without a sample". Calls are unchanged.
 *
 * brain_job_leads.sample_state (migration 084): null = no sample needed · waiting (to build) · building · built ·
 * failed (held: sample_note says why) · skipped (the operator chose "Send without a sample").
 */
import { readServiceKey } from "@/lib/email/service-templates";

export type SampleState = "waiting" | "building" | "built" | "failed" | "skipped";

/** The offers whose email shows the lead a sample website. */
export const SAMPLE_OFFERS: readonly string[] = ["website_build", "website_redesign"];

/** A build still "building" after this long died (the worker was stopped): it is marked failed, never left hanging. */
export const SAMPLE_STALE_MS = 30 * 60_000;

/** Does this approved lead get a sample site built before its first email / form? */
export function needsSample(o: { offer: string | null | undefined; channels: readonly string[]; demoUrl: string | null | undefined }): boolean {
  if (!o.offer || !SAMPLE_OFFERS.includes(o.offer)) return false;
  if (!o.channels.includes("email") && !o.channels.includes("form")) return false;
  return !(o.demoUrl ?? "").trim();
}

/** The sample isn't ready (or failed): the lead's email and contact form wait. */
export function holdsLead(state: string | null | undefined): boolean {
  return state === "waiting" || state === "building" || state === "failed";
}

/** Built (or sent without one) but not handed to the email / form schedule yet (no day 0 yet). */
export function awaitingRelease(row: { sample_state?: string | null; first_touch_at: string | null }): boolean {
  return (row.sample_state === "built" || row.sample_state === "skipped") && !row.first_touch_at;
}

/** Nothing about this lead can go out until its sample question is settled. */
export function sampleBlocks(row: { sample_state?: string | null; first_touch_at: string | null }): boolean {
  return holdsLead(row.sample_state) || awaitingRelease(row);
}

/** A build that has said "building" for too long. */
export function buildStale(row: { sample_state?: string | null; sample_at?: string | null }, now: number): boolean {
  if (row.sample_state !== "building") return false;
  const at = row.sample_at ? Date.parse(row.sample_at) : NaN;
  return !Number.isFinite(at) || now - at > SAMPLE_STALE_MS;
}

/** What the plan and the running view say for each state. */
export const SAMPLE_TEXT: Record<SampleState, string> = {
  waiting: "Sample site waiting",
  building: "Sample site building",
  built: "Sample site ready",
  failed: "Sample site failed — held",
  skipped: "Sent without a sample",
};

/** A build error in plain words (kept short: it is shown on the plan and in "Needs you today"). */
export function buildFailText(err: unknown): string {
  const raw = String(err instanceof Error ? err.message : err ?? "").replace(/\s+/g, " ").trim();
  if (/supports only|skipped/i.test(raw)) return "The website builder has no template for this kind of business.";
  if (/cloudflare|pages|deploy/i.test(raw)) return "The sample site couldn't be put online (Cloudflare). Try again later.";
  if (/gemini|genai|quota|429|rate/i.test(raw)) return "The AI that writes the site's text was busy or out of quota. Try again later.";
  if (/did(n't| not) finish|timed? ?out/i.test(raw)) return "The build didn't finish. Try again.";
  if (/lead not found|disappeared/i.test(raw)) return "The lead was removed.";
  return `The build failed${raw ? `: ${raw.slice(0, 160)}` : "."}`;
}

/** Wording written before the sample existed (an edited email, a saved template without the link): the link is
 *  added as one closing line, never anywhere else in the text. Unchanged when the link is already in it. */
/**
 * A released lead's email body: with the P.S. sample link, except the "ask first" version of a wording test
 * ("service:<offer>:ask"), which holds the link back until they say yes (review fix, 1 Dec 2026).
 */
export function releasedEmailBody(key: string, body: string, demoUrl: string | null | undefined): string {
  return readServiceKey(key)?.askFirst ? body : withDemoLink(body, demoUrl);
}

export function withDemoLink(body: string, demoUrl: string | null | undefined): string {
  const url = (demoUrl ?? "").trim();
  if (!url || body.includes(url)) return body;
  return `${body.trimEnd()}\n\nP.S. Here's the sample website we made for you: ${url}`;
}
