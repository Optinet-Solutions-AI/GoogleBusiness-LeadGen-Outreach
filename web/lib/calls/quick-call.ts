/**
 * calls/quick-call.ts — "Call with AI" for one lead: put it in the standing Quick calls campaign.
 *
 * Inputs:  lead id + the greeting name the operator confirmed in the call preview (null = no name) + an optional
 *          test number typed in the preview (e.g. the operator's own, to try the agent)
 * Outputs: { queued, campaign_id, message } — or { queued: false, message } with the plain reason.
 *          Saves the greeting on the member (campaign_leads.call_name); the dialler sends it to Voizo.
 *          A test number is saved on the member only (campaign_leads.call_phone, migration 060): that call dials
 *          it, the lead's own phone is never changed, and the member is reset so the test can be repeated.
 * Used by: app/api/leads/[id]/call/route.ts (lead page + leads-list buttons)
 *
 * The AI caller only dials members of an ACTIVE call campaign (lib/pipeline/call-scheduler.ts, every 15 min).
 * Instead of making the operator build a campaign for one lead, we keep one standing campaign per country,
 * "Quick calls (AI) · <country>", active, dialled any time (callCampaignOpen; CRM campaigns keep their hours), and add the lead to it.
 * The same gates as the scheduler apply up front so the operator hears "why not" immediately.
 */
import { STOP_TEXT, outreachStopped } from "@/lib/outreach-stop";
import { listAgents, resolveAgentCampaign } from "./voice-agents";
import "@/lib/server-guard";
import { getTestMode, testRecipient } from "@/lib/test-mode";

export const TEST_NO_PHONE_TEXT = "Test mode is on and the Test list has no test phone, so the call wasn't queued. Add one on the Test list page.";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { addMembers } from "@/lib/campaigns/add-members";
import { campaignTimezone } from "@/lib/call-hours";
import { isVoizoConfigured, listScripts } from "@/lib/services/voizo";
import { callBlock } from "@/lib/leads/contact-readiness";
import { cleanGreetingName } from "@/lib/calls/greeting-name";
import { isMissingColumn } from "@/lib/db-errors";
import { toE164 } from "@/lib/phone";

const log = getLogger("quick-call");

export { QUICK_CALL_PREFIX } from "@/lib/call-hours";
import { QUICK_CALL_PREFIX } from "@/lib/call-hours";

export function quickCampaignName(countryCode: string | null): string {
  return `${QUICK_CALL_PREFIX} · ${(countryCode ?? "xx").toUpperCase()}`;
}

export interface QuickCallResult {
  queued: boolean;
  campaign_id: string | null;
  message: string;
}

