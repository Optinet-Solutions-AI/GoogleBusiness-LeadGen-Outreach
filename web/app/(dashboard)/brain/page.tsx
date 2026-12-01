/**
 * (dashboard)/brain/page.tsx — the old Autopilot address. Since 1 Dec 2026 Autopilot lives on Batches (one Find leads
 * place: docs/superpowers/specs/2026-12-01-batches-autopilot-merge-design.md), so this page only redirects.
 *
 * Inputs:  ?job=<id> (old links, Needs you's older links, bookmarks)
 * Outputs: a redirect: a mission with a batch → /batches/<batch>?tab=autopilot; a mission that never found anyone →
 *          /batches?note=stopped; anything else (no id, a bad id, an unknown mission) → /batches?mode=autopilot
 * Used by: route "/brain"
 */
import { redirect } from "next/navigation";
import { getJob } from "@/lib/brain/jobs";
import { brainRedirect } from "@/lib/brain/merge";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function BrainPage({ searchParams }: { searchParams?: { job?: string | string[] } }) {
  const asked = typeof searchParams?.job === "string" && UUID.test(searchParams.job) ? searchParams.job : null;
  const job = asked ? await getJob(asked).catch(() => null) : null;
  redirect(job ? brainRedirect({ id: job.id, batch_id: job.batch_id }).to : "/batches?mode=autopilot");
}
