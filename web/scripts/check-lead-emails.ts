/**
 * scripts/check-lead-emails.ts — check every lead's email that was never checked, with the free steps only
 * (format, junk filters, does the domain take mail). No paid checker is called.
 *
 * Inputs:  leads with an email and no check yet (or "unknown"); `--limit=N` (default 2000)
 * Outputs: verification_status (+ verified_at, audit columns) saved on each lead; a count by result
 * Used by: the operator / Claude, once after 1 Dec 2026 (searches now check their emails themselves:
 *          lib/verify/free-check.ts in stage 1)
 *
 * Run from web/: npx tsx scripts/check-lead-emails.ts
 */
import { config as loadEnv } from "dotenv";
import path from "node:path";

loadEnv({ path: path.resolve(process.cwd(), "..", ".env") });

async function main() {
  const { getDb } = await import("@/lib/db");
  const { checkLeadEmails } = await import("@/lib/verify/free-check");
  const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? 2000);
  const { data, error } = await getDb()
    .from("leads")
    .select("id,email")
    .not("email", "is", null)
    .neq("email", "")
    .or("verified_at.is.null,verification_status.is.null,verification_status.eq.unknown")
    .limit(limit);
  if (error) throw new Error(error.message);
  const leads = (data ?? []) as { id: string; email: string | null }[];
  console.log(`leads to check: ${leads.length}`);
  const r = await checkLeadEmails(leads);
  console.log(JSON.stringify(r));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