export async function queueQuickCall(
  leadId: string,
  opts: {
    greetingName?: string | null;
    testPhone?: string | null;
    agentId?: string | null;
    /** The Voizo script itself (a Brain job's offer), when no agent row is picked. */
    voizoCampaignId?: string | null;
    /** The offer picked in Call with AI (1 Dec 2026): its Voizo script calls, unless an agent row was picked. */
    offer?: string | null;
  } = {},
): Promise<QuickCallResult> {
  if (!isVoizoConfigured()) {
    return { queued: false, campaign_id: null, message: "AI calling isn't connected (no Voizo key). Ask the admin." };
  }
  const db = getDb();
  const { data, error } = await db
    .from("leads")
    .select("id,business_name,phone,country_code,lifecycle_stage,call_status,email,verification_status,signal_type,primary_offer")
    .eq("id", leadId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Lead not found");
  const lead = data as {
    id: string; business_name: string; phone: string | null; country_code: string | null;
    lifecycle_stage: string | null; call_status: string | null; email: string | null; verification_status: string | null; signal_type?: string | null; primary_offer?: string | null;
  };
  const country = (lead.country_code ?? "us").toLowerCase();
  const typed = opts.testPhone?.trim() || null;
  let testPhone = typed ? toE164(typed, country) : null;
  if (typed && !testPhone) {
    return { queued: false, campaign_id: null, message: "That number doesn't look right. Type it with the country code, e.g. +1 512 555 0123." };
  }
  // A test number stands in for the lead's phone; every other rule (country, do-not-call, earlier result) still applies.
  const block = callBlock({ ...lead, phone: testPhone ?? lead.phone });
  if (block) return { queued: false, campaign_id: null, message: block };
  // Emergency stop: nothing new is queued while it is on.
  if (await outreachStopped()) return { queued: false, campaign_id: null, message: STOP_TEXT };
  // Test mode (075; redirect since 28 Nov 2026): a real number is queued to a test phone instead, saved on the queue
  // entry like a typed test number. No test phone on the list → refused, nothing queued.
  const tm = await getTestMode();
  if (tm.on) {
    const dial = testRecipient(tm, "phone", testPhone ?? toE164(lead.phone, country) ?? lead.phone);
    if (!dial) return { queued: false, campaign_id: null, message: TEST_NO_PHONE_TEXT };
    if (dial.redirected) testPhone = toE164(dial.to, country) ?? dial.to;
  }

  const name = quickCampaignName(country);
  let campaignId: string | null = null;
  const { data: existing } = await db
    .from("call_campaigns")
    .select("id,status")
    .eq("channel", "call")
    .eq("name", name)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing) {
    campaignId = (existing as { id: string }).id;
    if ((existing as { status: string }).status !== "active") {
      await db.from("call_campaigns").update({ status: "active" }).eq("id", campaignId);
    }
  } else {
    const { data: camp, error: cErr } = await db
      .from("call_campaigns")
      .insert({
        name,
        source: "manual",
        channel: "call",
        country_code: country,
        call_days: [1, 2, 3, 4, 5, 6, 7],
        call_start_hour: 9,
        call_end_hour: 20,
        timezone: campaignTimezone(country),
        status: "active",
      })
      .select("id")
      .single();
    if (cErr || !camp) throw new Error(`campaign insert failed: ${cErr?.message}`);
    campaignId = (camp as { id: string }).id;
  }

  // The Voizo script picked in Call with AI (voice_agents, migration 064); null = Voizo's default script.
  const voizoCampaignId = opts.agentId
    ? resolveAgentCampaign((await listAgents().catch(() => ({ agents: [] }))).agents, opts.agentId)
    : (opts.voizoCampaignId ?? (opts.offer ? await scriptForOffer(opts.offer) : null));

  if (testPhone) {
    const r = await queueTestCall(campaignId, lead, testPhone, cleanGreetingName(opts.greetingName), country);
    return r.queued ? { ...r, message: r.message + (await saveAgentChoice(campaignId, leadId, voizoCampaignId)) } : r;
  }

  const added = await addMembers(db, { id: campaignId, channel: "call" }, [leadId]);
  log.info({ lead_id: leadId, campaign_id: campaignId, added }, "quick_call.queued");
  // A real call never goes to a number typed for an earlier test.
  if (added.added === 1 || added.skipped.already_member) await clearTestNumber(campaignId, leadId);
  const queued = added.added === 1 || Boolean(added.skipped.already_member);
  const nameNote = queued
    ? (await saveGreetingName(campaignId, leadId, cleanGreetingName(opts.greetingName))) + (await saveAgentChoice(campaignId, leadId, voizoCampaignId))
    : "";
  if (added.added === 1) {
    return {
      queued: true,
      campaign_id: campaignId,
      message: `${lead.business_name} is queued. The AI calls within about 15 minutes, any time of day (Voizo's own calling hours still apply). The result shows here and in the CRM.${nameNote}`,
    };
  }
  if (added.skipped.already_member) {
    return { queued: true, campaign_id: campaignId, message: `${lead.business_name} is already in the call queue — the AI calls it in the next window.${nameNote}` };
  }
  if (added.skipped.suppressed) return { queued: false, campaign_id: campaignId, message: "This lead is on the do-not-contact list." };
  return { queued: false, campaign_id: campaignId, message: "This lead can't be reached by phone." };
}

