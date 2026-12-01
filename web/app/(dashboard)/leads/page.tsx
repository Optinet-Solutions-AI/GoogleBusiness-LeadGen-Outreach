/**
 * (dashboard)/leads/page.tsx — Leads list (across all batches).
 *
 * Fetches + filters by ?stage=, ?email=, ?verify=, and ?q=, and pages + sorts
 * server-side via ?page=, ?per=, ?sort=, ?dir= (sort keys whitelisted in
 * LEAD_SORTS). The table, row selection, and the bulk "Add to campaign" action
 * live in the client <LeadsTable>.
 */

import { testLabelReady } from "@/lib/test-data";
import { unstable_cache } from "next/cache";
import { UserSearch } from "lucide-react";
import { LeadsTable, type LeadRow } from "@/components/LeadsTable";
import { NewBatchButton } from "@/components/NewBatchButton";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { VerifyLeadsButton } from "@/components/VerifyLeadsButton";
import { FilterBar } from "@/components/ui/FilterBar";
import { FilterSelect } from "@/components/ui/FilterSelect";
import { SearchInput } from "@/components/ui/SearchInput";
import { safeDb } from "@/lib/safe-db";
import {
  applyEmailFilter,
  parseEmailFilter,
  type EmailFilter,
  applyVerifyFilter,
  parseVerifyFilter,
  type VerifyFilter,
  applyNameSearch,
} from "@/lib/leads-filter";
import { fetchSignals } from "@/lib/lead-signal-data";
import { fetchWebsiteVerdicts } from "@/lib/leads/website-verdicts";
import { fetchOutreachMarks } from "@/lib/leads/outreach-marks-load";
import { fetchLeadScores } from "@/lib/leads/lead-score-load";
import { fetchSocialPages } from "@/lib/leads/social-handoff-load";
import { SIGNAL_FILTER_OPTIONS } from "@/lib/lead-signal";
import { parseTableParams, type SortState } from "@/lib/table";

export const dynamic = "force-dynamic";

const STAGE_OPTIONS = [
  { value: "", label: "All stages" },
  { value: "needs_email", label: "Needs email" },
  { value: "outreached", label: "Outreached" },
  { value: "replied", label: "Replied" },
  { value: "meeting_booked", label: "Meeting booked" },
  { value: "improved", label: "Improved" },
  { value: "handed_over", label: "Handed over" },
  { value: "closed_won", label: "Closed won" },
  { value: "dead", label: "Dead" },
];

const EMAIL_OPTIONS = [
  { value: "", label: "Email: any" },
  { value: "has", label: "Has an email" },
  { value: "missing", label: "No email yet" },
];

const SIGNAL_OPTIONS = [
  { value: "", label: "Lead type: any" },
  ...SIGNAL_FILTER_OPTIONS.map((o) => ({
    value: o.value,
    label: o.value === "exhibitor" ? "Conference exhibitor" : `Closing: ${o.label.toLowerCase()}`,
  })),
];

const VERIFY_OPTIONS = [
  { value: "", label: "Email status: any" },
  { value: "verified", label: "Ready to send" },
  { value: "unverified", label: "Not checked yet" },
  { value: "invalid", label: "Bad address" },
];

function cityFromAddress(address: string | null): string | null {
  if (!address) return null;
  const parts = address.split(",").map((s) => s.trim());
  return parts.length >= 2 ? parts[parts.length - 2] : null;
}

/** Table column key -> leads column it sorts by. Only these keys are accepted from the URL. */
const LEAD_SORTS: Record<string, string> = {
  business_city: "business_name",
  stage: "stage",
  email: "email",
  updated: "updated_at",
  // The OpenAI lead score (migration 076); without it the list falls back to the default order.
  score: "lead_score",
};

