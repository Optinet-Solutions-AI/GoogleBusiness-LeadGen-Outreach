/**
 * analytics.ts — outreach funnel metrics: Found → Contacted → Replied → Interested → Won, across every channel.
 *
 * Inputs:  Supabase rows — leads, outreach_events, batches (read-only)
 * Outputs: CampaignAnalytics — the numbers an operator needs to NOT run a campaign blind
 * Used by: app/(dashboard)/page.tsx, app/(dashboard)/analytics/page.tsx, app/(dashboard)/batches/[id]/page.tsx,
 *          app/(dashboard)/campaigns/[id]/page.tsx, app/api/batches/[id]/metrics/route.ts,
 *          app/api/campaigns/[id]/metrics/route.ts
 *
 * Aggregation is done in JS over paged reads (Supabase returns at most 1,000 rows a read), mirroring the
 * "fetch-then-partition" pattern in app/(dashboard)/page.tsx — cheaper than many COUNT queries.
 * A lead counts once per step; each step is widened with every later one (won ⊆ interested ⊆ replied ⊆ contacted).
 */

import "@/lib/server-guard";
import { safeDb } from "./safe-db";
import { OFFERS, OFFER_LABEL, type Offer } from "./offers";
import { realEvents, realEventsOnly, realOnly, testLabelReady } from "./test-data";
import { chunks, paged } from "./analytics/cost-per-reply-load";

// ── Row shapes (only the columns we read) ────────────────────────────────
interface LeadRow {
  id: string;
  qualified: boolean | null;
  lifecycle_stage: string | null;
  primary_offer: string | null;
  stage: string | null;
  reply_category: string | null;
}
interface EventRow {
  lead_id: string | null;
  kind: string;
}

export type ChannelKey = "email" | "form" | "call" | "dm" | "sms";

/** The events that say "we reached out" on each channel. */
export const CONTACT_KINDS: Record<ChannelKey, string[]> = {
  email: ["email_sent"],
  form: ["contact_form_sent"],
  call: ["call_placed"],
  dm: ["dm_sent"],
  sms: ["sms_sent"],
};
/** Any answer from the business: an email reply, a call that ended yes or no, a sample-site claim, a form submit. */
export const REPLY_KINDS = ["email_reply", "call_qualified", "call_declined", "sample_claimed", "form_submitted"];
/** The answers that mean "yes". */
export const INTERESTED_KINDS = ["call_qualified", "sample_claimed"];
export const REPLIED_STAGES = ["replied", "meeting_booked", "meeting_done", "improved", "handed_over", "closed_won"];
export const INTERESTED_STAGES = ["meeting_booked", "meeting_done", "improved", "handed_over", "closed_won"];
const WON_STAGES = ["closed_won"];

const CHANNEL_LABEL: Record<ChannelKey, string> = {
  email: "Email",
  form: "Contact form",
  call: "AI call",
  dm: "DM",
  sms: "Text",
};
const CHANNEL_ORDER: ChannelKey[] = ["email", "form", "call", "dm", "sms"];

// ── Output shape ─────────────────────────────────────────────────────────
export interface FunnelStep {
  key: string;
  label: string;
  count: number;
}
export interface ChannelCount {
  key: ChannelKey;
  label: string;
  count: number;
}
export interface OfferRow {
  offer: Offer;
  label: string;
  replied: number;
  won: number;
}
export interface CampaignAnalytics {
  /** Ordered funnel: found → contacted → replied → interested → won. */
  funnel: FunnelStep[];
  /** Leads reached on each channel (a lead on two channels counts in both; Contacted counts it once). */
  by_channel: ChannelCount[];
  /** Key conversion rates (0–100, one decimal), null when the denominator is 0. */
  rates: {
    reply: number | null; // contacted → replied
    interested: number | null; // replied → interested
    win: number | null; // found → won
  };
  /** Operational health — what needs attention right now. */
  monitoring: {
    suppressed: number; // leads on DNC / opted-out — excluded from future sends
  };
  /** Money. actual_* are null until the live provider reports per-send cost. */
  cost: {
    estimated_usd: number;
    actual_usd: number | null;
  };
  by_offer: OfferRow[];
  /** True when nothing has gone out yet — the dashboard shows a "ready, not blind" empty state. */
  is_empty: boolean;
}

