/**
 * (dashboard)/brain/page.tsx — the Brain: give it a job in plain words, approve its plan, and it sends by itself.
 *
 * Inputs:  the jobs (lib/brain/jobs.ts listJobs; says so when migration 074 isn't applied); ?job=<id> opens that
 *          mission (1 Dec 2026: "Needs you today" links straight to a mission; an unknown id shows the page as usual)
 * Outputs: the page shell around BrainClient (command box, jobs, the selected job)
 * Used by: route "/brain". Workflow: workflows/run_brain_job.md
 */
import { PageHeader } from "@/components/ui/PageHeader";
import { BrainClient, type JobListItem } from "@/components/brain/BrainClient";
import { MISSING_074, getJob, listJobs } from "@/lib/brain/jobs";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function BrainPage({ searchParams }: { searchParams?: { job?: string | string[] } }) {
  const { jobs, missing } = await listJobs().catch(() => ({ jobs: [], missing: false }));
  const asked = typeof searchParams?.job === "string" && UUID.test(searchParams.job) ? searchParams.job : null;
  // A mission older than the list's 50 still opens when it exists; anything else is ignored.
  const openJob = asked && !missing ? (jobs.some((j) => j.id === asked) ? asked : ((await getJob(asked).catch(() => null))?.id ?? null)) : null;
  return (
    <div>
      <PageHeader
        eyebrow="Outreach"
        title="Autopilot"
        subtitle="Give it a mission. It finds the leads, picks who to contact and shows you one plan to approve."
      />
      {missing ? (
        <p className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[13px] text-ink">{MISSING_074}</p>
      ) : (
        // Keyed on the mission asked for: following another ?job= link opens that one.
        <BrainClient key={openJob ?? "brain"} initialJobs={jobs as unknown as JobListItem[]} openJob={openJob} />
      )}
    </div>
  );
}
