/**
 * (dashboard)/leads/[id]/page.tsx — Lead detail.
 *
 * 2-column layout. Left: identity, contact card (Send email / Call with AI / AI Lookup), the Facebook / Instagram
 * hand-off (when that's the only way to reach them), the call back brief (after an interested AI call), research
 * findings, outreach log, notes. Right: build website, meeting, close out, Brand Brain, follow-ups (when any), billing.
 */

import { defaultService, defaultServiceFor, SERVICES } from "@/lib/email/service-templates";
import { displayName, fullNameIfDifferent } from "@/lib/business-name";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, Tag, Star, ExternalLink, ArrowLeft, Globe } from "lucide-react";
import { safeDb, isDbConfigured } from "@/lib/safe-db";
import { StageChip } from "@/components/StageChip";
import { LeadActions } from "@/components/LeadActions";
import { BillingCard } from "@/components/BillingCard";
import { AssistedDmPanel } from "@/components/AssistedDmPanel";
import { NextStepPill } from "@/components/NextStepPill";
import { StageTimeline as JourneyTimeline } from "@/components/StageTimeline";
import { MakeClientButton } from "@/components/MakeClientButton";
import { SequenceCard } from "@/components/SequenceCard";
import { CategoryEditor } from "@/components/CategoryEditor";
import { ContactCard } from "@/components/leads/ContactCard";
import { ResearchPanel } from "@/components/leads/ResearchPanel";
import { loadAiProfile } from "@/lib/leads/ai-profile";
import { fetchSignals } from "@/lib/lead-signal-data";
import { signalSummary, type SignalFields } from "@/lib/lead-signal";
import { relativeTime } from "@/lib/format";
import { countryLabel } from "@/lib/data/cities";
import { googleProfileUrl } from "@/lib/google";
import { hasDedicatedTemplate, resolveBuildTemplate } from "@/lib/data/niches";
import { resolveSegment, type CallSegment } from "@/lib/segment";
import { listDesigns } from "@/lib/templates/registry";
import { isSocialKind, socialLabel } from "@/lib/social";
import { WebsiteCheckButton } from "@/components/leads/WebsiteCheckButton";
import type { LinkChecks } from "@/lib/leads/link-check";
import { LeadScoreBox } from "@/components/leads/LeadScoreBox";
import { scoreReady } from "@/lib/leads/lead-score";
import type { LeadScore } from "@/lib/leads/lead-score";
import { checkRows, PITCH_LABEL, VERDICT_LABEL, type WebsiteReview } from "@/lib/leads/website-review";
import { NextStepLine } from "@/components/leads/NextStepLine";
import { nextStepLine } from "@/lib/leads/next-step-line";
import { reachTag, type NextLead, type TagLead } from "@/lib/leads/lead-tags";
import { fetchOutreachMarks } from "@/lib/leads/outreach-marks-load";
import { OutreachLogTable, type OutreachEvent } from "@/components/OutreachLogTable";
import { loadSocialHandoff } from "@/lib/leads/social-handoff-load";
import { handoffNote } from "@/lib/leads/social-handoff";
import { loadLeadCallBrief } from "@/lib/calls/call-brief-run";
import { CallBriefBox } from "@/components/calls/CallBriefBox";
import { previewHref } from "@/lib/sample-site/preview-link";
import { compareUrlFrom } from "@/lib/sample-site/compare";

/** Brand Brain (clients) hidden for now (operator, 1 Dec 2026). */
const SHOW_BRAND_BRAIN = false;
export const dynamic = "force-dynamic";

/**
 * Hidden for now (15 Nov 2026, operator request while testing email + AI calls): the Next step banner (duplicates
 * Send email), the journey bar + Stage timeline card (website-pipeline steps that don't fit most leads), and
 * Billing. Flip to true to bring them back; LeadActions has its own switch for Meeting / Close out / AI services.
 */
const SHOW_LEGACY_PANELS = false;

