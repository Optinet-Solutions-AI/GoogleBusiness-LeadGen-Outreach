/**
 * test-mode-activity.ts — the "Sent in Test mode" list: what the app really sent while Test mode redirected it, and
 * what goes out next (29 Nov 2026: "I want to know if our automation contacts"). Pure.
 *
 * Inputs:  outbound emails, contact form runs, AI call attempts (last 7 days); scheduled emails / forms / calls
 * Outputs: activityRows (redirected sends only, newest first) · comingUp (next 48 hours, soonest first, with the test
 *          address / form / phone each goes to)
 * Used by: lib/test-mode-activity-load.ts → app/api/test-mode/activity → components/TestListClient.tsx
 *
 * Only redirected sends are listed: an email with a "[TEST → real]" subject, a form filled on the test form's host, a
 * call flagged as a test number. A live send never appears here.
 */
import { testRecipient, testTagAddress, type TestMode } from "./test-mode-rules";

export type ActivityKind = "email" | "form" | "call";

export interface ActivityRow {
  at: string;
  kind: ActivityKind;
  business: string;
  realTo: string | null;
  testTo: string;
  result: string;
}

const hostOf = (u: string | null | undefined): string | null => {
  try {
    return u ? new URL(u).hostname.toLowerCase().replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};

export function activityRows(o: {
  emails: { created_at: string; to_addr: string | null; subject: string | null; from_addr: string | null; business: string }[];
  forms: { created_at: string; status: string; contact_url: string | null; business: string }[];
  calls: { created_at: string; status: string; phone: string | null; business: string; test: boolean }[];
  testHost: string | null;
}): ActivityRow[] {
  const out: ActivityRow[] = [];
  for (const e of o.emails) {
    const real = testTagAddress(e.subject);
    if (!real || !e.to_addr) continue;
    out.push({ at: e.created_at, kind: "email", business: e.business, realTo: real, testTo: e.to_addr, result: e.from_addr ? `sent from ${e.from_addr}` : "sent" });
  }
  const testHost = o.testHost?.toLowerCase().replace(/^www\./, "") ?? null;
  for (const f of o.forms) {
    if (!testHost || hostOf(f.contact_url) !== testHost) continue;
    out.push({ at: f.created_at, kind: "form", business: f.business, realTo: null, testTo: f.contact_url ?? "", result: f.status });
  }
  for (const c of o.calls) {
    if (!c.test) continue;
    out.push({ at: c.created_at, kind: "call", business: c.business, realTo: null, testTo: c.phone ?? "", result: c.status });
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export interface ComingRow {
  at: string;
  kind: ActivityKind;
  business: string;
  testTo: string;
}

const NONE = "nothing (no test contact of this kind on the list)";

export function comingUp(
  m: TestMode,
  testForm: string | null,
  o: { emails: { business: string; email: string | null; at: string }[]; forms: { business: string; at: string }[]; calls: { business: string; phone: string | null; at: string }[] },
  now: Date,
): ComingRow[] {
  const until = now.getTime() + 48 * 3_600_000;
  const soon = (at: string) => Date.parse(at) <= until;
  const out: ComingRow[] = [];
  for (const e of o.emails) if (soon(e.at)) out.push({ at: e.at, kind: "email", business: e.business, testTo: testRecipient(m, "email", e.email)?.to ?? NONE });
  for (const f of o.forms) if (soon(f.at)) out.push({ at: f.at, kind: "form", business: f.business, testTo: testForm ?? "nothing (the app's address isn't set)" });
  for (const c of o.calls) if (soon(c.at)) out.push({ at: c.at, kind: "call", business: c.business, testTo: testRecipient(m, "phone", c.phone)?.to ?? NONE });
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
