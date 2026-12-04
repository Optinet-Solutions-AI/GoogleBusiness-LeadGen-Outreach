/**
 * (dashboard)/analytics/page.tsx — Campaign analytics + monitoring.
 *
 * Inputs:  lib/analytics.loadAnalytics({ realOnly }) (all-time, qualified, non-test leads), lib/analytics/cost-per-reply-load.ts
 *          (the Cost per reply section: ?cpr=niche|city|offer&cprdays=30|90|all)
 * Outputs: a hierarchy that answers "what do I look at first?" — a headline hero
 *          (the few numbers that matter + the go/stop number), then the funnel,
 *          then conversion rates, health, and details.
 * Used by: route "/analytics"
 *
 * Counts every channel (email, contact form, AI call, DM, text); each lead counts once per step.
 */

import Link from "next/link";
import { isDbConfigured } from "@/lib/safe-db";
import { loadAnalytics } from "@/lib/analytics";
import { FunnelChart, type FunnelStage } from "@/components/FunnelChart";
import { StatCard } from "@/components/StatCard";
import { KpiBand } from "@/components/KpiBand";
import { loadKpis } from "@/lib/kpis-load";
import { loadCostPerReply } from "@/lib/analytics/cost-per-reply-load";
import type { GroupBy } from "@/lib/analytics/cost-per-reply";
import { ChannelLine } from "@/components/analytics/ChannelLine";
import { CostPerReply } from "@/components/analytics/CostPerReply";

export const dynamic = "force-dynamic";

// Funnel steps drawn in the chart (found → contacted → replied → interested → won).
const CHART_KEYS: { key: string; href: string }[] = [
  { key: "found",      href: "/leads" },
  { key: "contacted",  href: "/leads" },
  { key: "replied",    href: "/inbox" },
  { key: "interested", href: "/inbox" },
  { key: "won",        href: "/leads?stage=closed_won" },
];

