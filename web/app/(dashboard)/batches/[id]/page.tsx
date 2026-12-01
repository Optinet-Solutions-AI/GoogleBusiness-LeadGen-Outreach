/**
 * (dashboard)/batches/[id]/page.tsx — Batch detail.
 *
 * 4 stat cards, a stage funnel, and searchable / filterable / sortable / paged
 * lead tables (qualified + rejected) for this batch.
 */

import { fetchOutreachMarks } from "@/lib/leads/outreach-marks-load";
import { TestBatchToggle } from "@/components/batches/TestBatchToggle";
import Link from "next/link";
import { Download } from "lucide-react";
import { notFound } from "next/navigation";
import { safeDb, isDbConfigured } from "@/lib/safe-db";
import { REJECTION_REASON_LABEL } from "@/lib/filters";
import { StatusChip } from "@/components/StatusChip";
import { StageFunnel } from "@/components/StageFunnel";
import { FunnelChart, type FunnelStage } from "@/components/FunnelChart";
import { StatCard } from "@/components/StatCard";
import { loadAnalytics } from "@/lib/analytics";
import { BatchProgressPoller } from "@/components/BatchProgressPoller";
import { RerunButton } from "@/components/RerunButton";
import { BatchEmailButton } from "@/components/batches/BatchEmailButton";
import { ScoreBatchButton } from "@/components/batches/ScoreBatchButton";
import { AutoEmailBanner } from "@/components/batches/AutoEmailBanner";
import { BatchControls } from "@/components/BatchControls";
import { reapStuckBatches } from "@/lib/pipeline/reap-stuck";
import { fetchSignals } from "@/lib/lead-signal-data";
import { fetchWebsiteVerdicts } from "@/lib/leads/website-verdicts";
import { fetchLeadScores } from "@/lib/leads/lead-score-load";
import { BatchLeadsTable, RejectedLeadsTable, type BatchLead } from "@/components/BatchLeadsTables";
import { AutopilotTab } from "@/components/batches/AutopilotTab";
import { HandOverButton } from "@/components/batches/HandOverButton";
import { missionsForBatches } from "@/lib/brain/batch-missions";
import { ACTIVE_MISSION, handOverRefusal, missionStage, needsOperator } from "@/lib/brain/merge";

export const dynamic = "force-dynamic";

interface Batch {
  id: string;
  niche: string;
  city: string;
  status: string;
  limit: number | null;
  template_slug: string;
  scraper: string;
  scraped_count: number | null;
  rejected_count: number | null;
  rejection_reasons: Record<string, number> | null;
  updated_at: string;
  stop_requested?: string | null;
  resume_from?: string | null;
  last_error?: string | null;
  notices?: { level?: string; text?: string }[] | null;
}

/** Statuses whose leads are worth showing (a paused or cancelled batch keeps what it found). */
const HAS_RESULTS = new Set(["done", "paused", "cancelled"]);