interface Lead {
  id: string;
  batch_id: string;
  lifecycle_stage?: string | null;
  call_status?: string | null;
  place_id: string | null;
  business_name: string;
  phone: string | null;
  address: string | null;
  country_code: string | null;
  category: string | null;
  rating: number | null;
  review_count: number | null;
  email: string | null;
  brand_color: string | null;
  stage: string;
  demo_url: string | null;
  custom_domain: string | null;
  handover_mode: string | null;
  notes: string | null;
  last_error: string | null;
  rebuild_started_at: string | null;
  created_at: string;
  updated_at: string;
  // Offer routing + website audit (migration 016)
  primary_offer: "build_website" | "improve_website" | "voice_agent" | null;
  secondary_offer: "build_website" | "improve_website" | "voice_agent" | null;
  website_score: number | null;
  website_issues: string[] | null;
  needs_improvement: boolean | null;
  website_url: string | null;
  website_kind: string | null;
  contact_page_url: string | null;
  contact_owner_name: string | null;
  contact_owner_role: string | null;
  contact_sources: string[] | null;
  // Segment override + website audit fields
  call_segment: string | null;
  website_status: string | null;
  has_website: boolean | null;
  offer_locked: boolean | null;
  segment_reviewed_at: string | null;
  // Email verification
  verification_status: string | null;
  verify_syntax_ok: boolean | null;
  verify_mx_ok: boolean | null;
  verify_smtp_result: string | null;
  verify_zerobounce_result: string | null;
  verify_millionverifier_result: string | null;
  verify_hunter_result: string | null;
  verified_at: string | null;
  // Screenshot-first email sequence (migration 034)
  screenshot_url: string | null;
  seq_status: string | null;
  seq_step: number | null;
  seq_next_step_at: string | null;
  seq_sender_email: string | null;
  // Per-lead design override (migration 035)
  template_variant: string | null;
  // Billing (migration 043) — record-only per-deal amounts
  setup_fee: number | null;
  monthly_amount: number | null;
  billing_status: string | null;
  billing_notes: string | null;
}

type LeadWithSignal = Lead & SignalFields;