async function getLeads(
  stage: string | undefined,
  email: EmailFilter,
  verify: VerifyFilter,
  signal: string | undefined,
  q: string | undefined,
  sort: SortState | null,
  page: number,
  per: number,
): Promise<{ rows: LeadRow[]; total: number }> {
  return safeDb(
    async (db) => {
      const labelled = await testLabelReady();
      const build = (sortCol: string | undefined) => {
        let query = db
          .from("leads")
          .select(
            "id,business_name,address,country_code,category,email,stage,demo_url,custom_domain,updated_at,place_id," +
              "website_url,website_kind,business_status,is_service_area_only,is_franchise_flagged,language_code," +
              "category_off_niche,primary_offer,needs_improvement,website_score,verification_status,call_segment," +
              "seq_status,seq_step,screenshot_url,phone,contact_owner_name,contact_owner_role,lifecycle_stage,call_status," +
              // For the lead labels (1 Dec 2026): reviews, a website of their own, a contact page.
              "rating,review_count,has_website,contact_page_url," +
              // What happens next (1 Dec 2026): replies, follow-up dates.
              "inbox_status,reply_category,seq_next_step_at,next_follow_up_at" +
              // The Test label (migration 085), once the column exists.
              (labelled ? ",is_test" : ""),
            { count: "exact" },
          );
        query = sortCol
          ? query.order(sortCol, { ascending: sort!.dir === "asc", nullsFirst: false })
          : query.order("updated_at", { ascending: false });
        query = query.order("id", { ascending: true }); // stable tiebreak so pages never overlap
        if (stage) query = query.eq("stage", stage);
        if (signal) query = query.eq("signal_type", signal);
        query = applyEmailFilter(query, email);
        query = applyVerifyFilter(query, verify);
        query = applyNameSearch(query, q);
        return query;
      };
      const from = (page - 1) * per;
      const sortCol = sort ? LEAD_SORTS[sort.key] : undefined;
      let { data, count, error } = await build(sortCol).range(from, from + per - 1);
      // Sorting by score before migration 076: show the list in the default order instead of an empty page.
      if (error && sortCol === "lead_score") ({ data, count, error } = await build(undefined).range(from, from + per - 1));
      const base = (data ?? []) as unknown as Array<LeadRow & { address: string | null }>;
      const [signals, verdicts, marks, scores, socials] = await Promise.all([
        fetchSignals({ ids: base.map((l) => l.id) }),
        fetchWebsiteVerdicts({ ids: base.map((l) => l.id) }),
        // What we already sent each lead (emails, contact form): shown under the Reach out buttons.
        fetchOutreachMarks(base.map((l) => l.id)),
        fetchLeadScores({ ids: base.map((l) => l.id) }),
        // Leads we can only reach on Facebook / Instagram: the Reach out column's "Message on …" button.
        fetchSocialPages(base),
      ]);
      const rows = base.map((l) => ({
        ...l,
        ...(signals.get(l.id) ?? {}),
        website_ai: verdicts.get(l.id) ?? null,
        outreach: marks.get(l.id) ?? null,
        score_ai: scores.get(l.id) ?? null,
        social_dm: socials.get(l.id) ? { label: socials.get(l.id)!.label } : null,
        city: cityFromAddress(l.address ?? null),
      }));
      return { rows, total: count ?? rows.length };
    },
    { rows: [] as LeadRow[], total: 0 },
  );
}

/** Overall email coverage across all leads (independent of the current filter). */
async function getEmailCoverage(): Promise<{ total: number; withEmail: number }> {
  return safeDb(
    async (db) => {
      const total = await db.from("leads").select("id", { count: "exact", head: true });
      const withEmail = await db
        .from("leads")
        .select("id", { count: "exact", head: true })
        .not("email", "is", null)
        .neq("email", "");
      return { total: total.count ?? 0, withEmail: withEmail.count ?? 0 };
    },
    { total: 0, withEmail: 0 },
  );
}

// Cache the list + (expensive) full-table coverage counts for a short window so
// repeat visits are instant. Keyed by filter args; ~20-30s stale is fine for a
// lead list (new scraped leads still appear within the window).
const cachedGetLeads = unstable_cache(getLeads, ["leads-list"], { revalidate: 20 });
const cachedCoverage = unstable_cache(getEmailCoverage, ["leads-coverage"], { revalidate: 30 });

