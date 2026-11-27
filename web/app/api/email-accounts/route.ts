/**
 * api/email-accounts/route.ts — GET: active sending mailboxes for the Sender pickers.
 *
 * GET → { mailboxes: [{ email, from_name }] } (active + SMTP-configured only)
 *     ?paused=1 → paused mailboxes too, each with { paused: true|false } (the Send email window lists them greyed out,
 *     27 Nov 2026; migration 077 for the pause columns is not needed: status 'paused' is enough)
 * Used by: the New-campaign wizard's Sender dropdown (email channel); components/outreach/useEmailCompose.ts (?paused=1).
 * Pure read, no paid calls.
 */
import { withApi } from "@/lib/api-wrap";
import { ok, fail } from "@/lib/response";
import { isDbConfigured } from "@/lib/safe-db";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export const GET = withApi(async (req: Request) => {
  if (!isDbConfigured()) return fail("Supabase not configured", 503);
  const withPaused = new URL(req.url).searchParams.get("paused") === "1";
  const { data, error } = await getDb()
    .from("email_accounts")
    .select("email,from_name,status")
    .in("status", withPaused ? ["active", "paused"] : ["active"])
    .not("smtp_host", "is", null)
    .order("created_at", { ascending: true });
  if (error) return fail(error.message, 502);
  const rows = (data ?? []) as { email: string; from_name: string | null; status: string }[];
  return ok({
    mailboxes: rows.map((m) => (withPaused ? { email: m.email, from_name: m.from_name, paused: m.status === "paused" } : { email: m.email, from_name: m.from_name })),
  });
});
