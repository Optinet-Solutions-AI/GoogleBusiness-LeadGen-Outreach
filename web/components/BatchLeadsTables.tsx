"use client";

/**
 * BatchLeadsTables.tsx — the two lead tables on a batch's detail page.
 *
 * Inputs:  qualified + rejected lead rows for one batch (from the server page).
 * Outputs: <BatchLeadsTable> (search, stage/email/demo/error filters, sort, paging,
 *          row → lead page) and <RejectedLeadsTable> (search, reason/category/
 *          website filters, sort, paging).
 * Used by: app/(dashboard)/batches/[id]/page.tsx
 */

import { displayName } from "@/lib/business-name";
import type { OutreachMark } from "@/lib/leads/outreach-marks";
import type { NextLead, TagLead } from "@/lib/leads/lead-tags";
import { LeadTags } from "@/components/leads/LeadTags";
import { useRouter } from "next/navigation";
import { ScoreChip } from "@/components/leads/ScoreChip";
import type { ScoreSummary } from "@/lib/leads/lead-score";
import Link from "next/link";
import { ChevronRight, ExternalLink } from "lucide-react";
import { DataTable, type DataColumn } from "@/components/ui/DataTable";
import { LeadBadges, type WebsiteKind } from "@/components/LeadBadges";
import type { VerdictSummary } from "@/lib/leads/website-review";
import { StageChip, stageLabel, stageOrder } from "@/components/StageChip";
import { googleProfileUrl } from "@/lib/google";
import { REJECTION_REASON_LABEL } from "@/lib/filters";
import { SIGNAL_FILTER_OPTIONS, signalSummary, type SignalFields } from "@/lib/lead-signal";
import { previewHref } from "@/lib/sample-site/preview-link";

export interface BatchLead extends SignalFields {
  id: string;
  business_name: string;
  address: string | null;
  stage: string;
  email: string | null;
  demo_url: string | null;
  last_error: string | null;
  created_at: string;
  qualified: boolean | null;
  rejection_reason: string | null;
  category: string | null;
  rating: number | null;
  review_count: number | null;
  has_website: boolean | null;
  phone: string | null;
  website_url: string | null;
  website_kind: WebsiteKind | null;
  business_status: "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY" | null;
  is_service_area_only: boolean | null;
  is_franchise_flagged: boolean | null;
  category_off_niche: boolean | null;
  language_code: string | null;
  primary_offer: "build_website" | "improve_website" | "voice_agent" | null;
  needs_improvement: boolean | null;
  /** AI website check verdict for the badge (lib/leads/website-verdicts.ts); absent before migration 069. */
  website_ai?: VerdictSummary | null;
  website_score: number | null;
  call_segment: string | null;
  place_id: string | null;
  /** The OpenAI lead score (lib/leads/lead-score-load.ts); absent before migration 076 or when not scored. */
  score_ai?: ScoreSummary | null;
  /** For the lead labels (components/leads/LeadTags.tsx). */
  verification_status?: string | null;
  contact_page_url?: string | null;
  /** For "what happens next". */
  lifecycle_stage?: string | null;
  inbox_status?: string | null;
  reply_category?: string | null;
  call_status?: string | null;
  seq_status?: string | null;
  seq_next_step_at?: string | null;
  next_follow_up_at?: string | null;
  outreach?: OutreachMark | null;
}

const HAS_NO = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const stop = (e: React.MouseEvent) => e.stopPropagation();