export default async function BatchDetailPage({
  params,
  searchParams = {},
}: {
  params: { id: string };
  /** ?tab=autopilot opens the Autopilot section; ?handover=1 opens "Let Autopilot work this batch" (1 Dec 2026). */
  searchParams?: { tab?: string; handover?: string };
}) {
  if (!isDbConfigured()) {
    return (
      <div className="bg-surface border border-rule rounded-lg p-12 text-center">
        <h1 className="editorial-head text-ink text-xl mb-2">Supabase not configured</h1>
        <p className="text-[13px] text-ink-muted">
          Set SUPABASE_URL + SUPABASE_SERVICE_KEY in Vercel to load batch detail.
        </p>
      </div>
    );
  }

  // Self-heal a stuck 'running' row (dead scrape process) before we read it,
  // so the page never shows a phantom "running" that will never finish.
  await reapStuckBatches({ id: params.id }).catch(() => {});

  const batch = await safeDb<Batch | null>(async (db) => {
    const { data } = await db.from("batches").select("*").eq("id", params.id).single();
    return data as Batch | null;
  }, null);
  if (!batch) notFound();

  const allLeads = await safeDb<BatchLead[]>(
    async (db) => {
      const { data } = await db
        .from("leads")
        .select(
          "id,business_name,address,stage,email,demo_url,last_error,created_at,place_id," +
            "qualified,rejection_reason,category,rating,review_count,has_website,phone," +
            "website_url,website_kind,business_status,is_service_area_only,is_franchise_flagged,language_code," +
            "category_off_niche,primary_offer,needs_improvement,website_score,call_segment,verification_status,contact_page_url," +
            "lifecycle_stage,inbox_status,reply_category,call_status,seq_status,seq_next_step_at,next_follow_up_at",
        )
        .eq("batch_id", params.id)
        .order("created_at", { ascending: false });
      return (data ?? []) as unknown as BatchLead[];
    },
    [],
  );

  // Signal columns come from a separate query so a DB without migration 049 still renders.
  const [signals, verdicts, scores, marks] = await Promise.all([
    fetchSignals({ batchId: params.id }),
    fetchWebsiteVerdicts({ batchId: params.id }),
    fetchLeadScores({ batchId: params.id }),
    // What we already sent each lead, for "what happens next" (1 Dec 2026).
    fetchOutreachMarks(allLeads.filter((l) => l.qualified !== false).map((l) => l.id)),
  ]);
  for (const l of allLeads) {
    const m = marks.get(l.id);
    if (m) l.outreach = m;
  }
  if (signals.size) {
    for (const l of allLeads) {
      const sg = signals.get(l.id);
      if (sg) Object.assign(l, sg);
    }
  }
  // The AI website check's verdict for the website badge (migration 069; none before it).
  for (const l of allLeads) (l as { website_ai?: unknown }).website_ai = verdicts.get(l.id) ?? null;
  // The OpenAI lead score for the Score column (migration 076; none before it).
  for (const l of allLeads) l.score_ai = scores.get(l.id) ?? null;

  const qualifiedLeads = allLeads.filter((l) => l.qualified !== false);
  const rejectedLeads = allLeads.filter((l) => l.qualified === false);

  const counts: Record<string, number> = {};
  for (const lead of qualifiedLeads) counts[lead.stage] = (counts[lead.stage] ?? 0) + 1;

  const qualified = qualifiedLeads.length;
  const scraped = batch.scraped_count ?? qualifiedLeads.length;
  const rejected = batch.rejected_count ?? rejectedLeads.length;
  const deployed = (counts.deployed ?? 0) + (counts.outreached ?? 0) + (counts.replied ?? 0) +
                   (counts.meeting_booked ?? 0) + (counts.meeting_done ?? 0) +
                   (counts.improved ?? 0) + (counts.handed_over ?? 0) + (counts.closed_won ?? 0);
  const replies = counts.replied ?? 0;
  const allRejected = scraped > 0 && qualified === 0;
  const leads = qualifiedLeads;

  // SMS + email conversion funnel for this batch.
  const voice = await loadAnalytics(params.id);
  const voiceByKey = new Map(voice.funnel.map((s) => [s.key, s] as const));
  const voiceStages: FunnelStage[] = (
    [
      ["leads",    "/leads"],
      ["texted",   "/inbox"],
      ["clicked",  "/inbox"],
      ["finished", "/inbox"],
    ] as const
  ).map(([key, href]) => {
    const step = voiceByKey.get(key) ?? { key, label: key, count: 0 };
    return { key, label: step.label, count: step.count, href };
  });

  // Autopilot on this batch (1 Dec 2026): the newest mission, its stage, and whether it can be handed over again.
  const mission = (await missionsForBatches([batch.id])).get(batch.id) ?? null;
  const missionActive = !!mission && ACTIVE_MISSION.includes(mission.latest.status);
  const handOver = handOverRefusal({ batchStatus: batch.status, activeMission: missionActive, emailBusy: null });

  return (
    <div className="space-y-6">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <nav className="flex items-center text-[11px] font-mono uppercase tracking-[0.14em] text-ink-subtle mb-2">
            <Link href="/batches" className="hover:text-ink transition-colors">Lead Finder</Link>
            <span className="mx-2">/</span>
            <span className="text-ink-muted">{batch.id.slice(0, 8)}</span>
          </nav>
          <h1 className="editorial-head text-ink text-[32px] md:text-[36px] leading-none capitalize">
            {batch.niche}{" "}
            <span className="text-ink-subtle font-normal">/</span>{" "}
            <span className="text-ink-muted font-normal">{batch.city}</span>
          </h1>
          {mission && (
            <p className="mt-2 text-[12px] text-ink-muted">
              <span className="mr-2 inline-flex rounded-full border border-action/30 bg-action/10 px-2 py-0.5 text-[11px] font-semibold text-action">Autopilot</span>
              {missionStage(mission.latest.status).label}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <StatusChip status={batch.status} />
          <a
            href={`/api/batches/${batch.id}/export`}
            title="Download every lead in this search as a CSV file (rejected leads are marked)"
            className="inline-flex items-center gap-1.5 rounded-md border border-rule bg-surface px-3 py-1.5 text-[13px] font-medium text-ink-muted hover:text-ink hover:bg-surface-alt transition-colors"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </a>
          {batch.status === "done" && <BatchEmailButton batchId={batch.id} />}
          {batch.status === "done" && (
            <HandOverButton batchId={batch.id} leads={qualified} refusal={handOver} openOnLoad={searchParams.handover === "1"} />
          )}
          {(batch.status === "done" || batch.status === "cancelled") && <ScoreBatchButton batchId={batch.id} />}
          <BatchControls id={batch.id} status={batch.status} stopRequested={batch.stop_requested ?? null} />
          {/* The Test label (migration 085): shown once the column exists. */}
          {typeof (batch as { is_test?: unknown }).is_test === "boolean" && (
            <TestBatchToggle batchId={batch.id} isTest={(batch as { is_test?: boolean }).is_test === true} />
          )}
          {batch.status !== "paused" && <RerunButton id={batch.id} />}
        </div>
      </header>

      {mission && (
        <AutopilotTab
          jobId={mission.latest.jobId}
          stage={missionStage(mission.latest.status).label}
          open={searchParams.tab === "autopilot" || needsOperator(mission.latest.status) || missionActive}
          earlier={mission.earlier.map((e) => ({ jobId: e.jobId, stage: missionStage(e.status).label, notice: e.notice, createdAt: e.createdAt }))}
        />
      )}

      {batch.status === "running" && (
        <BatchProgressPoller batchId={batch.id} startedAt={batch.updated_at} />
      )}

      <AutoEmailBanner
        batchId={batch.id}
        state={(batch as { auto_email_state?: string | null }).auto_email_state ?? null}
        at={(batch as { auto_email_at?: string | null }).auto_email_at ?? null}
        note={(batch as { auto_email_note?: string | null }).auto_email_note ?? null}
        campaignId={(batch as { auto_email_campaign_id?: string | null }).auto_email_campaign_id ?? null}
      />

      {batch.status === "queued" && (
        <div className="rounded bg-surface-alt border border-rule px-4 py-3 text-[13px] text-ink-muted">
          Queued. Click <span className="font-semibold text-ink">Re-run</span> above to start the scrape.
        </div>
      )}

      {batch.status === "paused" && (
        <div className="rounded bg-warning-soft border border-warning/30 px-4 py-3 text-[13px] text-warning">
          {batch.resume_from === "enrich"
            ? "Paused after the scrape. The leads below are saved; Resume finishes checking them (no new scrape, no cost)."
            : "Paused before it started. Resume puts it back in the queue."}
        </div>
      )}

      {batch.status === "cancelled" && (
        <div className="rounded bg-surface-alt border border-rule px-4 py-3 text-[13px] text-ink-muted">
          Cancelled. Any leads it found before stopping are below.
        </div>
      )}

      {batch.status === "failed" && (
        <div className="rounded bg-urgent-soft border border-urgent/30 px-4 py-3 text-[13px] text-urgent">
          <p className="font-bold mb-1">This search failed.</p>
          {batch.last_error && <p className="mb-1 break-words">{batch.last_error}</p>}
          <p>
            Fix the cause, then click <span className="font-semibold">Re-run</span> above to retry.
          </p>
        </div>
      )}

      {(batch.notices ?? [])
        .filter((n) => typeof n?.text === "string" && n.text)
        .map((n, i) => (
          <div
            key={i}
            role="status"
            className={
              n.level === "warning"
                ? "rounded bg-warning-soft border border-warning/30 px-4 py-3 text-[13px] text-ink"
                : "rounded bg-surface-alt border border-rule px-4 py-3 text-[13px] text-ink-muted"
            }
          >
            {n.level === "warning" && <span className="font-semibold text-warning">Heads-up: </span>}
            {n.text}
          </div>
        ))}

      {HAS_RESULTS.has(batch.status) && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Scraped" value={scraped} hint={`${batch.limit ?? 0} requested`} />
            <StatCard
              label="Qualified"
              value={qualified}
              emphasis
              hint={scraped > 0 ? `${Math.round((qualified / scraped) * 100)}% pass rate` : undefined}
              hintTone={allRejected ? "warning" : "neutral"}
            />
            <StatCard
              label="Deployed"
              value={deployed}
              emphasis
              hint={qualified > 0 ? `${Math.round((deployed / qualified) * 100)}% live` : undefined}
            />
            <StatCard
              label="Replies"
              value={replies}
              hint={deployed > 0 ? `${((replies / deployed) * 100).toFixed(1)}% rate` : undefined}
              hintTone="positive"
            />
          </div>

          {allRejected && (
            <RejectionBreakdown
              niche={batch.niche}
              scraped={scraped}
              reasons={batch.rejection_reasons ?? {}}
            />
          )}

          {qualified > 0 && <StageFunnel counts={counts} />}

          {qualified > 0 && (
            <section className="space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="eyebrow">Outreach funnel</span>
                <Link href="/analytics" className="text-[11.5px] text-action hover:underline">
                  Full analytics →
                </Link>
              </div>
              <FunnelChart
                stages={voiceStages}
                title="Text → click → form"
                caption={
                  voice.is_empty
                    ? "no messages sent yet — ready to track"
                    : `${voice.rates.overall ?? 0}% lead→finished`
                }
              />
            </section>
          )}
        </>
      )}

      {qualified > 0 && (
        <section>
          <div className="flex items-center justify-between border-b border-rule pb-2 mb-4">
            <div className="flex space-x-6">
              <button className="text-[13px] font-semibold text-action border-b-2 border-action pb-2 px-1">
                All leads ({qualified})
              </button>
              {(counts.needs_email ?? 0) > 0 && (
                <span className="text-[13px] text-ink-muted pb-2 px-1">
                  Needs email ({counts.needs_email})
                </span>
              )}
              {replies > 0 && (
                <span className="text-[13px] text-ink-muted pb-2 px-1">Replied ({replies})</span>
              )}
              {(counts.dead ?? 0) > 0 && (
                <span className="text-[13px] text-ink-muted pb-2 px-1">Dead ({counts.dead})</span>
              )}
            </div>
          </div>

          <BatchLeadsTable leads={leads} />
        </section>
      )}

      {HAS_RESULTS.has(batch.status) && rejectedLeads.length > 0 && (
        <RejectedLeadsSection leads={rejectedLeads} />
      )}
    </div>
  );
}

function RejectedLeadsSection({ leads }: { leads: BatchLead[] }) {
  return (
    <section>
      <div className="flex items-center justify-between border-b border-rule pb-2 mb-4">
        <div>
          <h2 className="text-[14px] font-semibold text-ink">
            Rejected leads ({leads.length})
          </h2>
          <p className="text-[11px] text-ink-muted mt-0.5">
            These leads were scraped but didn&apos;t pass the qualifier filter. Skim them to sanity-check what got cut.
          </p>
        </div>
      </div>
      <RejectedLeadsTable leads={leads} />
    </section>
  );
}

function RejectionBreakdown({
  niche,
  scraped,
  reasons,
}: {
  niche: string;
  scraped: number;
  reasons: Record<string, number>;
}) {
  const sorted = Object.entries(reasons)
    .filter(([, n]) => n > 0)
    .sort(([, a], [, b]) => b - a);

  const dominant = sorted[0]?.[0];
  let suggestion: React.ReactNode;
  if (dominant === "has_website") {
    suggestion = (
      <>
        Almost every result already has a real website. Try a less-saturated market:
        a niche with more solo operators (<span className="font-semibold">mobile mechanic, pool cleaning, pressure washing, lawn care, mobile dog grooming</span>)
        OR a smaller suburb (<span className="font-semibold">Round Rock, Pflugerville, Cedar Park, San Marcos</span>).
      </>
    );
  } else if (dominant === "low_rating") {
    suggestion = (
      <>
        Too many low-rated businesses. Either the city has poor service quality, or you may want to lower MIN_RATING further in{" "}
        <code className="font-mono text-[12px] bg-warning-soft px-1 py-0.5 rounded">web/lib/filters.ts</code>.
      </>
    );
  } else if (dominant === "few_reviews") {
    suggestion = (
      <>Most results don&apos;t have enough reviews. The market may be very new, or these may be auto-generated dummy listings. Try a different city.</>
    );
  } else if (dominant === "no_phone") {
    suggestion = <>Many results lack a phone — usually means digital-only or dummy listings. Try a different niche/city.</>;
  } else if (dominant === "category_mismatch") {
    suggestion = <>Google&apos;s category strings don&apos;t match your niche query. Try the exact term Google uses (e.g. &quot;Plumber&quot; instead of &quot;plumbing&quot;).</>;
  } else {
    suggestion = <>Try a different niche or city.</>;
  }

  return (
    <div className="rounded bg-warning-soft border border-warning/30 px-4 py-3 text-[13px] text-warning leading-relaxed space-y-2">
      <p className="font-bold">
        Scraped {scraped} {niche}s, but every one was filtered out.
      </p>
      <p>The scraper is working — these are the reasons each lead was rejected:</p>
      <ul className="bg-warning/10 rounded p-2 space-y-1">
        {sorted.map(([key, count]) => (
          <li key={key} className="flex justify-between font-mono text-[12px]">
            <span>{REJECTION_REASON_LABEL[key] ?? key}</span>
            <span className="font-bold">{count}</span>
          </li>
        ))}
      </ul>
      <p className="text-[12px]">
        <span className="font-semibold">Suggestion: </span>
        {suggestion}
      </p>
    </div>
  );
}