const SUPPRESSED_LIFECYCLE = new Set(["dnc", "unsubscribed"]);
const LEAD_COLUMNS = "id,qualified,lifecycle_stage,primary_offer,stage,reply_category";

/** distinct lead_ids among events whose kind is one of `kinds`. */
function leadsWithKind(events: EventRow[], kinds: string[]): Set<string> {
  const want = new Set(kinds);
  const out = new Set<string>();
  for (const e of events) if (e.lead_id && want.has(e.kind)) out.add(e.lead_id);
  return out;
}

function rate(numer: number, denom: number): number | null {
  if (denom <= 0) return null;
  return +((numer / denom) * 100).toFixed(1);
}

/**
 * Pure metric computation — no I/O, so it unit-tests cleanly. `events` must already be
 * scoped to the leads in `leads` (the loader filters by the scope's lead-id set).
 */
export function computeAnalytics(
  leads: LeadRow[],
  events: EventRow[],
  estimatedUsd: number,
): CampaignAnalytics {
  const qualified = leads.filter((l) => l.qualified !== false);
  const ids = new Set(qualified.map((l) => l.id));
  const mine = events.filter((e) => e.lead_id && ids.has(e.lead_id));

  const channelSets = {} as Record<ChannelKey, Set<string>>;
  for (const key of CHANNEL_ORDER) channelSets[key] = leadsWithKind(mine, CONTACT_KINDS[key]);

  // Each step is unioned with every later one, so a step never counts fewer leads than the next.
  const stageIn = (l: LeadRow, stages: string[]) => stages.includes(l.stage ?? "");
  const wonSet = new Set(qualified.filter((l) => stageIn(l, WON_STAGES)).map((l) => l.id));
  const interestedSet = new Set(wonSet);
  for (const id of leadsWithKind(mine, INTERESTED_KINDS)) interestedSet.add(id);
  for (const l of qualified) {
    if (stageIn(l, INTERESTED_STAGES) || l.reply_category === "interested") interestedSet.add(l.id);
  }
  const repliedSet = new Set(interestedSet);
  for (const id of leadsWithKind(mine, REPLY_KINDS)) repliedSet.add(id);
  for (const l of qualified) if (stageIn(l, REPLIED_STAGES)) repliedSet.add(l.id);
  const contactedSet = new Set(repliedSet);
  for (const key of CHANNEL_ORDER) for (const id of channelSets[key]) contactedSet.add(id);

  const funnel: FunnelStep[] = [
    { key: "found", label: "Found", count: qualified.length },
    { key: "contacted", label: "Contacted", count: contactedSet.size },
    { key: "replied", label: "Replied", count: repliedSet.size },
    { key: "interested", label: "Interested", count: interestedSet.size },
    { key: "won", label: "Won", count: wonSet.size },
  ];

  const byChannel: ChannelCount[] = CHANNEL_ORDER.map((key) => ({
    key,
    label: CHANNEL_LABEL[key],
    count: channelSets[key].size,
  }));

  // Monitoring — from lifecycle_stage on leads.
  const suppressed = qualified.filter(
    (l) => SUPPRESSED_LIFECYCLE.has(l.lifecycle_stage ?? ""),
  ).length;

  // By offer — which pitch actually gets answers and wins (attributed via the lead's primary_offer).
  const byOffer: OfferRow[] = OFFERS.map((offer) => ({
    offer,
    label: OFFER_LABEL[offer],
    replied: qualified.filter((l) => l.primary_offer === offer && repliedSet.has(l.id)).length,
    won: qualified.filter((l) => l.primary_offer === offer && wonSet.has(l.id)).length,
  }));

  const estimated = +estimatedUsd.toFixed(2);
  return {
    funnel,
    by_channel: byChannel,
    rates: {
      reply: rate(repliedSet.size, contactedSet.size),
      interested: rate(interestedSet.size, repliedSet.size),
      win: rate(wonSet.size, qualified.length),
    },
    monitoring: { suppressed },
    cost: {
      estimated_usd: estimated,
      actual_usd: null,
    },
    by_offer: byOffer,
    is_empty: contactedSet.size === 0,
  };
}

