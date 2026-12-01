/**
 * verify/free-check.ts — check every email a search finds, by itself, with the free steps only (1 Dec 2026, operator:
 * "why do we have email not checked … check the emails, no need to do it manually").
 *
 * Inputs:  an email (format, junk / typo / throwaway / no-reply filters, does the domain take mail: DNS); for a
 *          search, its leads with an email and no check yet
 * Outputs: freeCheckEmail → VerifyResult ("likely" = looks OK and sendable, "invalid" = bad, "unknown" = DNS
 *          couldn't answer) · checkLeadEmails / checkSearchEmails → the verdicts saved on the leads
 *          (verification_status, verified_at, the audit columns)
 * Used by: lib/pipeline/stage-1-scrape.ts (end of every search and of a resumed one), scripts/check-lead-emails.ts
 *
 * Never a paid checker (Hunter / ZeroBounce / MillionVerifier): those stay available on the "Verify emails" button.
 * "likely" is what the operator decided is good enough to send (18 Nov 2026). Never throws into the search.
 */
import "@/lib/server-guard";
import { getDb } from "@/lib/db";
import { getLogger } from "@/lib/logger";
import { runLadder } from "@/lib/services/email-validator";
import { checkSyntax } from "@/lib/services/email-validator/syntax-check";
import { checkMx } from "@/lib/services/email-validator/dns-check";
import type { VerifyResult } from "@/lib/services/email-validator/types";
import { buildLeadUpdate } from "./verify-lead";

const log = getLogger("free-email-check");
const PARALLEL = 5;

/** The free steps of the ladder; the SMTP and paid steps are switched off. */
export function freeCheckEmail(email: string, o: { mx?: typeof checkMx } = {}): Promise<VerifyResult> {
  return runLadder(email.trim(), {
    syntax: checkSyntax,
    mx: o.mx ?? checkMx,
    catchAll: async () => ({ status: "unknown", decisive: false, raw: "disabled" }),
    smtp: async () => ({ status: "unknown", decisive: false, raw: "disabled" }),
    hunter: async () => null,
    zerobounce: async () => null,
    millionverifier: async () => null,
  });
}

export interface CheckDeps {
  check(email: string): Promise<VerifyResult>;
  save(leadId: string, patch: Record<string, unknown>): Promise<void>;
}

const realDeps: CheckDeps = {
  check: (email) => freeCheckEmail(email),
  save: async (id, patch) => {
    const { error } = await getDb().from("leads").update(patch).eq("id", id);
    if (error) throw new Error(error.message);
  },
};

/** Check these leads' emails (a few at a time) and save each verdict. A failed check is skipped, never thrown. */
export async function checkLeadEmails(
  leads: { id: string; email: string | null }[],
  deps: CheckDeps = realDeps,
): Promise<{ checked: number; byStatus: Record<string, number> }> {
  const todo = leads.filter((l) => l.email?.trim());
  const byStatus: Record<string, number> = {};
  let checked = 0;
  for (let i = 0; i < todo.length; i += PARALLEL) {
    await Promise.all(
      todo.slice(i, i + PARALLEL).map(async (l) => {
        try {
          const r = await deps.check(l.email as string);
          await deps.save(l.id, buildLeadUpdate(r, new Date().toISOString()));
          byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
          checked += 1;
        } catch (err) {
          log.warn({ lead_id: l.id, err: String(err).slice(0, 160) }, "free_check.failed");
        }
      }),
    );
  }
  return { checked, byStatus };
}

/** Every lead of a search with an email that was never checked (or came back unknown). Never throws. */
export async function checkSearchEmails(batchId: string): Promise<{ checked: number; byStatus: Record<string, number> }> {
  try {
    const { data, error } = await getDb()
      .from("leads")
      .select("id,email")
      .eq("batch_id", batchId)
      .not("email", "is", null)
      .neq("email", "")
      .or("verified_at.is.null,verification_status.is.null,verification_status.eq.unknown")
      .limit(1000);
    if (error) throw new Error(error.message);
    const r = await checkLeadEmails((data ?? []) as { id: string; email: string | null }[]);
    log.info({ batch_id: batchId, ...r }, "free_check.search_done");
    return r;
  } catch (err) {
    log.warn({ batch_id: batchId, err: String(err).slice(0, 200) }, "free_check.search_failed");
    return { checked: 0, byStatus: {} };
  }
}
