/**
 * (dashboard)/campaigns/[id]/page.tsx — Campaign detail: member queue + metrics strip.
 *
 * Inputs:  call_campaigns row + campaign_leads joined to leads via safeDb;
 *          loadCampaignAnalytics(id) for funnel/stats; loadCallPanel(id) for AI-call campaigns
 * Outputs: header + metrics strip + funnel + queue table
 * Used by: route "/campaigns/[id]"
 */

import Link from "next/link";
import { CampaignQueueTable, type QueueLead } from "@/components/CampaignQueueTable";
import { notFound } from "next/navigation";
import { isDbConfigured, safeDb } from "@/lib/safe-db";
import { loadCampaignAnalytics } from "@/lib/analytics";
import { StatCard } from "@/components/StatCard";
import { FunnelChart, type FunnelStage } from "@/components/FunnelChart";
import { CampaignStatusActions } from "@/components/CampaignStatusActions";
import { EmailCampaignControls } from "@/components/EmailCampaignControls";
import { CallCampaignControls } from "@/components/CallCampaignControls";
import { loadCallPanel } from "@/lib/calls/load-call-panel";
import { CampaignEmailPreview } from "@/components/CampaignEmailPreview";
import { resolveSegment, type CallSegment } from "@/lib/segment";
import { asSeqStyle } from "@/lib/email/sequence-templates";
import { fmtInTz } from "@/lib/format";
import { nextSlot, type SendWindow } from "@/lib/campaigns/send-window";

export const dynamic = "force-dynamic";

// ── DB row shapes ─────────────────────────────────────────────────────────────

interface Campaign {
  id: string;
  name: string;
  channel: string | null;
  source: string;
  segment: string | null;
  country_code: string | null;
  category: string | null;
  batch_id: string | null;
  target_count: number | null;
  call_days: number[] | null;
  call_start_hour: number | null;
  call_end_hour: number | null;
  timezone: string | null;
  sender_email: string | null;
  copy_overrides: Record<string, { subject?: string | null; body?: string | null }> | null;
  copy_style: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}


// ── Funnel keys for the chart ─────────────────────────────────────────────────

const CHART_KEYS: { key: string; href: string }[] = [
  { key: "found",      href: "/leads" },
  { key: "contacted",  href: "/leads" },
  { key: "replied",    href: "/inbox" },
  { key: "interested", href: "/inbox" },
  { key: "won",        href: "/leads?stage=closed_won" },
];

// ── Membership status sort order ──────────────────────────────────────────────

const STATUS_ORDER: Record<string, number> = {
  pending:    0,
  called:     1,
  interested: 2,
  done:       3,
  skipped:    4,
};

function membershipOrder(s: string): number {
  return STATUS_ORDER[s] ?? 99;
}

// ── Helpers ───────────────────────────────────────────────────────────────────


/** Human-readable schedule window string, e.g. "Mon–Fri 9:00–20:00 America/New_York" */
function scheduleLabel(c: Campaign): string {
  const days = (() => {
    const d = c.call_days ?? [1, 2, 3, 4, 5];
    const sorted = [...d].sort((a, b) => a - b);
    const DAY = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
    if (sorted.length === 5 && sorted.join(",") === "1,2,3,4,5") return "Mon–Fri";
    if (sorted.length === 7) return "Every day";
    return sorted.map((n) => DAY[(n - 1) % 7] ?? `${n}`).join(", ");
  })();
  const hours =
    c.call_start_hour !== null && c.call_end_hour !== null
      ? `${c.call_start_hour}:00–${c.call_end_hour}:00`
      : null;
  return [days, hours, c.timezone].filter(Boolean).join(" · ");
}

/** Build the SendWindow used by the scheduler from a campaign row. */
function windowOf(c: Campaign): SendWindow {
  return {
    tz: c.timezone ?? "America/New_York",
    days: c.call_days ?? [1, 2, 3, 4, 5],
    startHour: c.call_start_hour ?? 9,
    endHour: c.call_end_hour ?? 20,
  };
}