function pct(v: number | null): string {
  return v === null ? "—" : `${v}%`;
}

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: { range?: string; from?: string; to?: string; cpr?: string; cprdays?: string };
}) {
  if (!isDbConfigured()) {
    return (
      <div className="bg-surface border border-rule rounded-lg p-12 text-center">
        <h1 className="editorial-head text-ink text-xl mb-2">Supabase not configured</h1>
        <p className="text-[13px] text-ink-muted">
          Set SUPABASE_URL + SUPABASE_SERVICE_KEY to load campaign analytics.
        </p>
      </div>
    );
  }

  // Cost per reply (27 Nov 2026): ?cpr=niche|city|offer, ?cprdays=30|90|all (default niche, 90 days).
  const cprGroup: GroupBy = searchParams.cpr === "city" || searchParams.cpr === "offer" ? searchParams.cpr : "niche";
  const cprDays = searchParams.cprdays === "30" || searchParams.cprdays === "all" ? searchParams.cprdays : "90";
  const [a, kpis, cprRows] = await Promise.all([
    loadAnalytics({ realOnly: true }),
    loadKpis({ range: searchParams.range, from: searchParams.from, to: searchParams.to }),
    loadCostPerReply(cprGroup, cprDays === "all" ? null : (Number(cprDays) as 30 | 90)),
  ]);
  const byKey = new Map(a.funnel.map((s) => [s.key, s]));
  const n = (key: string) => byKey.get(key)?.count ?? 0;

  const chartStages: FunnelStage[] = CHART_KEYS.map(({ key, href }) => {
    const step = byKey.get(key) ?? { key, label: key, count: 0 };
    return { key, label: step.label, count: step.count, href };
  });

  const costPerReply =
    a.cost.cost_per_reply_usd === null ? "—" : `$${a.cost.cost_per_reply_usd.toFixed(2)}`;

  return (
    <div className="space-y-6">
      <header>
        <p className="eyebrow mb-2">Outreach</p>
        <h1 className="editorial-head text-ink text-[32px] md:text-[36px] leading-none">
          Campaign analytics
        </h1>
        <p className="text-[13px] text-ink-muted mt-2">
          Start with the headline, then read the funnel top-to-bottom. Per-campaign numbers live on
          each <Link href="/campaigns" className="text-action hover:underline">campaign</Link>.
        </p>
      </header>

      <KpiBand kpis={kpis} />

      <CostPerReply
        rows={cprRows}
        groupBy={cprGroup}
        days={cprDays}
        params={{ range: searchParams.range, from: searchParams.from, to: searchParams.to }}
      />

      {/* ── 1. START HERE — the headline ───────────────────────────── */}
      <section className="bg-surface border border-rule rounded-lg p-6">
        <p className="eyebrow mb-4">Start here · how is outreach doing?</p>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-5">
          <Hero label="Contacted" value={n("contacted")} />
          <Hero label="Replied" value={n("replied")} sub="email, call or sample site" tone="positive" emphasis />
          <Hero
            label="Cost / reply"
            value={costPerReply}
            sub="← the go / stop number"
            tone="action"
            emphasis
          />
        </div>
        <p className="text-[12px] text-ink-muted mt-4 leading-relaxed">
          {a.is_empty ? (
            <>
              No outreach yet: emails, contact forms, AI calls and messages are counted the moment the
              first one goes out. Start from a{" "}
              <Link href="/campaigns" className="text-action hover:underline">campaign</Link>.
            </>
          ) : (
            <>
              Read these three first: how many you <span className="font-semibold text-ink">contacted</span>,
              how many <span className="font-semibold text-ink">replied</span>, and what each
              reply <span className="font-semibold text-ink">cost</span>. The two highlighted
              decide if it&apos;s working.
            </>
          )}
        </p>
      </section>

      {/* ── 2. THE FUNNEL — where do leads drop off? ───────────────── */}
      <section>
        <p className="eyebrow mb-3">Where do leads drop off?</p>
        <FunnelChart
          stages={chartStages}
          title="Conversion funnel · all time"
          caption={`${n("found").toLocaleString()} leads found`}
        />
        <ChannelLine channels={a.by_channel} />
      </section>

      {/* ── 3. IS IT CONVERTING? — the rates ───────────────────────── */}
      <section>
        <p className="eyebrow mb-1">Is it converting?</p>
        <p className="text-[12px] text-ink-muted mb-3">The % that survives each step. Higher is better.</p>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
          <StatCard label="Reply rate" value={pct(a.rates.reply)} hint="contacted → replied" emphasis hintTone="positive" />
          <StatCard label="Interested rate" value={pct(a.rates.interested)} hint="replied → interested" />
          <StatCard label="Win rate" value={pct(a.rates.win)} hint="found → won" />
        </div>
      </section>

      {/* ── 4. ANYTHING NEED ATTENTION? — health ───────────────────── */}
      <section>
        <p className="eyebrow mb-3">Anything need attention?</p>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
          <StatCard label="Suppressed" value={a.monitoring.suppressed} hint="DNC / opted-out" hintTone={a.monitoring.suppressed > 0 ? "warning" : "neutral"} />
        </div>
      </section>

      {/* ── 5. DETAILS — by offer + spend ──────────────────────────── */}
      <section className="space-y-3">
        <p className="eyebrow">Details</p>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-surface border border-rule rounded-lg overflow-auto max-h-[calc(100vh-13rem)]">
            <div className="px-4 py-3 border-b border-rule">
              <h2 className="eyebrow">Conversion by offer</h2>
            </div>
            <table className="w-full text-left">
              <thead className="bg-surface-alt border-b border-rule sticky top-0 z-20">
                <tr>
                  <Th>Offer</Th>
                  <Th className="text-right">Replied</Th>
                  <Th className="text-right">Won</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {a.by_offer.map((o) => (
                  <tr key={o.offer} className="hover:bg-surface-alt transition-colors">
                    <td className="px-4 py-2.5 text-[13px] font-medium text-ink">{o.label}</td>
                    <td className="px-4 py-2.5 mono-num text-[13px] text-ink text-right">{o.replied}</td>
                    <td className="px-4 py-2.5 mono-num text-[13px] text-positive text-right font-semibold">{o.won}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
          <StatCard label="Estimated spend" value={`$${a.cost.estimated_usd.toFixed(2)}`} hint="from search estimates" />
          <StatCard
            label="Actual spend"
            value={a.cost.actual_usd === null ? "—" : `$${a.cost.actual_usd.toFixed(2)}`}
            hint={a.cost.actual_usd === null ? "not tracked yet" : "all channels"}
          />
        </div>
      </section>
    </div>
  );
}

function Hero({
  label,
  value,
  sub,
  tone = "neutral",
  emphasis = false,
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: "neutral" | "positive" | "action";
  emphasis?: boolean;
}) {
  const valueColor =
    tone === "positive" ? "text-positive" : tone === "action" ? "text-action" : "text-ink";
  return (
    <div className={emphasis ? "rounded-lg bg-surface-alt p-4" : "p-4"}>
      <p className="text-label-caps text-ink-subtle uppercase mb-1">{label}</p>
      <p className={`editorial-number text-3xl md:text-4xl tabular-nums leading-none ${valueColor}`}>
        {typeof value === "number" ? value.toLocaleString() : value}
      </p>
      {sub && <p className="text-[11.5px] text-ink-muted mt-1.5">{sub}</p>}
    </div>
  );
}

function Th({ className = "", children }: { className?: string; children?: React.ReactNode }) {
  return (
    <th className={`px-4 py-3 text-label-caps text-ink-muted uppercase tracking-[0.18em] ${className}`}>
      {children}
    </th>
  );
}
