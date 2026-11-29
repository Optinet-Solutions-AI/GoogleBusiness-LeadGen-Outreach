/**
 * campaigns/send-now.ts — "Send now" on a running batch email campaign (29 Nov 2026).
 *
 * Inputs:  campaign id; its leads whose first email (step 1 plan carries this campaign_id) hasn't gone yet
 * Outputs: those first emails released now (lib/email/release-now.ts); the email tick started now
 * Used by: app/api/campaigns/[id]/send-now/route.ts
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { triggerJob } from "@/lib/services/cloud-run";
import { releaseFirstEmails } from "@/lib/email/release-now";

export async function sendNowCampaign(campaignId: string, opts: { oidcToken: string | null }): Promise<{ ok: true; emails: number } | { ok: false; message: string }> {
  const db = getDb();
  const { data: c } = await db.from("call_campaigns").select("id,status,channel").eq("id", campaignId).maybeSingle();
  const camp = c as { status: string; channel: string } | null;
  if (!camp) return { ok: false, message: "Campaign not found." };
  if (camp.channel !== "email" || camp.status !== "active") return { ok: false, message: "Only a running email campaign can send now." };
  const { data, error } = await db
    .from("leads")
    .select("id")
    .eq("seq_status", "active")
    .eq("seq_step", 0)
    .eq("seq_copy_overrides->1->>campaign_id", campaignId)
    .limit(2000);
  if (error) throw new Error(error.message);
  const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
  if (!ids.length) return { ok: false, message: "No first emails are waiting on this campaign." };
  const emails = await releaseFirstEmails(ids);
  await triggerJob({ MODE: "sequence" }, { oidcToken: opts.oidcToken }).catch(() => undefined);
  return { ok: true, emails };
}