export function BatchLeadsTable({ leads }: { leads: BatchLead[] }) {
  const router = useRouter();
  const hasSignal = leads.some((l) => !!l.signal_type);
  const signalColumn: DataColumn<BatchLead> = {
    key: "signal",
    label: "Signal",
    width: "min-w-[200px]",
    sortValue: (l) => l.signal_date ?? "",
    filter: { label: "Signal", value: (l) => l.signal_type ?? "", options: SIGNAL_FILTER_OPTIONS },
    render: (lead) =>
      lead.signal_type ? (
        <span className="text-[12px] text-ink-muted">{signalSummary(lead)}</span>
      ) : (
        <span className="text-ink-subtle text-[13px]">—</span>
      ),
  };
  const columns: DataColumn<BatchLead>[] = [
    {
      key: "business",
      label: "Business / city",
      width: "min-w-[220px]",
      sortValue: (l) => l.business_name,
      render: (lead) => (
        <>
          {/* The name opens OUR lead page; the Google listing (Google Maps leads only) is the small link beside it. */}
          <div className="flex items-center gap-2 min-w-0">
            <Link href={`/leads/${lead.id}`} onClick={stop} title={lead.business_name} className="text-[14px] font-semibold text-ink hover:text-action hover:underline truncate">
              {displayName(lead.business_name)}
            </Link>
            {googleProfileUrl(lead) && (
              <a
                href={googleProfileUrl(lead)!}
                target="_blank"
                rel="noreferrer"
                title="View on Google Business Profile"
                onClick={stop}
                className="inline-flex items-center gap-0.5 text-[11px] text-ink-subtle hover:text-action flex-none"
              >
                Google <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            )}
          </div>
          <div className="text-[11px] text-ink-subtle">{lead.address ?? "—"}</div>
          <div className="mt-1">
            <LeadBadges lead={lead} />
          </div>
          <LeadTags lead={tagLead(lead)} next={nextLead(lead)} />
        </>
      ),
    },
    {
      key: "score",
      label: "Score",
      // Unscored leads have no value, so they sort last in both directions.
      sortValue: (l) => l.score_ai?.score ?? null,
      render: (lead) => <ScoreChip score={lead.score_ai} />,
    },
    {
      key: "stage",
      label: "Stage",
      sortValue: (l) => stageOrder(l.stage),
      filter: { value: (l) => l.stage, labelFor: stageLabel },
      render: (lead) => <StageChip stage={lead.stage} />,
    },
    ...(hasSignal ? [signalColumn] : []),
    {
      key: "email",
      label: "Email",
      sortValue: (l) => l.email,
      filter: { label: "Has email", value: (l) => (l.email ? "yes" : "no"), options: HAS_NO },
      render: (lead) => (
        <span className="mono-num text-[13px] text-ink-muted">
          {lead.email ?? <span className="text-ink-subtle">needs email</span>}
        </span>
      ),
    },
    {
      key: "demo",
      label: "Demo URL",
      sortValue: (l) => l.demo_url,
      filter: { label: "Has demo", value: (l) => (l.demo_url ? "yes" : "no"), options: HAS_NO },
      render: (lead) =>
        lead.demo_url ? (
          <a
            href={previewHref(lead.demo_url)}
            target="_blank"
            rel="noreferrer"
            onClick={stop}
            className="mono-num text-[13px] text-action hover:underline truncate block max-w-[200px]"
          >
            {lead.demo_url.replace(/^https?:\/\//, "")}
          </a>
        ) : (
          <span className="text-ink-subtle text-[13px]">—</span>
        ),
    },
    {
      key: "error",
      label: "Last error",
      sortValue: (l) => l.last_error,
      filter: { label: "Has error", value: (l) => (l.last_error ? "yes" : "no"), options: HAS_NO },
      render: (lead) =>
        lead.last_error ? (
          <span className="text-[12px] text-urgent line-clamp-1 max-w-[260px] block">{lead.last_error}</span>
        ) : (
          <span className="text-ink-subtle text-[13px]">—</span>
        ),
    },
    {
      key: "open",
      label: "",
      align: "right",
      width: "w-10",
      render: (lead) => (
        <Link href={`/leads/${lead.id}`} title="Open lead" onClick={stop} className="text-ink-subtle hover:text-ink transition-colors inline-block">
          <ChevronRight className="h-4 w-4" />
        </Link>
      ),
    },
  ];

  return (
    <DataTable
      rows={leads}
      columns={columns}
      getRowId={(l) => l.id}
      storageKey="batch-leads.columnOrder.v1"
      onRowClick={(l) => router.push(`/leads/${l.id}`)}
      noun="leads"
      empty="No leads scraped yet."
      search={{
        placeholder: "Search leads…",
        text: (l) => [l.business_name, l.address, l.email, l.category, l.phone].filter(Boolean).join(" "),
      }}
    />
  );
}

function parseReason(raw: string | null): { key: string; detail: string | null } {
  if (!raw) return { key: "unknown", detail: null };
  const idx = raw.indexOf(":");
  if (idx < 0) return { key: raw, detail: null };
  return { key: raw.slice(0, idx).trim(), detail: raw.slice(idx + 1).trim() };
}

const reasonLabel = (key: string) => REJECTION_REASON_LABEL[key] ?? key;

export function RejectedLeadsTable({ leads }: { leads: BatchLead[] }) {
  const columns: DataColumn<BatchLead>[] = [
    {
      key: "business",
      label: "Business",
      sortValue: (l) => l.business_name,
      render: (lead) => (
        <>
          <Link href={`/leads/${lead.id}`} title={lead.business_name} className="text-[13px] font-medium text-ink hover:text-action hover:underline">
            {displayName(lead.business_name)}
          </Link>
          <div className="text-[11px] text-ink-subtle">{lead.address ?? "—"}</div>
        </>
      ),
    },
    {
      key: "reason",
      label: "Why rejected",
      sortValue: (l) => reasonLabel(parseReason(l.rejection_reason).key),
      filter: { label: "Reason", value: (l) => parseReason(l.rejection_reason).key, labelFor: reasonLabel },
      render: (lead) => {
        const { key, detail } = parseReason(lead.rejection_reason);
        return (
          <>
            <div className="text-[12px] font-medium text-warning">{reasonLabel(key)}</div>
            {detail && <div className="text-[11px] text-ink-subtle font-mono">{detail}</div>}
          </>
        );
      },
    },
    {
      key: "category",
      label: "Category",
      sortValue: (l) => l.category,
      filter: { value: (l) => l.category },
      render: (lead) => <span className="mono-num text-[12px] text-ink-muted">{lead.category ?? "—"}</span>,
    },
    {
      key: "rating",
      label: "Rating",
      sortValue: (l) => l.rating,
      render: (lead) => (
        <span className="mono-num text-[12px] text-ink-muted">{lead.rating != null ? `${lead.rating.toFixed(1)}★` : "—"}</span>
      ),
    },
    {
      key: "reviews",
      label: "Reviews",
      sortValue: (l) => l.review_count ?? 0,
      render: (lead) => <span className="mono-num text-[12px] text-ink-muted">{lead.review_count ?? 0}</span>,
    },
    {
      key: "website",
      label: "Website",
      sortValue: (l) => !!l.has_website,
      filter: { value: (l) => (l.has_website ? "yes" : "no"), options: HAS_NO },
      render: (lead) =>
        lead.has_website ? (
          <span className="text-[12px] text-urgent font-semibold">Yes</span>
        ) : (
          <span className="text-[12px] text-positive">No</span>
        ),
    },
  ];

  return (
    <DataTable
      rows={leads}
      columns={columns}
      getRowId={(l) => l.id}
      storageKey="batch-rejected.columnOrder.v1"
      noun="rejected leads"
      search={{
        placeholder: "Search rejected leads…",
        text: (l) => [l.business_name, l.address, l.category, l.rejection_reason].filter(Boolean).join(" "),
      }}
    />
  );
}

/** What the lead labels need from a row (lib/leads/lead-tags.ts). */
function tagLead(l: BatchLead): TagLead {
  return {
    rating: l.rating,
    review_count: l.review_count,
    email: l.email,
    verification_status: l.verification_status ?? null,
    phone: l.phone,
    website_url: l.website_url,
    website_kind: l.website_kind,
    has_website: l.has_website,
    contact_page_url: l.contact_page_url ?? null,
    social_page: null,
    signal_type: (l as { signal_type?: string | null }).signal_type ?? null,
    verdict: l.website_ai?.verdict ?? null,
    has_booking: l.website_ai?.has_booking ?? null,
    site_reason: l.website_ai?.reason ?? null,
  };
}

/** What "what happens next" needs from a row (lib/leads/lead-tags.ts nextStep). */
function nextLead(l: BatchLead): NextLead {
  return {
    stage: l.stage,
    lifecycle_stage: l.lifecycle_stage ?? null,
    inbox_status: l.inbox_status ?? null,
    reply_category: l.reply_category ?? null,
    call_status: l.call_status ?? null,
    seq_status: l.seq_status ?? null,
    seq_next_step_at: l.seq_next_step_at ?? null,
    next_follow_up_at: l.next_follow_up_at ?? null,
    emails: l.outreach?.emails ?? 0,
    last_email_at: l.outreach?.lastEmailAt ?? null,
    form: l.outreach?.form ?? null,
  };
}