interface PageProps {
  searchParams: {
    stage?: string;
    email?: string;
    verify?: string;
    signal?: string;
    q?: string;
    sort?: string;
    dir?: string;
    page?: string;
    per?: string;
  };
}

export default async function LeadsPage({ searchParams }: PageProps) {
  const activeStage = searchParams.stage;
  const activeEmail = parseEmailFilter(searchParams.email);
  const activeVerify = parseVerifyFilter(searchParams.verify);
  const activeSignal = SIGNAL_FILTER_OPTIONS.some((o) => o.value === searchParams.signal) ? searchParams.signal : undefined;
  const q = searchParams.q?.trim() || undefined;
  const table = parseTableParams(searchParams, Object.keys(LEAD_SORTS), { defaultPer: 50, maxPer: 200 });
  const [{ rows: leads, total }, coverage] = await Promise.all([
    cachedGetLeads(activeStage, activeEmail, activeVerify, activeSignal, q, table.sort, table.page, table.per),
    cachedCoverage(),
  ]);
  const pct = coverage.total > 0 ? Math.round((coverage.withEmail / coverage.total) * 100) : 0;

  // Filters keep the sort + page size but drop ?page, so a new filter starts on page 1.
  const current: Record<string, string | undefined> = {
    stage: activeStage,
    email: activeEmail,
    verify: activeVerify,
    signal: activeSignal,
    q,
    sort: table.sort?.key,
    dir: table.sort?.dir,
    per: searchParams.per ? String(table.per) : undefined,
  };

  return (
    <div>
      <PageHeader
        eyebrow="Pipeline"
        title="Leads"
        subtitle={
          <>
            <span className="mono-num text-ink font-semibold">{total}</span>{" "}
            {activeStage ? `at stage "${activeStage}"` : "across all searches"}
            {" · "}
            <span className="mono-num text-ink font-semibold">{coverage.withEmail}</span>
            {" of "}
            <span className="mono-num text-ink font-semibold">{coverage.total}</span>{" "}
            have an email ({pct}%)
          </>
        }
        actions={
          // A new search from here too (operator, 1 Dec 2026: "add new button for new batch in leads").
          <div className="flex items-center gap-2">
            <VerifyLeadsButton />
            <NewBatchButton />
          </div>
        }
      />

      <FilterBar>
        <FilterSelect label="Stage" param="stage" value={activeStage ?? ""} options={STAGE_OPTIONS} basePath="/leads" current={current} />
        <FilterSelect label="Email" param="email" value={activeEmail ?? ""} options={EMAIL_OPTIONS} basePath="/leads" current={current} />
        <FilterSelect label="Email status" param="verify" value={activeVerify ?? ""} options={VERIFY_OPTIONS} basePath="/leads" current={current} />
        <FilterSelect label="Lead type" param="signal" value={activeSignal ?? ""} options={SIGNAL_OPTIONS} basePath="/leads" current={current} />
        <SearchInput value={q ?? ""} basePath="/leads" current={current} placeholder="Search business…" />
      </FilterBar>

      {total === 0 ? (
        <EmptyState
          icon={UserSearch}
          title={
            q
              ? `No leads matching "${q}"`
              : activeEmail === "has"
                ? "No leads with an email match"
                : activeStage
                  ? `No leads at stage "${activeStage}"`
                  : "No leads yet"
          }
          description={
            activeStage || activeEmail || activeVerify || q
              ? "Nothing matches these filters right now."
              : "Run a search from Lead Finder to start pulling in leads."
          }
        />
      ) : (
        <LeadsTable
          leads={leads}
          activeStage={activeStage ?? null}
          emailFilter={activeEmail ?? null}
          verifyFilter={activeVerify ?? null}
          totalCount={total}
          searchTerm={q ?? null}
          sort={table.sort}
          page={table.page}
          per={table.per}
        />
      )}
    </div>
  );
}