/** The only events the funnel reads: every channel's "reached out" plus every kind of answer. */
const FUNNEL_KINDS = [...Object.values(CONTACT_KINDS).flat(), ...REPLY_KINDS];

type Db = Parameters<Parameters<typeof safeDb>[0]>[0];

/** Events of the funnel kinds for these leads: lead-id chunks read in parallel, each page by page (Supabase caps a read at 1,000 rows). */
async function readEventsFor(db: Db, leadIds: string[]): Promise<EventRow[]> {
  const parts = await Promise.all(
    chunks(leadIds, 100).map((ids) =>
      paged<EventRow>((from, to) =>
        db.from("outreach_events").select("lead_id,kind").in("lead_id", ids).in("kind", FUNNEL_KINDS).order("id").range(from, to),
      ),
    ),
  );
  return parts.flat();
}

/** All-time: one paged query over the funnel kinds; with real-only on, test leads' events are dropped in SQL. */
async function readAllEvents(db: Db, real: boolean): Promise<EventRow[]> {
  return paged<EventRow>((from, to) =>
    realEventsOnly(db.from("outreach_events").select(realEvents("lead_id,kind", real)).in("kind", FUNNEL_KINDS), real).order("id").range(from, to),
  );
}

/**
 * Load + compute analytics for one batch (campaign) or, when `batchId` is omitted, all-time.
 * `realOnly` leaves test leads and test batches out (once migration 085 is there), like Today does.
 * Reads are paged (Supabase returns at most 1,000 rows a read) and events are scoped in SQL to the leads read.
 * Resilient: a DB hiccup or a not-yet-applied table yields an empty (zeroed) result rather than
 * throwing, so the dashboard always renders.
 */
export async function loadAnalytics(opts: { batchId?: string; realOnly?: boolean } = {}): Promise<CampaignAnalytics> {
  const { batchId } = opts;
  const empty = computeAnalytics([], [], 0);

  return safeDb<CampaignAnalytics>(async (db) => {
    const hideTest = opts.realOnly === true && (await testLabelReady());
    const [leads, batches] = await Promise.all([
      paged<LeadRow>((from, to) => {
        const q = realOnly(db.from("leads").select(LEAD_COLUMNS).neq("qualified", false), hideTest);
        return (batchId ? q.eq("batch_id", batchId) : q).order("id").range(from, to);
      }),
      paged<{ estimated_cost_usd: number | null }>((from, to) => {
        const q = realOnly(db.from("batches").select("estimated_cost_usd"), hideTest);
        return (batchId ? q.eq("id", batchId) : q).order("id").range(from, to);
      }),
    ]);
    const events = batchId ? await readEventsFor(db, leads.map((l) => l.id)) : await readAllEvents(db, hideTest);
    const estimated = batches.reduce((sum, b) => sum + (b.estimated_cost_usd ?? 0), 0);
    return computeAnalytics(leads, events, estimated);
  }, empty);
}

/**
 * Campaign-scoped analytics: same shape as loadAnalytics, but scoped to a campaign's
 * snapshot membership (campaign_leads) instead of a batch. Reuses computeAnalytics.
 */
export async function loadCampaignAnalytics(campaignId: string): Promise<CampaignAnalytics> {
  const empty = computeAnalytics([], [], 0);
  return safeDb<CampaignAnalytics>(async (db) => {
    const members = await paged<{ lead_id: string }>((from, to) =>
      db.from("campaign_leads").select("lead_id").eq("campaign_id", campaignId).order("lead_id").range(from, to),
    );
    if (members.length === 0) return empty;
    const leads: LeadRow[] = [];
    const parts = await Promise.all(
      chunks(members.map((m) => m.lead_id), 100).map((ids) =>
        paged<LeadRow>((from, to) =>
          db.from("leads").select(LEAD_COLUMNS).in("id", ids).neq("qualified", false).order("id").range(from, to),
        ),
      ),
    );
    leads.push(...parts.flat());
    const events = await readEventsFor(db, leads.map((l) => l.id));
    return computeAnalytics(leads, events, 0);
  }, empty);
}