/** "Mon, Jun 30, 9:14 AM EDT" — an instant rendered in the campaign's timezone. */

/** Projected send date per step (Day 0/4/8/12), each pushed into the next valid
 *  window slot — the same math the scheduler uses, so the dates are real. */
function projectStepDates(c: Campaign, now: Date): Record<number, string> {
  const w = windowOf(c);
  const OFFSET_DAYS: Record<number, number> = { 1: 0, 2: 4, 3: 8, 4: 12 };
  const out: Record<number, string> = {};
  for (const step of [1, 2, 3, 4]) {
    const after = new Date(now.getTime() + OFFSET_DAYS[step] * 86_400_000);
    out[step] = fmtInTz(nextSlot({ after, window: w, seed: c.id }), w.tz);
  }
  return out;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function CampaignDetailPage({ params }: { params: { id: string } }) {
  if (!isDbConfigured()) {
    return (
      <div className="bg-surface border border-rule rounded-lg p-12 text-center">
        <h1 className="editorial-head text-ink text-xl mb-2">Supabase not configured</h1>
        <p className="text-[13px] text-ink-muted">
          Set SUPABASE_URL + SUPABASE_SERVICE_KEY to load campaign detail.
        </p>
      </div>
    );
  }

  // Campaign, members, analytics + mailboxes are all keyed on the campaign id —
  // fetch them together instead of in a waterfall. Mailboxes is cheap; fetched
  // unconditionally and only used when the channel is email.
  type RawMember = { status: string; leads: unknown };
  const [campaign, rawMembers, a, mailboxes] = await Promise.all([
    safeDb<Campaign | null>(async (db) => {
      const { data } = await db.from("call_campaigns").select("*").eq("id", params.id).single();
      return data as Campaign | null;
    }, null),
    safeDb<RawMember[]>(async (db) => {
      const { data } = await db
        .from("campaign_leads")
        .select(
          "status,leads(id,business_name,address,country_code,category,phone,stage," +
            "call_segment,primary_offer,needs_improvement,website_score," +
            "website_kind,demo_url,business_status,is_service_area_only,is_franchise_flagged," +
            "category_off_niche,updated_at,seq_status,seq_step,seq_next_step_at)",
        )
        .eq("campaign_id", params.id)
        .limit(2000);
      return (data ?? []) as unknown as RawMember[];
    }, [] as RawMember[]),
    loadCampaignAnalytics(params.id),
    safeDb<{ email: string; from_name: string | null }[]>(async (db) => {
      const { data } = await db
        .from("email_accounts")
        .select("email,from_name")
        .eq("status", "active")
        .not("smtp_host", "is", null)
        .order("created_at", { ascending: true });
      return (data ?? []) as { email: string; from_name: string | null }[];
    }, []),
  ]);
  if (!campaign) notFound();
  // AI-call campaigns: Voizo readiness (a status check, no call placed) + call results.
  const callPanel = campaign.channel === "call" ? await loadCallPanel(campaign.id) : null;

  // Flatten membership rows; guard for null leads (referential integrity edge case)
  const leads: QueueLead[] = (rawMembers as unknown as Array<{ status: string; leads: Record<string, unknown> | null }>)
    .filter((r) => r.leads !== null)
    .map((r) => ({
      ...(r.leads as Omit<QueueLead, "membership_status">),
      membership_status: r.status,
    }));

  // Sort: pending first (active work), then done/skipped
  leads.sort((a, b) => membershipOrder(a.membership_status) - membershipOrder(b.membership_status));

  // Projected send schedule (real window math) — so the operator sees WHEN each
  // email actually goes out, not just the window rules.
  const stepDates = projectStepDates(campaign, new Date());

  // Analytics (fetched above, in parallel)
  const byKey = new Map(a.funnel.map((s) => [s.key, s]));
  const chartStages: FunnelStage[] = CHART_KEYS.map(({ key, href }) => {
    const step = byKey.get(key) ?? { key, label: key, count: 0 };
    return { key, label: step.label, count: step.count, href };
  });

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div>
          <nav className="flex items-center text-[11px] font-mono uppercase tracking-[0.14em] text-ink-subtle mb-2">
            <Link href="/campaigns" className="hover:text-ink transition-colors">
              Campaigns
            </Link>
            <span className="mx-2">/</span>
            <span className="text-ink-muted">{campaign.id.slice(0, 8)}</span>
          </nav>
          <h1 className="editorial-head text-ink text-[32px] md:text-[36px] leading-none">
            {campaign.name}
          </h1>
          <p className="text-[12px] text-ink-subtle font-mono mt-1">{scheduleLabel(campaign)}</p>
        </div>
        <div className="flex items-center gap-3 md:mt-1">
          <CampaignStatusActions id={campaign.id} status={campaign.status} />
        </div>
      </header>

      {campaign.channel === "email" && (
        <EmailCampaignControls
          campaignId={campaign.id}
          campaignName={campaign.name}
          status={campaign.status}
          mailboxes={mailboxes}
          firstSendLabel={stepDates[1]}
        />
      )}

      {callPanel && <CallCampaignControls data={callPanel} status={campaign.status} />}

      {campaign.channel === "email" && (
        <CampaignEmailPreview
          segment={
            (campaign.segment as CallSegment | null) ??
            (leads[0] ? resolveSegment(leads[0]) : "no_website")
          }
          sample={{
            business_name: leads[0]?.business_name ?? "Sample Business",
            demo_url: leads[0]?.demo_url ?? null,
          }}
          overrides={campaign.copy_overrides}
          stepDates={stepDates}
          style={asSeqStyle(campaign.copy_style)}
        />
      )}

      {/* Metrics strip */}
      <section>
        <p className="eyebrow mb-3">Campaign metrics</p>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Found"
            value={byKey.get("found")?.count ?? leads.length}
            hint="in campaign"
          />
          <StatCard
            label="Contacted"
            value={byKey.get("contacted")?.count ?? 0}
            emphasis
            hint={(() => {
              const total = byKey.get("found")?.count ?? leads.length;
              const contacted = byKey.get("contacted")?.count ?? 0;
              return total > 0 ? `${Math.round((contacted / total) * 100)}% of leads` : undefined;
            })()}
          />
          <StatCard
            label="Replied"
            value={byKey.get("replied")?.count ?? 0}
          />
          <StatCard
            label="Won"
            value={byKey.get("won")?.count ?? 0}
            hintTone="positive"
            hint={byKey.get("won")?.count ? "closed won" : undefined}
          />
        </div>
      </section>

      {/* Funnel chart */}
      {!a.is_empty && (
        <FunnelChart
          stages={chartStages}
          title="Conversion funnel"
          caption={`${a.rates.reply ?? 0}% replied`}
        />
      )}
      {a.is_empty && leads.length > 0 && (
        <div className="rounded bg-action-soft border border-action/30 px-4 py-3 text-[13px] text-action">
          <span className="font-bold">Nothing sent yet.</span>{" "}
          Launch the campaign or start an outreach sequence to begin tracking.
        </div>
      )}

      {/* Queue table */}
      <section className="bg-surface border border-rule rounded-lg">
        <div className="px-4 py-3 border-b border-rule flex items-center gap-2">
          <h2 className="eyebrow">Lead queue</h2>
          <span className="ml-auto mono-num text-[11px] bg-surface-alt px-2 py-0.5 rounded text-ink-muted">
            {leads.length}
          </span>
        </div>

        <div className="p-3">
          <CampaignQueueTable leads={leads} tz={campaign.timezone} />
        </div>
      </section>
    </div>
  );
}