/**
 * Queue (or re-queue) this lead's call to a test number. Upserts the member as fresh (pending, no attempts) so the
 * same lead can be tested again, and stores the number on the member only. Needs migration 060.
 */
async function queueTestCall(
  campaignId: string,
  lead: { id: string; business_name: string },
  phone: string,
  name: string | null,
  country: string,
): Promise<QuickCallResult> {
  const { error } = await getDb()
    .from("campaign_leads")
    .upsert(
      { campaign_id: campaignId, lead_id: lead.id, status: "pending", call_attempts: 0, next_call_at: null, call_phone: phone, call_name: name },
      { onConflict: "campaign_id,lead_id" },
    );
  if (error) {
    if (isMissingColumn(error, "call_phone")) {
      return { queued: false, campaign_id: campaignId, message: "Test numbers need database update 060 first. Nothing was queued." };
    }
    throw new Error(`test call queue failed: ${error.message}`);
  }
  log.info({ lead_id: lead.id, campaign_id: campaignId }, "quick_call.test_queued");
  return {
    queued: true,
    campaign_id: campaignId,
    message: `Test call queued to ${phone} (not ${lead.business_name}'s number). The AI calls within about 15 minutes, any time of day (Voizo's own calling hours still apply). The result is saved on this lead.`,
  };
}

async function clearTestNumber(campaignId: string, leadId: string): Promise<void> {
  const { error } = await getDb().from("campaign_leads").update({ call_phone: null }).eq("campaign_id", campaignId).eq("lead_id", leadId);
  if (error && !isMissingColumn(error, "call_phone")) log.warn({ lead_id: leadId, err: error.message }, "quick_call.test_clear_failed");
}

/**
 * Store the chosen Voizo script on the queue entry (campaign_leads.voizo_campaign_id, migration 064); null = Voizo's
 * default. Returns a note for the operator when it couldn't be saved.
 */
async function saveAgentChoice(campaignId: string, leadId: string, voizoCampaignId: string | null): Promise<string> {
  const { error } = await getDb()
    .from("campaign_leads")
    .update({ voizo_campaign_id: voizoCampaignId })
    .eq("campaign_id", campaignId)
    .eq("lead_id", leadId);
  if (!error) return "";
  if (isMissingColumn(error, "voizo_campaign_id")) {
    return voizoCampaignId ? " The chosen agent isn't saved yet (database update 064 pending), so Voizo's default script calls." : "";
  }
  log.warn({ lead_id: leadId, err: error.message }, "quick_call.agent_save_failed");
  return voizoCampaignId ? " The chosen agent couldn't be saved, so Voizo's default script calls." : "";
}

/** Store the confirmed greeting on the queue entry. Returns a note for the operator when it couldn't be saved. */
async function saveGreetingName(campaignId: string, leadId: string, name: string | null): Promise<string> {
  const { error } = await getDb()
    .from("campaign_leads")
    .update({ call_name: name })
    .eq("campaign_id", campaignId)
    .eq("lead_id", leadId);
  if (!error) return "";
  if (isMissingColumn(error, "call_name")) {
    return name ? " The greeting name isn't saved yet (database update 059 pending), so the agent won't use a name." : "";
  }
  log.warn({ lead_id: leadId, err: error.message }, "quick_call.name_save_failed");
  return name ? " The greeting name couldn't be saved, so the agent won't use a name." : "";
}

/** The Voizo script (campaign id) that pitches this offer and can dial; null when there is none / Voizo is unreachable. */
export async function scriptForOffer(offer: string): Promise<string | null> {
  const r = await listScripts().catch(() => null);
  if (!r?.ok) return null;
  return r.data.scripts.find((s) => s.offerKey === offer && s.canDial !== false)?.campaignId ?? null;
}