export default async function LeadDetailPage({ params }: { params: { id: string } }) {
  if (!isDbConfigured()) {
    return (
      <div className="bg-surface border border-rule rounded-lg p-12 text-center max-w-2xl mx-auto">
        <h1 className="editorial-head text-ink text-xl mb-2">Supabase not configured</h1>
        <p className="text-[13px] text-ink-muted">
          Set SUPABASE_URL + SUPABASE_SERVICE_KEY in Vercel to load lead detail.
        </p>
      </div>
    );
  }

  // Explicit columns (not select(*)) so we don't drag the heavy photos/reviews
  // jsonb the detail view never renders.
  const LEAD_COLS =
    "id,batch_id,place_id,business_name,phone,address,country_code,category,rating,review_count," +
    "email,brand_color,stage,demo_url,custom_domain,handover_mode,notes,last_error," +
    "rebuild_started_at,created_at,updated_at,primary_offer,secondary_offer," +
    "website_score,website_issues,needs_improvement,website_url,website_kind," +
    "call_segment,website_status,has_website,offer_locked,segment_reviewed_at," +
    "verification_status,verify_syntax_ok,verify_mx_ok,verify_smtp_result," +
    "verify_zerobounce_result,verify_millionverifier_result,verify_hunter_result,verified_at," +
    "screenshot_url,seq_status,seq_step,seq_next_step_at,seq_sender_email," +
    "template_variant,setup_fee,monthly_amount,billing_status,billing_notes," +
    "contact_page_url,contact_owner_name,contact_owner_role,contact_sources,lifecycle_stage,call_status";

  // Lead + its outreach events are independent — fetch them together, not in a waterfall.
  const [lead, events, clientId] = await Promise.all([
    safeDb<Lead | null>(async (db) => {
      const { data } = await db.from("leads").select(LEAD_COLS).eq("id", params.id).single<Lead>();
      return data;
    }, null),
    safeDb<OutreachEvent[]>(async (db) => {
      const { data } = await db
        .from("outreach_events")
        .select("*")
        .eq("lead_id", params.id)
        .order("created_at", { ascending: false });
      return (data ?? []) as OutreachEvent[];
    }, []),
    safeDb<string | null>(async (db) => {
      const { data } = await db.from("clients").select("id").eq("lead_id", params.id).maybeSingle();
      return (data as { id: string } | null)?.id ?? null;
    }, null),
  ]);
  if (!lead) notFound();
  // Signal columns are fetched on their own so a DB without migration 049 still renders.
  Object.assign(lead, (await fetchSignals({ ids: [lead.id] })).get(lead.id) ?? {});
  // Follow-ups written in Send email carry their length (migration 060); null without it or for the classic sequence.
  const planSteps = await safeDb<number | null>(async (db) => {
    const { data, error } = await db.from("leads").select("seq_max_step").eq("id", lead.id).maybeSingle();
    return error ? null : ((data as { seq_max_step: number | null } | null)?.seq_max_step ?? null);
  }, null);
  // The OpenAI website check (migration 069): null without the column or before the first check.
  const websiteReview = await safeDb<StoredReview | null>(async (db) => {
    const { data, error } = await db.from("leads").select("website_review").eq("id", lead.id).maybeSingle();
    return error ? null : ((data as { website_review: StoredReview | null } | null)?.website_review ?? null);
  }, null);
  // The OpenAI lead score (migration 076): null without the column or before the first score.
  const leadScore = await safeDb<LeadScore | null>(async (db) => {
    const { data, error } = await db.from("leads").select("lead_score_detail").eq("id", lead.id).maybeSingle();
    return error ? null : ((data as { lead_score_detail: LeadScore | null } | null)?.lead_score_detail ?? null);
  }, null);
  // "AI Lookup" findings (migration 061) + extra emails / phones (062). Both tolerate the column missing.
  type Other = { value: string; source: string; added_at: string };
  // The Facebook / Instagram hand-off (lib/leads/social-handoff.ts) and the latest interested AI call's brief
  // (lib/calls/call-brief-run.ts): both free reads, null when they don't apply.
  const [research, others, social, callBrief] = await Promise.all([
    loadAiProfile(lead.id).catch(() => null),
    safeDb<{ other_emails: Other[] | null; other_phones: Other[] | null }>(async (db) => {
      const { data, error } = await db.from("leads").select("other_emails,other_phones").eq("id", lead.id).maybeSingle();
      return error || !data ? { other_emails: null, other_phones: null } : (data as { other_emails: Other[] | null; other_phones: Other[] | null });
    }, { other_emails: null, other_phones: null }),
    loadSocialHandoff(lead.id).catch(() => null),
    loadLeadCallBrief(lead.id).catch(() => null),
  ]);

  // The batch carries template_slug (decides whether the website builder runs
  // for this lead's niche — only the 5 focus niches build) and country_code
  // (fallback for legacy lead rows that pre-date the migration-014 backfill).
  // Fetch it once.
  const batchRow = await safeDb<{ template_slug: string | null; country_code: string | null; niche: string | null } | null>(
    async (db) => {
      const { data } = await db
        .from("batches")
        .select("template_slug,country_code,niche")
        .eq("id", lead.batch_id)
        .single<{ template_slug: string | null; country_code: string | null; niche: string | null }>();
      return data ?? null;
    },
    null,
  );
  // Every normal lead can be built: a dedicated niche template when there is one, else the general
  // template. `buildable` here means "has a dedicated design" (drives the hints, not the button).
  const templateOpts = { batchTemplateSlug: batchRow?.template_slug ?? null, category: lead.category, niche: batchRow?.niche ?? null };
  const buildTemplate = resolveBuildTemplate(templateOpts);
  const buildable = hasDedicatedTemplate(templateOpts);
  // Segment drives whether we offer a website at all: has_website → AI services,
  // never Build/Improve. Canonical resolver (shared with the scheduler).
  const segment: CallSegment = resolveSegment(lead as LeadWithSignal);
  // Closing / exhibitor / low-rating (review-site) leads: no website verdict, no build, category read-only.
  const isSignal = segment === "liquidation" || segment === "exhibitor" || segment === "reputation";
  // What the score is for (the offer the score was asked about) and the website check's verdict for the Build warning.
  const scoreOfferLabel = SERVICES.find((x) => x.key === defaultService(segment))?.label.replace(/\s*\(.*\)\s*$/, "") ?? null;
  const siteReview = websiteReview as { verdict?: string | null; score?: number | null } | null;
  const siteCheck = siteReview ? { verdict: siteReview.verdict ?? null, score: typeof siteReview.score === "number" ? siteReview.score : null } : null;
  // How many leads we have in this niche (same category, any search).
  const nicheCount = lead.category
    ? await safeDb<number | null>(async (db) => {
        const { count, error } = await db.from("leads").select("id", { count: "exact", head: true }).ilike("category", lead.category as string);
        return error ? null : count ?? null;
      }, null)
    : null;
  const countryCode: string | null = lead.country_code ?? batchRow?.country_code ?? null;
  // The "Next step" line (lib/leads/next-step-line.ts). Reply / inbox / follow-up columns come on their own so a
  // database without migration 078 still renders; the marks loader already tolerates a missing table.
  const [replyBits, marks] = await Promise.all([
    safeDb<{ inbox_status: string | null; reply_category: string | null; next_follow_up_at: string | null }>(async (db) => {
      const { data, error } = await db.from("leads").select("inbox_status,reply_category,next_follow_up_at").eq("id", lead.id).maybeSingle();
      return error || !data ? { inbox_status: null, reply_category: null, next_follow_up_at: null } : (data as { inbox_status: string | null; reply_category: string | null; next_follow_up_at: string | null });
    }, { inbox_status: null, reply_category: null, next_follow_up_at: null }),
    fetchOutreachMarks([lead.id]),
  ]);
  const mark = marks.get(lead.id);
  const checked = websiteReview as { verdict?: TagLead["verdict"]; checks?: { has_booking?: boolean | null } | null; reasons?: string[] | null } | null;
  const tagLead: TagLead = {
    rating: lead.rating ?? null,
    review_count: lead.review_count ?? null,
    email: lead.email,
    verification_status: lead.verification_status ?? null,
    phone: lead.phone,
    website_url: lead.website_url,
    website_kind: lead.website_kind as TagLead["website_kind"],
    has_website: lead.has_website ?? null,
    contact_page_url: lead.contact_page_url ?? null,
    social_page: social?.page.label ?? null,
    signal_type: (lead as LeadWithSignal).signal_type ?? null,
    verdict: checked?.verdict ?? null,
    has_booking: checked?.checks?.has_booking ?? null,
    site_reason: checked?.reasons?.[0] ?? null,
  };
  const nextLead: NextLead = {
    stage: lead.stage,
    lifecycle_stage: lead.lifecycle_stage ?? null,
    inbox_status: replyBits.inbox_status,
    reply_category: replyBits.reply_category,
    call_status: lead.call_status ?? null,
    seq_status: lead.seq_status,
    seq_next_step_at: lead.seq_next_step_at ?? null,
    next_follow_up_at: replyBits.next_follow_up_at,
    emails: mark?.emails ?? 0,
    last_email_at: mark?.lastEmailAt ?? null,
    form: mark?.form ?? null,
  };
  const nextLine = nextStepLine({ next: nextLead, reach: reachTag(tagLead).key, socialLabel: social?.page.label ?? null, offerLabel: SERVICES.find((x) => x.key === defaultServiceFor(segment, lead.place_id))?.label.replace(/\s*\(.*\)\s*$/, "") ?? null });

  return (
    <div className="max-w-6xl mx-auto">
      <Link href={`/batches/${lead.batch_id}`} className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-ink mb-4">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to search
      </Link>

      {/* Top-of-page next step + journey indicator (hidden for now) */}
      {SHOW_LEGACY_PANELS && (
      <>
      <NextStepPill
        buildable={buildable}
        segment={segment}
        lead={{
          id: lead.id,
          stage: lead.stage,
          email: lead.email,
          demo_url: lead.demo_url,
          custom_domain: lead.custom_domain,
        }}
      />
      <div className="mb-6">
        <JourneyTimeline currentStage={lead.stage} segment={segment} />
      </div>
      </>
      )}

      {/* Who they are, then the website check and the lead score side by side, full width (Ramona's review, 4 Dec 2026). */}
      <div className="mb-6 space-y-6">
        <IdentityCard lead={lead as LeadWithSignal} countryCode={countryCode} isSignal={isSignal} buildable={buildable} nicheCount={nicheCount} nextLine={nextLine} />
        {/* The website check and the lead score side by side near the top (Ramona's review, 4 Dec 2026). */}
        <div className={isSignal ? "" : "grid gap-6 md:grid-cols-2 items-start"}>
          {!isSignal && <WebsiteVerdictCard lead={lead as LeadWithSignal} review={websiteReview} />}
          <LeadScoreBox leadId={lead.id} score={leadScore} waiting={(() => { const r = scoreReady({ signal_type: (lead as { signal_type?: string | null }).signal_type ?? null, website_kind: lead.website_kind, website_url: lead.website_url, website_review: websiteReview as { verdict?: string | null; error?: string | null } | null }); return r.ready ? null : r.why; })()} offerLabel={scoreOfferLabel} />
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-6">
        {/* LEFT */}
        <div className="min-w-0 flex-1 flex flex-col gap-6">
          <ContactCard
            lead={{
              id: lead.id,
              business_name: lead.business_name,
              stage: lead.stage,
              email: lead.email,
              verification_status: lead.verification_status,
              phone: lead.phone,
              country_code: countryCode,
              lifecycle_stage: lead.lifecycle_stage ?? null,
              call_status: lead.call_status ?? null,
              contact_owner_name: lead.contact_owner_name,
              contact_owner_role: lead.contact_owner_role,
              contact_page_url: lead.contact_page_url,
              website_url: lead.website_url,
              contact_sources: lead.contact_sources,
              link_checks: (lead as { link_checks?: LinkChecks | null }).link_checks ?? null,
              isSignal,
              other_emails: others.other_emails,
              other_phones: others.other_phones,
            }}
          />
          {/* A business we can only reach on Facebook / Instagram: copy the message, open their page, send by hand. */}
          {social && (
            <AssistedDmPanel
              leadId={lead.id}
              businessName={lead.business_name}
              profileUrl={social.page.url}
              platformLabel={social.page.label}
              initialMessage={social.message}
              note={handoffNote(social, social.offerLabel)}
            />
          )}
          {/* An AI call that ended interested: what they said and how to open the call back. */}
          {callBrief && <CallBriefBox leadId={lead.id} brief={callBrief} />}
          {research && (
            <ResearchPanel
              leadId={lead.id}
              research={research}
              current={{
                email: lead.email,
                phone: lead.phone,
                contact_owner_name: lead.contact_owner_name,
                contact_page_url: lead.contact_page_url,
              }}
              google={{ website_url: lead.website_url, website_kind: lead.website_kind, phone: lead.phone, address: lead.address }}
            />
          )}
          {SHOW_LEGACY_PANELS && <StageTimeline lead={lead} events={events} />}
          <OutreachLog events={events} />
          <NotesPreview notes={lead.notes} />
        </div>

        {/* RIGHT: the Build box. Hidden when it has nothing to show (a lead whose site is built), so the left side widens. */}
        <div className="lg:w-[40%] lg:flex-none space-y-6 [&:not(:has(section))]:hidden">
          <LeadActions
            buildable={buildable}
            segment={segment}
            designs={listDesigns(buildTemplate ?? "")}
            nicheSlug={buildTemplate}
            siteCheck={siteCheck}
            nicheCount={nicheCount}
            lead={{
              id: lead.id,
              email: lead.email,
              stage: lead.stage,
              demo_url: lead.demo_url,
              custom_domain: lead.custom_domain,
              handover_mode: lead.handover_mode,
              rebuild_started_at: lead.rebuild_started_at,
              template_variant: lead.template_variant,
            }}
          />
          {/* Brand Brain hidden for now (operator, 1 Dec 2026): set SHOW_BRAND_BRAIN to show "Make client" again. */}
          {SHOW_BRAND_BRAIN && (
          <section className="bg-surface border border-rule rounded-lg p-4">
            <p className="eyebrow mb-2">Brand Brain</p>
            <p className="text-[12px] text-ink-muted mb-3">
              {clientId ? "This lead is a client." : "Turn this lead into a client to build its Brand Brain."}
            </p>
            <MakeClientButton leadId={lead.id} clientId={clientId} />
          </section>
          )}
          {/* Follow-ups start in the Send email window; this card shows them once there are any. */}
          {SHOW_LEGACY_PANELS && lead.seq_status && (
          <SequenceCard
            segment={segment}
            planSteps={planSteps}
            lead={{
              id: lead.id,
              email: lead.email,
              demo_url: lead.demo_url,
              screenshot_url: lead.screenshot_url,
              seq_status: lead.seq_status,
              seq_step: lead.seq_step,
              seq_next_step_at: lead.seq_next_step_at,
              seq_sender_email: lead.seq_sender_email,
            }}
          />
          )}
          {SHOW_LEGACY_PANELS && (
            <BillingCard
              leadId={lead.id}
              setupFee={lead.setup_fee}
              monthlyAmount={lead.monthly_amount}
              billingStatus={lead.billing_status}
              billingNotes={lead.billing_notes}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function IdentityCard({ lead, countryCode, isSignal, buildable, nicheCount, nextLine }: { lead: LeadWithSignal; countryCode: string | null; isSignal: boolean; buildable: boolean; nicheCount?: number | null; nextLine: { text: string; action: "draft_email" | "inbox" | null } }) {
  const country = countryLabel(countryCode);
  const sourceUrl = googleProfileUrl(lead);
  return (
    <section className="bg-surface border border-rule rounded-lg p-6">
      <div className="flex justify-between items-start gap-4">
        <div className="flex-1 min-w-0">
          <p className="eyebrow mb-2">Lead</p>
          <div className="flex items-center flex-wrap gap-2 mb-1">
            {sourceUrl ? (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noreferrer"
                title="Open Google listing"
                className="editorial-head text-ink text-[28px] leading-none truncate inline-flex items-center gap-1.5 hover:text-action"
              >
                <span className="truncate">{displayName(lead.business_name)}</span>
                <ExternalLink className="h-4 w-4 flex-none text-ink-subtle" strokeWidth={1.75} />
              </a>
            ) : (
              <h1 className="editorial-head text-ink text-[28px] leading-none truncate">
                {displayName(lead.business_name)}
              </h1>
            )}
            <StageChip stage={lead.stage} />
          </div>
          {fullNameIfDifferent(lead.business_name) && (
            <p className="mb-1 text-[12px] text-ink-subtle" title="The name on their Google listing">
              {fullNameIfDifferent(lead.business_name)}
            </p>
          )}
          <NextStepLine leadId={lead.id} text={nextLine.text} action={nextLine.action} />
          {lead.signal_type === "review_site" && (
            <p className="text-ink text-[13px] mt-2 font-medium" data-testid="signal-line">
              {signalSummary(lead)}
              {lead.signal_source_url && (
                <>
                  {" · "}
                  <a href={lead.signal_source_url} target="_blank" rel="noreferrer" className="text-action hover:underline">
                    View profile ↗
                  </a>
                </>
              )}
            </p>
          )}
          {lead.signal_type && lead.signal_type !== "review_site" && (
            <p className="text-ink text-[13px] mt-2 font-medium" data-testid="signal-line">
              {signalSummary(lead, "effective")}
              {" · "}
              <span className="text-ink-muted">Source: </span>
              {/* The right source per kind (1 Dec 2026: an exhibitor said "WARN Feed"). */}
              {(() => {
                const name = lead.signal_type === "exhibitor" ? "Exhibitor list" : lead.signal_type === "bankruptcy" ? "SEC EDGAR" : "WARN Feed";
                const credit = lead.signal_type === "exhibitor" || lead.signal_type === "bankruptcy" ? "" : " (CC BY 4.0)";
                return (
                  <>
                    {lead.signal_source_url ? (
                      <a href={lead.signal_source_url} target="_blank" rel="noreferrer" className="text-action hover:underline">
                        {name} ↗
                      </a>
                    ) : (
                      <span>{name}</span>
                    )}
                    {credit && <span className="text-ink-subtle text-[11px]">{credit}</span>}
                  </>
                );
              })()}
            </p>
          )}
          {country && (
            <p className="text-ink text-[13px] flex items-center gap-1.5 mt-2 font-medium">
              <Globe className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.75} />
              {country}
              {countryCode && (
                <span className="mono-num text-[11px] uppercase tracking-[0.14em] text-ink-subtle">
                  ({countryCode.toUpperCase()})
                </span>
              )}
            </p>
          )}
          {lead.address && (
            <p className="text-ink-muted text-[13px] flex items-center gap-1.5 mt-1">
              <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
              {lead.address}
            </p>
          )}
        </div>
        <div className="flex flex-col items-end flex-none">
          {typeof lead.rating === "number" && (
            <div className="flex items-center gap-1 text-warning">
              <Star className="h-4 w-4 fill-current" />
              <span className="mono-num text-[13px] font-semibold">{lead.rating.toFixed(1)}</span>
              {typeof lead.review_count === "number" && (
                <span className="text-ink-subtle text-[11px] mono-num">({lead.review_count})</span>
              )}
            </div>
          )}
          {lead.brand_color && (
            <div className="flex items-center gap-2 mt-2">
              <div className="h-3 w-3 rounded border border-rule" style={{ background: lead.brand_color }} />
              <span className="text-[11px] text-ink-subtle font-mono">{lead.brand_color}</span>
            </div>
          )}
        </div>
      </div>

      <div className="py-4 mt-4 border-t border-rule">
        {isSignal ? (
          <InfoRow icon={<Tag className="h-4 w-4 text-ink-muted" strokeWidth={1.75} />} label="Category" value={lead.category ?? "—"} />
        ) : (
          <CategoryEditor leadId={lead.id} category={lead.category} buildable={buildable} nicheCount={nicheCount} />
        )}
      </div>


      {lead.last_error && (
        <div className="mt-4 px-3 py-2 rounded bg-urgent-soft border border-urgent/30 text-[12px] text-urgent">
          <span className="font-bold">Last error: </span>{lead.last_error}
        </div>
      )}
    </section>
  );
}

/** The OpenAI website check as stored on the lead: a finished review, and/or a running / failed re-check. */
type StoredReview = Partial<WebsiteReview> & { pending_at?: string | null; error?: string | null };

const VERDICT_TONE: Record<WebsiteReview["verdict"], string> = {
  no_website: "bg-urgent-soft text-urgent",
  old_website: "bg-warning-soft text-warning",
  good_website: "bg-positive-soft text-positive",
};

/**
 * Website check (25 Nov 2026): what AI saw on their homepage, why, what to pitch, and the technical checks. Replaces
 * John's manual Good / Old / No website dropdown: to correct it, press "Check website again". Older leads without
 * an AI check show the free check's verdict until then.
 */
function WebsiteVerdictCard({ lead, review }: { lead: LeadWithSignal; review: StoredReview | null }) {
  const done = review?.verdict ? (review as WebsiteReview) : null;
  // The compare page published with the sample (lib/sample-site/compare.ts), opened as a preview like the demo.
  const compareUrl = compareUrlFrom(review) ? previewHref(compareUrlFrom(review)!) : null;
  const siteLabel = lead.website_url?.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return (
    <section className="bg-surface border border-rule rounded-lg p-4 space-y-3">
      <div className="text-[10px] font-bold text-ink-muted uppercase tracking-[0.14em] font-mono">Website check</div>

      {done ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[12px] font-semibold px-2 py-0.5 rounded ${VERDICT_TONE[done.verdict]}`}>{VERDICT_LABEL[done.verdict]}</span>
            <span className="mono-num text-[11px] text-ink-subtle">score {done.score}/100</span>
          </div>
          {done.summary && <p className="text-[13px] text-ink">{done.summary}</p>}

          {done.screenshot_url && lead.website_url && (
            <a href={lead.website_url} target="_blank" rel="noreferrer" title="Open their website" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={done.screenshot_url} alt="Their homepage as AI saw it" className="w-full rounded border border-rule" />
            </a>
          )}
          {lead.website_url && (
            <a href={lead.website_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] text-action hover:underline break-all">
              <Globe className="h-3.5 w-3.5 flex-none" strokeWidth={1.75} />
              {siteLabel}
              <ExternalLink className="h-3 w-3 flex-none opacity-60" aria-hidden />
            </a>
          )}

          {done.design && (
            <p className="text-[12px] text-ink-muted">
              <span className="font-semibold text-ink">How it looks: </span>
              {done.design}
            </p>
          )}
          {done.reasons.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold text-ink-muted mb-1">Why</div>
              <ul className="text-[12px] text-ink list-disc pl-4 space-y-0.5">
                {done.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded border border-rule bg-surface-alt px-3 py-2 space-y-1.5">
            <div className="text-[12px] font-semibold text-ink">{PITCH_LABEL[done.pitch.offer]}</div>
            {done.pitch.why && <p className="text-[12px] text-ink-muted">{done.pitch.why}</p>}
            {done.pitch.ideas.length > 0 && (
              <ul className="text-[12px] text-ink list-disc pl-4 space-y-0.5">
                {done.pitch.ideas.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="text-[11px] font-semibold text-ink-muted mb-1">Technical checks</div>
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-[12px]">
              {checkRows(done.checks).map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-ink-muted">{row.label}</dt>
                  <dd className={`text-right mono-num ${row.ok === true ? "text-positive" : row.ok === false ? "text-urgent" : "text-ink"}`}>
                    {row.ok === true ? "✓ " : row.ok === false ? "✗ " : ""}
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="text-[11px] text-ink-subtle">Checked by AI {relativeTime(done.checked_at)}.</p>
        </>
      ) : (
        <>
          <div className="text-[13px] text-ink">{websiteVerdictLabel(lead)}</div>
          {lead.website_url && (
            <div className="rounded border border-rule bg-surface-alt px-3 py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold text-ink-muted uppercase tracking-[0.14em] font-mono">
                  {isSocialKind(lead.website_kind) ? `Their ${socialLabel(lead.website_kind)}` : "Their site"}
                </span>
                {typeof lead.website_score === "number" && (
                  <span className="mono-num text-[11px] text-ink-subtle">score {lead.website_score}/100</span>
                )}
              </div>
              <a href={lead.website_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] text-action hover:underline break-all">
                <Globe className="h-3.5 w-3.5 flex-none" strokeWidth={1.75} />
                {siteLabel}
                <ExternalLink className="h-3 w-3 flex-none opacity-60" aria-hidden />
              </a>
              {lead.website_issues && lead.website_issues.length > 0 && (
                <ul className="text-[11px] text-ink-muted list-disc pl-4 space-y-0.5">
                  {lead.website_issues.map((issue, i) => (
                    <li key={i}>{issue}</li>
                  ))}
                </ul>
              )}
              <p className="text-[11px] text-ink-subtle">This is the older, free check. Press the button below for the AI check.</p>
            </div>
          )}
        </>
      )}

      {lead.website_url && (
        <WebsiteCheckButton leadId={lead.id} pendingAt={review?.pending_at ?? null} error={review?.error ?? null} checked={!!done} />
      )}

      {/* The demo site we built for them (Build website). */}
      {lead.demo_url && (
        // #rateup-preview: our own visit is never counted as the business looking (lib/sample-site/preview-link.ts).
        <a href={previewHref(lead.demo_url)} target="_blank" rel="noreferrer" className="btn btn-primary w-full">
          Open demo website
          <ExternalLink strokeWidth={1.75} />
        </a>
      )}
      {compareUrl && (
        <a href={compareUrl} target="_blank" rel="noreferrer" className="block text-center text-[13px] text-action hover:underline">
          Their site beside our sample
        </a>
      )}
    </section>
  );
}

function websiteVerdictLabel(lead: Lead): string {
  if (lead.has_website === false) return "No real website — offer a new website";
  const status = lead.website_status;
  if (!status) return "Not checked yet. Press Check website with AI below.";
  if (status.includes("blocked")) return "Site is up but blocked our check. Press Check website with AI below to try again";
  if (status === "timeout") return "Site didn't load in time. Press Check website with AI below to try again";
  if (status === "404" || status === "410") return "Site is gone (page not found) — offer a new website";
  if (status === "dns_error" || status === "conn_refused") return "Their web address doesn't work — offer a new website";
  if (Number.isNaN(Number(status))) return "We couldn't check the site. Press Check website with AI below to try again";
  if (Number(status) >= 500) return "Site is broken (server error) — offer a new website";
  if (Number(status) >= 400) return "We couldn't check the site. Press Check website with AI below to try again";
  const score = lead.website_score;
  return lead.needs_improvement
    ? `Site works but looks weak${score != null ? ` (score ${score}/100)` : ""} — offer a redesign`
    : `Site works and looks good${score != null ? ` (score ${score}/100)` : ""} — offer AI services, not a website`;
}

function InfoRow({ icon, label, value, mono }: { icon: React.ReactNode; label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="p-2 bg-surface-alt rounded">{icon}</div>
      <div className="min-w-0">
        <div className="text-[10px] font-bold text-ink-muted uppercase tracking-[0.14em] font-mono">{label}</div>
        <div className={`text-[13px] font-medium text-ink truncate ${mono ? "font-mono" : ""}`}>{value}</div>
      </div>
    </div>
  );
}

function StageTimeline({ lead, events }: { lead: Lead; events: OutreachEvent[] }) {
  // Each step is "passed" only when concrete evidence exists — never inferred
  // from stage enum alone. A lead at stage='needs_email' must NOT show "Cold
  // email sent" as done just because needs_email sits after outreached in the
  // enum; same for terminal states like 'dead' that would otherwise light up
  // every step.
  const hasReplyEvent = events.some((e) => e.kind === "replied");
  const repliedOrAfter = ["replied", "meeting_booked", "meeting_done", "improved", "handed_over", "closed_won"].includes(lead.stage);
  const meetingDoneOrAfter = ["meeting_done", "improved", "handed_over", "closed_won"].includes(lead.stage);

  const steps: { title: string; hint?: string; passed: boolean }[] = [
    { title: "Lead captured", hint: "Source: Google Maps", passed: true },
    { title: "Enriched", hint: lead.brand_color ? `Brand color extracted (${lead.brand_color})` : "Photos + brand", passed: !!lead.brand_color },
    { title: "Site generated", hint: "Astro multi-page build", passed: !!lead.demo_url },
    { title: "Deployed", hint: lead.demo_url ?? "Cloudflare Pages", passed: !!lead.demo_url },
    { title: "Replied", hint: "Awaiting triage", passed: hasReplyEvent || repliedOrAfter },
    { title: "Meeting done", hint: "Decide: improve or handover", passed: meetingDoneOrAfter },
    { title: "Handed over", hint: lead.custom_domain ? `Live on ${lead.custom_domain}` : undefined, passed: lead.stage === "handed_over" && !!lead.custom_domain },
  ];

  // "Current" = the next unmet step, i.e. where operator attention sits. For
  // terminal stages (dead / closed_lost / closed_won) we suppress it — nothing
  // is "in progress" anymore.
  const terminal = ["dead", "closed_lost", "closed_won"].includes(lead.stage);
  const currentIdx = terminal ? -1 : steps.findIndex((s) => !s.passed);

  return (
    <section className="bg-surface border border-rule rounded-lg p-6">
      <h2 className="eyebrow mb-6">Stage timeline</h2>
      <div className="relative flex flex-col gap-7 ml-3">
        <div className="absolute left-0 top-2 bottom-2 w-px bg-rule" />
        {steps.map((s, i) => {
          const current = i === currentIdx;
          return (
            <div key={s.title} className="relative pl-8 flex flex-col">
              <div
                className={[
                  "absolute left-[-4px] top-1 h-2 w-2 rounded-full border-2 border-surface",
                  current ? "bg-action ring-4 ring-action/15" : s.passed ? "bg-positive" : "bg-ink-subtle/40",
                ].join(" ")}
              />
              <div className="flex justify-between items-start">
                <span
                  className={`text-[13px] font-semibold ${current ? "text-action" : s.passed ? "text-ink" : "text-ink-subtle"}`}
                >
                  {s.title}
                </span>
              </div>
              {s.hint && s.passed && (
                <p className="text-[11px] mt-1 text-ink-muted">{s.hint}</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function OutreachLog({ events }: { events: OutreachEvent[] }) {
  if (events.length === 0) {
    return (
      <section className="bg-surface border border-rule rounded-lg p-6 text-[13px] text-ink-muted">
        <h2 className="eyebrow mb-3">Outreach log</h2>
        No outreach events yet.
      </section>
    );
  }
  return (
    <section className="bg-surface border border-rule rounded-lg">
      <div className="px-6 py-4 border-b border-rule flex justify-between items-center">
        <h2 className="eyebrow">Outreach log</h2>
        <span className="mono-num text-[11px] bg-surface-alt px-2 py-0.5 rounded text-ink-muted">
          {events.length} {events.length === 1 ? "event" : "events"}
        </span>
      </div>
      <div className="p-3">
        <OutreachLogTable events={events} />
      </div>
    </section>
  );
}

function NotesPreview({ notes }: { notes: string | null }) {
  if (!notes) return null;
  return (
    <section className="bg-surface border border-rule rounded-lg p-6">
      <h2 className="eyebrow mb-3">Operator notes</h2>
      <pre className="text-[13px] text-ink whitespace-pre-wrap font-sans leading-relaxed">{notes}</pre>
    </section>
  );
}

// ── Verification status chip ──────────────────────────────────────────────────

type VerifTone = "positive" | "urgent" | "warning" | "neutral";


